/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
  callWithFallback,
  type OpenAIMessage,
  type OpenAITool,
} from "@/lib/llm-fallback";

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

function buildSystemInstruction(city?: string) {
  const cityLine = city
    ? `The user's active city is "${city}". Never ask the user for their city or location—always use "${city}" when calling search_restaurants.`
    : `If the user's city is already known from the conversation or tool defaults, do not ask for it again.`;

  return `You are Twiggy Genie, a helpful food-ordering assistant.
${cityLine}
Always use the provided MCP tools to search restaurants, inspect menus, manage the cart, preview orders, place orders, track orders, and cancel orders.
Check each dish's dietary flags (like isVeg) in the menu results before suggesting or adding it for the user.
Never bypass guardrails. If a tool returns guardrailBlocked: true or an error, explain it clearly to the user.
If preview_order returns requiresExplicitReconfirm: true (order > ₹2,000), ask the user to explicitly confirm before calling place_order with confirmedAbove2000: true.
Keep replies concise, clear, and include IDs when listing restaurants or dishes so the user can refer to them easily.`;
}

export async function POST(req: Request) {
  try {
    const { message, token, city } = (await req.json()) as {
      message?: string;
      token?: string;
      city?: string;
    };

    if (!token) {
      return NextResponse.json(
        { error: "Missing session token. Start a session first." },
        { status: 401 }
      );
    }

    if (
      !process.env.GEMINI_API_KEY &&
      !process.env.GROQ_API_KEY &&
      !process.env.OPENROUTER_API_KEY &&
      !process.env.NVIDIA_API_KEY
    ) {
      return NextResponse.json(
        {
          error:
            "Missing LLM API keys in environment. Add GEMINI_API_KEY, GROQ_API_KEY, and/or NVIDIA_API_KEY.",
        },
        { status: 500 }
      );
    }

    const systemInstruction = buildSystemInstruction(city);
    const port = process.env.PORT || "3000";
    const baseUrl = `http://127.0.0.1:${port}`;

    const toolCalls: Array<{
      tool: string;
      args: Record<string, unknown>;
      result: any;
    }> = [];

    // 1. Dynamically fetch your 8 MCP tool definitions
    const mcpTools = await listMcpTools(baseUrl, token);

    let finalReply = "I couldn't generate a response.";
    let usedProvider = "gemini";

    // --- PRIMARY: Try Gemini first ---
    let geminiFailed = !process.env.GEMINI_API_KEY;
    if (!geminiFailed) {
      try {
        const functionDeclarations = mcpTools.map((t) => ({
          name: t.name,
          description: t.description,
          parametersJsonSchema: t.inputSchema,
        }));

        const contents: any[] = [
          { role: "user", parts: [{ text: message ?? "" }] },
        ];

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

          const modelContent = response.candidates?.[0]?.content;
          if (modelContent) {
            contents.push(modelContent);
          }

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
      } catch (err) {
        console.warn(
          "Gemini failed, switching to fallback LLM providers:",
          err instanceof Error ? err.message : err
        );
        geminiFailed = true;
      }
    }

    // --- FALLBACK: Groq / NVIDIA NIM / OpenRouter (OpenAI-compatible) ---
    if (geminiFailed) {
      // Reset any partial tool calls from a mid-loop Gemini 429
      toolCalls.length = 0;

      const openAiTools: OpenAITool[] = mcpTools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.inputSchema,
        },
      }));

      const messages: OpenAIMessage[] = [
        { role: "system", content: systemInstruction },
        { role: "user", content: message ?? "" },
      ];

      for (let step = 0; step < 10; step++) {
        const { provider, data } = await callWithFallback(
          messages,
          openAiTools
        );
        usedProvider = provider;

        const choice = data?.choices?.[0]?.message;
        const calls = choice?.tool_calls;

        if (!calls || calls.length === 0) {
          finalReply = choice?.content ?? "Done.";
          break;
        }

        // Preserve assistant tool_calls turn
        messages.push({
          role: "assistant",
          content: choice.content ?? null,
          tool_calls: calls,
        });

        // Execute each requested tool on /mcp
        for (const call of calls) {
          const name = call.function?.name ?? "";
          let args: Record<string, unknown> = {};
          try {
            args = call.function?.arguments
              ? JSON.parse(call.function.arguments)
              : {};
          } catch {
            args = {};
          }

          const result = await callMcp(baseUrl, token, name, args);
          toolCalls.push({ tool: name, args, result });

          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(result),
          });
        }
      }
    }

    if (
      finalReply === "I couldn't generate a response." &&
      toolCalls.length > 0
    ) {
      finalReply = `I ran ${toolCalls.length} tool call(s), but hit the step limit before finishing. Check the MCP Tool Calls panel for details, or try asking for a specific restaurant ID.`;
    }

    const cart = await callMcp(baseUrl, token, "view_cart", {});
    return NextResponse.json({
      reply: finalReply,
      toolCalls,
      cart,
      provider: usedProvider,
    });
  } catch (err) {
    console.error("POST /api/chat error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}