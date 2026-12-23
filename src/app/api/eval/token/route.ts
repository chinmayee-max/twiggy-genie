import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { generateRawToken, hashToken } from "@/lib/auth";

const EvalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().int().positive().default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = EvalTokenSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const rawToken = generateRawToken();
    const tokenHash = hashToken(rawToken);

    const user = await db.user.create({
      data: {
        name: "Eval User",
        city: parsed.data.city,
        diet: parsed.data.diet,
        allergens: JSON.stringify(
          parsed.data.allergens.map((a) => a.trim().toLowerCase())
        ),
        budget: parsed.data.budget,
        tokenHash,
        isEvalUser: true,
      },
    });

    return NextResponse.json({
      token: rawToken,
      userId: user.id,
      profile: {
        diet: user.diet,
        allergens: parsed.data.allergens,
        city: user.city,
        budget: user.budget,
      },
    });
  } catch (err) {
    console.error("POST /api/eval/token error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}