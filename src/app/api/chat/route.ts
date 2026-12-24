/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
});

async function callMcp(
  baseUrl: string,
  token: string,
  name: string,
  args: Record<string, unknown> = {}
) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const data = await res.json();
  const text = data?.result?.content?.[0]?.text ?? JSON.stringify(data);
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function listMcpTools(baseUrl: string, token: string) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    }),
  });
  const data = await res.json();
  return (data?.result?.tools ?? []) as Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  }>;
}

export async function POST(req: Request) {
  try {
    const { message, token } = (await req.json()) as {
      message?: string;
      token?: string;
    };

    if (!token) {
      return NextResponse.json(
        { error: "Missing session token. Start a session first." },
        { status: 401 }
      );
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: "Missing GEMINI_API_KEY in .env. Add it and restart npm run dev." },
        { status: 500 }
      );
    }

    const port = process.env.PORT || "3000";
      const baseUrl = `http://127.0.0.1:${port}`;
    
    const toolCalls: Array<{
      tool: string;
      args: Record<string, unknown>;
      result: any;
    }> = [];

    // 1. Dynamically fetch your 8 MCP tool definitions
    const mcpTools = await listMcpTools(baseUrl, token);
    const functionDeclarations = mcpTools.map((t) => ({
      name: t.name,
      description: t.description,
      parametersJsonSchema: t.inputSchema,
    }));

    const contents: any[] = [
      { role: "user", parts: [{ text: message ?? "" }] },
    ];

    const systemInstruction = `You are Twiggy Genie, a helpful food-ordering assistant.
Always use the provided MCP tools to search restaurants, inspect menus, manage the cart, preview orders, place orders, track orders, and cancel orders.
Check each dish's dietary flags (like isVeg) in the menu results before suggesting or adding it for the user.
Never bypass guardrails. If a tool returns guardrailBlocked: true or an error, explain it clearly to the user.
If preview_order returns requiresExplicitReconfirm: true (order > ₹2,000), ask the user to explicitly confirm before calling place_order with confirmedAbove2000: true.
Keep replies concise, clear, and include IDs when listing restaurants or dishes so the user can refer to them easily.`;

    let finalReply = "I couldn't generate a response.";

    // 2. Tool-calling loop (up to 10 turns)
    for (let step = 0; step < 10; step++) {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations }],
        },
      });

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        finalReply = response.text ?? "Done.";
        break;
      }

      // Preserve the model's function-call turn
      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      // Execute each requested tool on your real /mcp server
      const responseParts: any[] = [];
      for (const call of calls) {
        const name = call.name ?? "";
        const args = (call.args ?? {}) as Record<string, unknown>;
        const result = await callMcp(baseUrl, token, name, args);

        toolCalls.push({ tool: name, args, result });
        responseParts.push({
          functionResponse: {
            name,
            response: result,
          },
        });
      }

      contents.push({ role: "user", parts: responseParts });
    }

    if (finalReply === "I couldn't generate a response." && toolCalls.length > 0) {
      finalReply = `I ran ${toolCalls.length} tool call(s), but hit the step limit before finishing. Check the MCP Tool Calls panel on the right for details, or try asking for a specific restaurant ID.`;
    }

    const cart = await callMcp(baseUrl, token, "view_cart", {});
    return NextResponse.json({ reply: finalReply, toolCalls, cart });
  } catch (err) {
    console.error("POST /api/chat error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}