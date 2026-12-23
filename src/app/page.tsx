"use client";

import { useState, useRef, useEffect } from "react";

type Message = { role: "user" | "assistant"; text: string };
type ToolCall = { tool: string; args: Record<string, unknown>; result: unknown };
type CartItem = {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
};
type CartState = { items: CartItem[]; totalAmount: number };

const QUICK_PROMPTS = [
  "search restaurants",
  "show veg dishes",
  "preview order",
  "add D0002",
];

function isBlockedResult(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const str = JSON.stringify(result).toLowerCase();
  return (
    str.includes("blocked") ||
    str.includes("error") ||
    str.includes("not allowed") ||
    str.includes("guardrail") ||
    str.includes("requires explicit confirmation") ||
    str.includes("confirmedabove2000")
  );
}

export default function Home() {
  const [token, setToken] = useState<string>("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState("peanuts");
  const [city, setCity] = useState("Bengaluru");
  const [messages, setMessages] = useState<Message[]>([]);
  const [toolCalls, setToolCalls] = useState<ToolCall[]>([]);
  const [cart, setCart] = useState<CartState>({ items: [], totalAmount: 0 });
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedTool, setExpandedTool] = useState<number | null>(0);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function startSession() {
    setLoading(true);
    try {
      const res = await fetch("/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet,
          allergens: allergens
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          city,
          budget: 1000,
        }),
      });
      const data = await res.json();
      if (data.token) {
        setToken(data.token);
        setToolCalls([]);
        setCart({ items: [], totalAmount: 0 });
        setMessages([
          {
            role: "assistant",
            text: `Session active for ${city} (${diet}${
              allergens.trim() ? `, avoiding: ${allergens.trim()}` : ""
            }).\nUse the prompt chips below or type a request to test the 8 MCP tools and guardrails.`,
          },
        ]);
      }
    } finally {
      setLoading(false);
    }
  }

  function resetSession() {
    setToken("");
    setMessages([]);
    setToolCalls([]);
    setCart({ items: [], totalAmount: 0 });
    setInput("");
  }

  async function sendPrompt(text: string) {
    if (!text.trim() || !token || loading) return;
    setMessages((prev) => [...prev, { role: "user", text }]);
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, token }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply ?? data.error ?? "No response." },
      ]);
      if (data.toolCalls?.length) {
        setToolCalls((prev) => [...data.toolCalls, ...prev]);
        setExpandedTool(0);
      }
      if (data.cart) setCart(data.cart);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    setInput("");
    void sendPrompt(text);
  }

  const cartTotal = cart.totalAmount ?? 0;
  const requiresHighValueConfirm = cartTotal > 2000;

  return (
    <main className="min-h-screen bg-neutral-50 text-black font-sans p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Header */}
        <header className="bg-white border border-black p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight">Twiggy Genie</h1>
              <span className="text-[11px] font-mono uppercase tracking-wider border border-black px-1.5 py-0.5">
                MCP • 8 Tools
              </span>
            </div>
            <p className="text-xs text-neutral-600">
              AI food-ordering commerce agent with server-side dietary &amp; spending guardrails
            </p>
          </div>

          {!token ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                className="border border-black bg-white px-2.5 py-1.5 font-medium"
                value={diet}
                onChange={(e) => setDiet(e.target.value as typeof diet)}
                aria-label="Dietary preference"
              >
                <option value="veg">Veg</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-veg</option>
              </select>
              <input
                className="border border-black px-2.5 py-1.5 w-28"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
              />
              <input
                className="border border-black px-2.5 py-1.5 w-36"
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                placeholder="Allergens (comma-sep)"
              />
              <button
                onClick={startSession}
                disabled={loading}
                className="bg-black text-white px-4 py-1.5 font-medium hover:bg-neutral-800 transition-colors disabled:opacity-50"
              >
                {loading ? "Starting..." : "Start Session"}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="border border-black px-2 py-1 font-medium uppercase">
                {diet}
              </span>
              <span className="border border-neutral-400 px-2 py-1">
                {city}
              </span>
              <span className="font-mono border border-neutral-400 px-2 py-1 text-neutral-700">
                Bearer {token.slice(0, 10)}…
              </span>
              <button
                onClick={resetSession}
                className="border border-black px-3 py-1 font-medium hover:bg-black hover:text-white transition-colors"
              >
                Reset
              </button>
            </div>
          )}
        </header>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Panel: Streaming Chat */}
          <section className="lg:col-span-7 bg-white border border-black flex flex-col h-[74vh]">
            <div className="border-b border-black px-4 py-2.5 flex items-center justify-between">
              <span className="font-semibold text-sm">Genie Chat</span>
              <span className="text-[11px] font-mono text-neutral-600">
                {token ? "● Connected to /api/chat" : "○ Waiting for session"}
              </span>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm bg-neutral-50/50">
              {!messages.length && !loading && (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 text-neutral-500 space-y-2">
                  <p className="font-medium text-black">Start a session to begin</p>
                  <p className="text-xs max-w-sm">
                    Pick your dietary preference, city, and allergens in the top bar, then click{" "}
                    <span className="font-semibold text-black">Start Session</span> to issue a scoped bearer token.
                  </p>
                </div>
              )}

              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                >
                  <span className="text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    {m.role === "user" ? "You" : "Genie"}
                  </span>
                  <div
                    className={`p-3 max-w-[85%] whitespace-pre-wrap leading-relaxed ${
                      m.role === "user"
                        ? "bg-black text-white"
                        : "bg-white border border-black text-black"
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex items-start flex-col">
                  <span className="text-[10px] font-mono uppercase text-neutral-500 mb-1">
                    Genie
                  </span>
                  <div className="bg-white border border-black px-3 py-2 text-xs font-mono text-neutral-600">
                    Thinking &amp; running MCP tools…
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Prompt Chips + Input */}
            <div className="border-t border-black p-3 bg-white space-y-2.5">
              {token && (
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={loading}
                      onClick={() => void sendPrompt(prompt)}
                      className="text-[11px] font-mono border border-neutral-400 px-2 py-1 hover:border-black hover:bg-black hover:text-white transition-colors disabled:opacity-40"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
              <form onSubmit={handleSubmit} className="flex gap-2">
                <input
                  className="flex-1 border border-black px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    token ? "Ask Genie to search restaurants, inspect menus, or preview an order…" : "Click Start Session first"
                  }
                  disabled={!token || loading}
                />
                <button
                  type="submit"
                  disabled={!token || loading || !input.trim()}
                  className="bg-black text-white px-5 py-2 text-sm font-medium hover:bg-neutral-800 transition-colors disabled:opacity-40"
                >
                  Send
                </button>
              </form>
            </div>
          </section>

          {/* Right Panel: Live Cart & MCP Tool Inspector */}
          <section className="lg:col-span-5 flex flex-col gap-5 h-[74vh]">
            {/* Live Cart */}
            <div className="bg-white border border-black flex flex-col">
              <div className="border-b border-black px-4 py-2.5 font-semibold text-sm flex items-center justify-between">
                <span>Live Cart</span>
                <span className="font-mono">₹{cartTotal}</span>
              </div>

              {requiresHighValueConfirm && (
                <div className="border-b border-black bg-black text-white px-4 py-2 text-xs font-mono">
                  GUARDRAIL: Order exceeds ₹2,000 — explicit confirmation required before placement.
                </div>
              )}

              <div className="p-4 text-sm space-y-2 max-h-48 overflow-y-auto">
                {cart.items?.length ? (
                  cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="flex items-center justify-between border-b border-neutral-200 pb-1.5 last:border-b-0 last:pb-0"
                    >
                      <div>
                        <p className="font-medium leading-tight">{item.name}</p>
                        <p className="text-[11px] font-mono text-neutral-500">
                          {item.dishId} • ₹{item.price} × {item.quantity}
                        </p>
                      </div>
                      <span className="font-mono text-sm">₹{item.lineTotal}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-neutral-500">
                    Your cart is empty. Ask Genie to add a dish to inspect it here.
                  </p>
                )}
              </div>
            </div>

            {/* MCP Tool Calls & Guardrail Log */}
            <div className="bg-white border border-black flex flex-col flex-1 min-h-0">
              <div className="border-b border-black px-4 py-2.5 font-semibold text-sm flex items-center justify-between">
                <span>MCP Tool Calls</span>
                <span className="text-[11px] font-mono text-neutral-600">
                  {toolCalls.length} recorded
                </span>
              </div>
              <div className="p-3 space-y-2 overflow-y-auto flex-1">
                {toolCalls.length ? (
                  toolCalls.map((tc, i) => {
                    const blocked = isBlockedResult(tc.result);
                    const isOpen = expandedTool === i;
                    return (
                      <div key={i} className="border border-black text-xs font-mono">
                        <button
                          type="button"
                          onClick={() => setExpandedTool(isOpen ? null : i)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-neutral-100 transition-colors"
                        >
                          <span className="font-bold truncate">
                            {tc.tool}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[10px] px-1.5 py-0.5 uppercase font-bold ${
                                blocked
                                  ? "bg-black text-white"
                                  : "border border-black text-black"
                              }`}
                            >
                              {blocked ? "Guardrail" : "OK"}
                            </span>
                            <span className="text-neutral-500">{isOpen ? "−" : "+"}</span>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="border-t border-black p-2.5 bg-neutral-50 space-y-1.5">
                            <div className="text-[10px] text-neutral-500 break-all">
                              args: {JSON.stringify(tc.args)}
                            </div>
                            <pre className="overflow-x-auto max-h-40 text-[11px] leading-snug bg-white border border-neutral-300 p-2">
                              {JSON.stringify(tc.result, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-neutral-500 p-1">
                    No tool calls yet. Once you chat with Genie, every MCP call and guardrail decision will appear here.
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}