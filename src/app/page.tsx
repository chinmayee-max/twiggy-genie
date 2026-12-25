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
  { label: "Search restaurants", emoji: "🍽️", value: "search restaurants" },
  { label: "Show veg dishes", emoji: "🥗", value: "show veg dishes" },
  { label: "Preview order", emoji: "🧾", value: "preview order" },
  { label: "Test guardrail (D0002)", emoji: "🛡️", value: "add D0002" },
];

const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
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

/** Lightweight inline formatter so Genie's **bold** and ### headings render cleanly */
function renderFormattedInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-stone-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function FormattedMessage({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1.5" />;

        // Headings (### ...)
        if (trimmed.startsWith("###")) {
          return (
            <h4
              key={i}
              className="text-sm font-bold text-stone-900 pt-2 first:pt-0"
            >
              {renderFormattedInline(trimmed.replace(/^###\s*/, ""))}
            </h4>
          );
        }

        // Bullet points (* ... or - ...)
        if (trimmed.startsWith("* ") || trimmed.startsWith("- ")) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-orange-500 mt-1 text-[10px]">●</span>
              <p className="leading-relaxed">
                {renderFormattedInline(trimmed.slice(2))}
              </p>
            </div>
          );
        }

        // Numbered list (1. ...)
        if (/^\d+\.\s/.test(trimmed)) {
          const match = trimmed.match(/^(\d+\.)\s(.*)$/);
          if (match) {
            return (
              <div key={i} className="flex items-start gap-2 pl-0.5">
                <span className="text-orange-600 font-semibold text-xs mt-0.5 min-w-[1.2rem]">
                  {match[1]}
                </span>
                <p className="leading-relaxed">
                  {renderFormattedInline(match[2])}
                </p>
              </div>
            );
          }
        }

        return (
          <p key={i} className="leading-relaxed">
            {renderFormattedInline(line)}
          </p>
        );
      })}
    </div>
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
            text: `Hey! I'm **Twiggy Genie** 🍽️\nYour session is active for **${city}** (**${diet}**${
              allergens.trim() ? `, avoiding: **${allergens.trim()}**` : ""
            }).\n\nTap a quick chip below or tell me what you're craving!`,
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
    <main className="min-h-screen bg-gradient-to-br from-orange-50/70 via-stone-50 to-amber-50/50 text-stone-900 font-sans p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Header */}
        <header className="bg-white/95 backdrop-blur border border-stone-200 rounded-2xl shadow-sm p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center text-white text-xl shadow-sm">
              🍽️
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-stone-900">
                  Twiggy Genie
                </h1>
                <span className="text-[10px] font-semibold uppercase tracking-wider bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
                  MCP • 8 Tools
                </span>
              </div>
              <p className="text-xs text-stone-500">
                AI food-ordering assistant with server-side dietary &amp; spending guardrails
              </p>
            </div>
          </div>

          {!token ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                className="border border-stone-200 bg-stone-50 rounded-xl px-3 py-2 font-medium text-stone-700 focus:outline-none focus:ring-2 focus:ring-orange-400"
                value={diet}
                onChange={(e) => setDiet(e.target.value as typeof diet)}
                aria-label="Dietary preference"
              >
                <option value="veg">🥬 Veg</option>
                <option value="jain">🌱 Jain</option>
                <option value="eggetarian">🥚 Eggetarian</option>
                <option value="nonveg">🍗 Non-veg</option>
              </select>
              <select
                className="border border-stone-200 bg-stone-50 rounded-xl px-3 py-2 font-medium text-stone-700 focus:outline-none focus:ring-2 focus:ring-orange-400"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                aria-label="City"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    📍 {c}
                  </option>
                ))}
              </select>
              <input
                className="border border-stone-200 bg-stone-50 rounded-xl px-3 py-2 w-36 focus:outline-none focus:ring-2 focus:ring-orange-400"
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                placeholder="Allergens (comma-sep)"
              />
              <button
                onClick={startSession}
                disabled={loading}
                className="bg-orange-500 text-white px-4 py-2 rounded-xl font-semibold shadow-sm hover:bg-orange-600 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {loading ? "Starting..." : "Start Session"}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-full font-semibold uppercase">
                {diet}
              </span>
              <span className="bg-stone-100 text-stone-700 px-2.5 py-1 rounded-full font-medium">
                📍 {city}
              </span>
              <span className="font-mono bg-stone-100 text-stone-500 px-2.5 py-1 rounded-full">
                {token.slice(0, 10)}…
              </span>
              <button
                onClick={resetSession}
                className="border border-stone-200 text-stone-700 px-3 py-1 rounded-full font-medium hover:bg-stone-900 hover:text-white hover:border-stone-900 transition-colors"
              >
                Reset
              </button>
            </div>
          )}
        </header>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Panel: Chat */}
          <section className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl shadow-sm flex flex-col h-[74vh] overflow-hidden">
            <div className="border-b border-stone-100 px-5 py-3 flex items-center justify-between bg-white">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-stone-900">
                  Genie Chat
                </span>
              </div>
              <span className="text-[11px] font-medium flex items-center gap-1.5 text-stone-500">
                <span
                  className={`w-2 h-2 rounded-full ${
                    token ? "bg-emerald-500 animate-pulse" : "bg-stone-300"
                  }`}
                />
                {token ? "Connected" : "Waiting for session"}
              </span>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm bg-stone-50/60">
              {!messages.length && !loading && (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-orange-100 flex items-center justify-center text-2xl">
                    🍜
                  </div>
                  <p className="font-semibold text-stone-800 text-base">
                    Ready to order something great?
                  </p>
                  <p className="text-xs text-stone-500 max-w-sm leading-relaxed">
                    Pick your dietary preference, city, and allergens in the top bar, then hit{" "}
                    <span className="font-semibold text-orange-600">Start Session</span> to start chatting with Genie.
                  </p>
                </div>
              )}

              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex items-end gap-2.5 ${
                    m.role === "user" ? "flex-row-reverse" : "flex-row"
                  }`}
                >
                  {/* Avatar */}
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs shrink-0 shadow-sm ${
                      m.role === "user"
                        ? "bg-stone-900 text-white"
                        : "bg-gradient-to-br from-orange-500 to-amber-500 text-white"
                    }`}
                  >
                    {m.role === "user" ? "U" : "G"}
                  </div>

                  {/* Bubble */}
                  <div
                    className={`px-4 py-3 max-w-[82%] shadow-sm ${
                      m.role === "user"
                        ? "bg-orange-500 text-white rounded-2xl rounded-br-sm"
                        : "bg-white border border-stone-200 text-stone-800 rounded-2xl rounded-bl-sm"
                    }`}
                  >
                    {m.role === "user" ? (
                      <p className="leading-relaxed whitespace-pre-wrap">{m.text}</p>
                    ) : (
                      <FormattedMessage text={m.text} />
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex items-end gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center text-xs shrink-0 shadow-sm">
                    G
                  </div>
                  <div className="bg-white border border-stone-200 px-4 py-3 rounded-2xl rounded-bl-sm shadow-sm flex items-center gap-2 text-xs text-stone-500">
                    <span className="flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce" />
                    </span>
                    <span>Checking menus &amp; MCP tools…</span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Prompt Chips + Input */}
            <div className="border-t border-stone-100 p-3.5 bg-white space-y-2.5">
              {token && (
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((chip) => (
                    <button
                      key={chip.value}
                      type="button"
                      disabled={loading}
                      onClick={() => void sendPrompt(chip.value)}
                      className="text-xs font-medium bg-orange-50 text-orange-700 border border-orange-200 px-3 py-1.5 rounded-full hover:bg-orange-500 hover:text-white hover:border-orange-500 transition-all disabled:opacity-40 flex items-center gap-1"
                    >
                      <span>{chip.emoji}</span>
                      <span>{chip.label}</span>
                    </button>
                  ))}
                </div>
              )}
              <form onSubmit={handleSubmit} className="flex gap-2">
                <input
                  className="flex-1 bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 focus:bg-white transition-all"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    token
                      ? "Ask Genie for restaurants, veg dishes, or to place an order…"
                      : "Click Start Session first"
                  }
                  disabled={!token || loading}
                />
                <button
                  type="submit"
                  disabled={!token || loading || !input.trim()}
                  className="bg-orange-500 text-white px-5 py-2.5 rounded-xl text-sm font-semibold shadow-sm hover:bg-orange-600 active:scale-[0.98] transition-all disabled:opacity-40"
                >
                  Send
                </button>
              </form>
            </div>
          </section>

          {/* Right Panel: Live Cart & MCP Tool Inspector */}
          <section className="lg:col-span-5 flex flex-col gap-5 h-[74vh]">
            {/* Live Cart */}
            <div className="bg-white border border-stone-200 rounded-2xl shadow-sm overflow-hidden flex flex-col">
              <div className="border-b border-stone-100 px-5 py-3 font-semibold text-sm flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span>🛒</span>
                  <span>Live Cart</span>
                </span>
                <span className="font-mono text-xs font-bold bg-orange-100 text-orange-700 px-2.5 py-1 rounded-full">
                  ₹{cartTotal}
                </span>
              </div>

              {requiresHighValueConfirm && (
                <div className="bg-amber-50 border-b border-amber-200 text-amber-800 px-4 py-2 text-xs font-medium flex items-center gap-2">
                  <span>⚠️</span>
                  <span>
                    Order exceeds ₹2,000 — explicit confirmation required before placing.
                  </span>
                </div>
              )}

              <div className="p-4 text-sm space-y-2.5 max-h-48 overflow-y-auto">
                {cart.items?.length ? (
                  cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="flex items-center justify-between border-b border-stone-100 pb-2 last:border-b-0 last:pb-0"
                    >
                      <div>
                        <p className="font-medium text-stone-900 leading-tight">
                          {item.name}
                        </p>
                        <p className="text-[11px] font-mono text-stone-400">
                          {item.dishId} • ₹{item.price} × {item.quantity}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-stone-800 text-sm">
                        ₹{item.lineTotal}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-stone-400 text-center py-3">
                    Your cart is empty. Ask Genie to add a dish to see it here!
                  </p>
                )}
              </div>
            </div>

            {/* MCP Tool Calls & Guardrail Log */}
            <div className="bg-white border border-stone-200 rounded-2xl shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="border-b border-stone-100 px-5 py-3 font-semibold text-sm flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span>⚡</span>
                  <span>MCP Tool Calls</span>
                </span>
                <span className="text-[11px] font-medium bg-stone-100 text-stone-600 px-2 py-0.5 rounded-full">
                  {toolCalls.length} recorded
                </span>
              </div>
              <div className="p-3.5 space-y-2 overflow-y-auto flex-1 bg-stone-50/40">
                {toolCalls.length ? (
                  toolCalls.map((tc, i) => {
                    const blocked = isBlockedResult(tc.result);
                    const isOpen = expandedTool === i;
                    return (
                      <div
                        key={i}
                        className="bg-white border border-stone-200 rounded-xl overflow-hidden text-xs font-mono shadow-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedTool(isOpen ? null : i)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-stone-50 transition-colors"
                        >
                          <span className="font-semibold text-stone-800 truncate">
                            {tc.tool}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full uppercase font-bold ${
                                blocked
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-emerald-100 text-emerald-700"
                              }`}
                            >
                              {blocked ? "Guardrail" : "OK"}
                            </span>
                            <span className="text-stone-400">
                              {isOpen ? "−" : "+"}
                            </span>
                          </div>
                        </button>
                        {isOpen && (
                          <div className="border-t border-stone-100 p-3 bg-stone-50 space-y-2">
                            <div className="text-[10px] text-stone-500 break-all">
                              args: {JSON.stringify(tc.args)}
                            </div>
                            <pre className="overflow-x-auto max-h-40 text-[11px] leading-snug bg-stone-900 text-stone-100 rounded-lg p-2.5">
                              {JSON.stringify(tc.result, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-stone-400 text-center py-6">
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