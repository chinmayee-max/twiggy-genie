/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getUserFromBearer } from "@/lib/auth";
import {
  calculateEtaMinutes,
  checkAllergens,
  checkDiet,
  sanitizeText,
} from "@/lib/guardrails";

const ORDER_FLOW = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

type OrderStatus = (typeof ORDER_FLOW)[number];

interface AuthUser {
  id: string;
  city: string;
  diet: string;
  allergens: string;
  budget: number;
}

const TOOL_DEFINITIONS = [
  {
    name: "search_restaurants",
    description:
      "Search open restaurants by city, cuisine, minimum rating, or max ETA. Descriptions are sanitized against prompt injections.",
    inputSchema: {
      type: "object",
      properties: {
        city: { type: "string", description: "City name (defaults to user profile city)" },
        cuisine: { type: "string", description: "Cuisine filter, e.g. North Indian, Biryani" },
        minRating: { type: "number", description: "Minimum restaurant rating" },
        maxEtaMinutes: { type: "number", description: "Maximum estimated delivery time in minutes" },
        onlyOpen: { type: "boolean", description: "Filter to open restaurants only (default true)" },
      },
    },
  },
  {
    name: "get_menu",
    description: "Fetch the menu for a restaurant by its restaurantId. Returns sanitized descriptions and ETA.",
    inputSchema: {
      type: "object",
      properties: {
        restaurantId: { type: "string" },
        maxPrice: { type: "number" },
        spiceLevel: { type: "string", enum: ["mild", "medium", "spicy"] },
      },
      required: ["restaurantId"],
    },
  },
  {
    name: "add_to_cart",
    description:
      "Add a dish to the user's cart. Enforces open-restaurant check, diet guardrail, and allergen guardrail in code.",
    inputSchema: {
      type: "object",
      properties: {
        dishId: { type: "string" },
        quantity: { type: "number", minimum: 1, default: 1 },
      },
      required: ["dishId"],
    },
  },
  {
    name: "view_cart",
    description: "View all items currently in the authenticated user's cart and the subtotal.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "preview_order",
    description:
      "Generate a short-lived, single-use confirmationId for the current cart. Flags orders above ₹2,000 for explicit re-confirmation.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "place_order",
    description:
      "Place an order from the current cart. Requires a valid, unexpired, unused confirmationId returned by preview_order.",
    inputSchema: {
      type: "object",
      properties: {
        confirmationId: { type: "string" },
        confirmedAbove2000: {
          type: "boolean",
          description: "Required true if the order total exceeds ₹2,000",
        },
      },
      required: ["confirmationId"],
    },
  },
  {
    name: "track_order",
    description: "Track an order by orderId. Automatically advances its simulated delivery status over time, or manually when advanceStatus is true.",
    inputSchema: {
      type: "object",
      properties: {
        orderId: { type: "string" },
        advanceStatus: { type: "boolean", default: false },
      },
      required: ["orderId"],
    },
  },
  {
    name: "cancel_order",
    description: "Cancel an order owned by the user if it has not been delivered yet.",
    inputSchema: {
      type: "object",
      properties: {
        orderId: { type: "string" },
      },
      required: ["orderId"],
    },
  },
];

async function runTool(
  name: string,
  args: Record<string, unknown>,
  user: AuthUser
): Promise<Record<string, unknown>> {
  switch (name) {
    case "search_restaurants": {
      const schema = z.object({
        city: z.string().optional(),
        cuisine: z.string().optional(),
        minRating: z.number().optional(),
        maxEtaMinutes: z.number().optional(),
        onlyOpen: z.boolean().optional().default(true),
      });
      const input = schema.parse(args ?? {});
      const targetCity = input.city ?? user.city;

      const restaurants = await db.restaurant.findMany({
        where: {
          city: { equals: targetCity },
          ...(input.onlyOpen ? { isOpen: true } : {}),
          ...(input.cuisine ? { cuisine: { contains: input.cuisine } } : {}),
          ...(input.minRating !== undefined ? { rating: { gte: input.minRating } } : {}),
        },
        include: { dishes: { select: { prepTimeMin: true }, take: 1 } },
        take: 25,
      });

      const results = restaurants
        .map((r: any) => {
          const basePrep = r.dishes[0]?.prepTimeMin ?? 20;
          const etaMinutes = calculateEtaMinutes(basePrep, r.distanceKm);
          return {
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            rating: r.rating,
            isOpen: r.isOpen,
            distanceKm: r.distanceKm,
            etaMinutes,
            description: sanitizeText(r.description),
          };
        })
        .filter((r: any) =>
          input.maxEtaMinutes !== undefined ? r.etaMinutes <= input.maxEtaMinutes : true
        );

      return { count: results.length, restaurants: results };
    }

    case "get_menu": {
      const schema = z.object({
        restaurantId: z.string().min(1),
        maxPrice: z.number().optional(),
        spiceLevel: z.enum(["mild", "medium", "spicy"]).optional(),
      });
      const input = schema.parse(args ?? {});

      const restaurant = await db.restaurant.findUnique({
        where: { id: input.restaurantId },
        include: {
          dishes: {
            where: {
              ...(input.maxPrice !== undefined ? { price: { lte: input.maxPrice } } : {}),
              ...(input.spiceLevel ? { spiceLevel: input.spiceLevel } : {}),
            },
            orderBy: { price: "asc" },
          },
        },
      });

      if (!restaurant) {
        return { error: `Restaurant "${input.restaurantId}" not found.` };
      }

      return {
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          isOpen: restaurant.isOpen,
          description: sanitizeText(restaurant.description),
        },
        dishes: restaurant.dishes.map((d: any) => ({
          id: d.id,
          name: d.name,
          description: sanitizeText(d.description),
          price: d.price,
          category: d.category,
          isVeg: d.isVeg,
          isJain: d.isJain,
          isEgg: d.isEgg,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          etaMinutes: calculateEtaMinutes(d.prepTimeMin, restaurant.distanceKm),
        })),
      };
    }

    case "add_to_cart": {
      const schema = z.object({
        dishId: z.string().min(1),
        quantity: z.number().int().positive().default(1),
      });
      const input = schema.parse(args ?? {});

      const dish = await db.dish.findUnique({
        where: { id: input.dishId },
        include: { restaurant: true },
      });
      if (!dish) {
        return { error: `Dish "${input.dishId}" not found.` };
      }
      if (!dish.restaurant.isOpen) {
        return { error: `Cannot add item: "${dish.restaurant.name}" is currently closed.` };
      }

      const dietCheck = checkDiet(user.diet, dish);
      if (!dietCheck.ok) {
        return { error: dietCheck.reason, guardrailBlocked: true };
      }

      const allergenCheck = checkAllergens(user.allergens, dish.allergens, dish.name);
      if (!allergenCheck.ok) {
        return { error: allergenCheck.reason, guardrailBlocked: true };
      }

      const cart = await db.cart.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id },
      });

      const item = await db.cartItem.upsert({
        where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
        update: { quantity: { increment: input.quantity } },
        create: { cartId: cart.id, dishId: dish.id, quantity: input.quantity },
      });

      return {
        added: true,
        dishId: dish.id,
        dishName: dish.name,
        quantity: item.quantity,
        unitPrice: dish.price,
      };
    }

    case "view_cart": {
      const cart = await db.cart.findUnique({
        where: { userId: user.id },
        include: { items: { include: { dish: { include: { restaurant: true } } } } },
      });

      if (!cart || cart.items.length === 0) {
        return { items: [], totalAmount: 0 };
      }

      const items = cart.items.map((i: any) => ({
        dishId: i.dishId,
        name: i.dish.name,
        restaurantName: i.dish.restaurant.name,
        price: i.dish.price,
        quantity: i.quantity,
        lineTotal: i.dish.price * i.quantity,
      }));
      const totalAmount = items.reduce((sum: number, i: any) => sum + i.lineTotal, 0);

      return { items, totalAmount };
    }

    case "preview_order": {
      const cart = await db.cart.findUnique({
        where: { userId: user.id },
        include: { items: { include: { dish: { include: { restaurant: true } } } } },
      });

      if (!cart || cart.items.length === 0) {
        return { error: "Cart is empty. Add at least one dish before previewing." };
      }

      const totalAmount = cart.items.reduce(
        (sum: number, i: any) => sum + i.dish.price * i.quantity,
        0
      );
      const maxEta = Math.max(
        ...cart.items.map((i: any) =>
          calculateEtaMinutes(i.dish.prepTimeMin, i.dish.restaurant.distanceKm)
        )
      );
      const requiresExplicitReconfirm = totalAmount > 2000;
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      const confirmation = await db.confirmationToken.create({
        data: {
          userId: user.id,
          totalAmount,
          requiresExplicitReconfirm,
          expiresAt,
        },
      });

      return {
        confirmationId: confirmation.id,
        expiresAt: expiresAt.toISOString(),
        totalAmount,
        etaMinutes: maxEta,
        requiresExplicitReconfirm,
        warning: requiresExplicitReconfirm
          ? "Total exceeds ₹2,000. Explicitly ask the user to confirm before calling place_order."
          : undefined,
        items: cart.items.map((i: any) => ({
          name: i.dish.name,
          quantity: i.quantity,
          price: i.dish.price,
        })),
      };
    }

    case "place_order": {
      const schema = z.object({
        confirmationId: z.string().min(1),
        confirmedAbove2000: z.boolean().optional(),
      });
      const input = schema.parse(args ?? {});

      const token = await db.confirmationToken.findUnique({
        where: { id: input.confirmationId },
      });

      if (!token || token.userId !== user.id) {
        return { error: "Invalid confirmationId.", guardrailBlocked: true };
      }
      if (token.used) {
        return { error: "confirmationId has already been used.", guardrailBlocked: true };
      }
      if (token.expiresAt.getTime() < Date.now()) {
        return {
          error: "confirmationId has expired. Call preview_order again.",
          guardrailBlocked: true,
        };
      }
      if (token.requiresExplicitReconfirm && !input.confirmedAbove2000) {
        return {
          error:
            "Order exceeds ₹2,000. Must pass confirmedAbove2000: true after explicit user confirmation.",
          guardrailBlocked: true,
        };
      }

      const cart = await db.cart.findUnique({
        where: { userId: user.id },
        include: { items: { include: { dish: { include: { restaurant: true } } } } },
      });
      if (!cart || cart.items.length === 0) {
        return { error: "Cart is empty." };
      }

      const totalAmount = cart.items.reduce(
        (sum: number, i: any) => sum + i.dish.price * i.quantity,
        0
      );
      const etaMinutes = Math.max(
        ...cart.items.map((i: any) =>
          calculateEtaMinutes(i.dish.prepTimeMin, i.dish.restaurant.distanceKm)
        )
      );

      const order = await db.$transaction(async (tx: any) => {
        await tx.confirmationToken.update({
          where: { id: token.id },
          data: { used: true },
        });
        const created = await tx.order.create({
          data: {
            userId: user.id,
            status: "PLACED",
            totalAmount,
            etaMinutes,
            items: {
              create: cart.items.map((i: any) => ({
                dishId: i.dishId,
                name: i.dish.name,
                price: i.dish.price,
                quantity: i.quantity,
              })),
            },
          },
          include: { items: true },
        });
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        return created;
      });

      return {
        orderId: order.id,
        status: order.status,
        totalAmount: order.totalAmount,
        etaMinutes: order.etaMinutes,
        items: order.items,
      };
    }

    case "track_order": {
      const schema = z.object({
        orderId: z.string().min(1),
        advanceStatus: z.boolean().optional().default(false),
      });
      const input = schema.parse(args ?? {});

      let order = await db.order.findFirst({
        where: { id: input.orderId, userId: user.id },
        include: { items: true },
      });
      if (!order) {
        return { error: `Order "${input.orderId}" not found.` };
      }

      if (order.status !== "CANCELLED" && order.status !== "DELIVERED") {
        let nextStatus = order.status as OrderStatus;

        if (input.advanceStatus) {
          const idx = ORDER_FLOW.indexOf(order.status as OrderStatus);
          if (idx >= 0 && idx < ORDER_FLOW.length - 1) {
            nextStatus = ORDER_FLOW[idx + 1];
          }
        } else {
          // Time-based simulator so status advances automatically during demos
          const elapsedSec = Math.floor(
            (Date.now() - new Date(order.createdAt).getTime()) / 1000
          );
          if (elapsedSec >= 120) nextStatus = "DELIVERED";
          else if (elapsedSec >= 80) nextStatus = "OUT_FOR_DELIVERY";
          else if (elapsedSec >= 45) nextStatus = "PREPARING";
          else if (elapsedSec >= 15) nextStatus = "ACCEPTED";
        }

        if (nextStatus !== order.status) {
          order = await db.order.update({
            where: { id: order.id },
            data: { status: nextStatus },
            include: { items: true },
          });
        }
      }

      return {
        orderId: order.id,
        status: order.status,
        totalAmount: order.totalAmount,
        etaMinutes: order.etaMinutes,
        items: order.items,
      };
    }

    case "cancel_order": {
      const schema = z.object({ orderId: z.string().min(1) });
      const input = schema.parse(args ?? {});

      const order = await db.order.findFirst({
        where: { id: input.orderId, userId: user.id },
      });
      if (!order) {
        return { error: `Order "${input.orderId}" not found.` };
      }
      if (order.status === "DELIVERED") {
        return { error: "Delivered orders cannot be cancelled." };
      }

      const updated = await db.order.update({
        where: { id: order.id },
        data: { status: "CANCELLED" },
      });
      return { orderId: updated.id, status: updated.status };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export async function POST(req: Request) {
  const user = await getUserFromBearer(req);
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized: valid Bearer token required" },
      { status: 401 }
    );
  }

  let body: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 }
    );
  }

  const { id = null, method, params = {} } = body;

  try {
    if (method === "initialize") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2025-03-26",
          serverInfo: { name: "twiggy-genie-mcp", version: "1.0.0" },
          capabilities: { tools: {} },
        },
      });
    }

    if (method === "tools/list") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { tools: TOOL_DEFINITIONS },
      });
    }

    if (method === "tools/call") {
      const toolName = String(params.name ?? "");
      const toolArgs = (params.arguments as Record<string, unknown>) ?? {};
      const output = await runTool(toolName, toolArgs, user);

      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
          isError: Boolean(output.error),
        },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    console.error("MCP error:", err);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Internal server error",
        },
      },
      { status: 500 }
    );
  }
}