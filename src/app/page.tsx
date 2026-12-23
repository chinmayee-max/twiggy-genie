"use client";

import { useState } from "react";

type Message = { role: "user" | "assistant"; text: string };
type ToolCall = { tool: string; args: Record<string, unknown>; result: unknown };
type CartState = { items: Array<{ dishId: string; name: string; price: number; quantity: number; lineTotal: number }>; totalAmount: number };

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

  async function startSession() {
    setLoading(true);
    try {
      const res = await fetch("/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet,
          allergens: allergens.split(",").map((s) => s.trim()).filter(Boolean),
          city,
          budget: 1000,
        }),
      });
      const data = await res.json();
      if (data.token) {
        setToken(data.token);
        setMessages([
          {
            role: "assistant",
            text: `Session ready (${diet}, ${city}). Try typing: search restaurants`,
          },
        ]);
      }
    } finally {
      setLoading(false);
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !token) return;
    const text = input.trim();
    setInput("");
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
      if (data.toolCalls) setToolCalls((prev) => [...data.toolCalls, ...prev]);
      if (data.cart) setCart(data.cart);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-white text-black p-6 font-sans">
      <div className="max-w-6xl mx-auto">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-black pb-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Twiggy Genie</h1>
            <p className="text-sm text-neutral-600">MCP food-ordering agent with code-level guardrails</p>
          </div>
          {!token ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <select
                className="border border-black px-2 py-1"
                value={diet}
                onChange={(e) => setDiet(e.target.value as typeof diet)}
              >
                <option value="veg">Veg</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-veg</option>
              </select>
              <input
                className="border border-black px-2 py-1 w-32"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
              />
              <input
                className="border border-black px-2 py-1 w-40"
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                placeholder="Allergens (comma-sep)"
              />
              <button
                onClick={startSession}
                disabled={loading}
                className="bg-black text-white px-4 py-1 font-medium disabled:opacity-50"
              >
                Start Session
              </button>
            </div>
          ) : (
            <div className="text-xs font-mono border border-black px-2 py-1">
              Active token: {token.slice(0, 12)}...
            </div>
          )}
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Left: Chat */}
          <section className="border border-black flex flex-col h-[70vh]">
            <div className="border-b border-black px-4 py-2 font-semibold text-sm">
              Genie Chat
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-sm">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`p-3 whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-black text-white ml-8"
                      : "border border-black mr-8"
                  }`}
                >
                  {m.text}
                </div>
              ))}
            </div>
            <form onSubmit={sendMessage} className="border-t border-black p-3 flex gap-2">
              <input
                className="flex-1 border border-black px-3 py-2 text-sm"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={token ? "Type: search restaurants" : "Click Start Session first"}
                disabled={!token || loading}
              />
              <button
                type="submit"
                disabled={!token || loading}
                className="bg-black text-white px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                Send
              </button>
            </form>
          </section>

          {/* Right: Live Cart & Tool Calls */}
          <section className="space-y-6 h-[70vh] overflow-y-auto">
            <div className="border border-black">
              <div className="border-b border-black px-4 py-2 font-semibold text-sm flex justify-between">
                <span>Live Cart</span>
                <span>₹{cart.totalAmount ?? 0}</span>
              </div>
              <div className="p-4 text-sm space-y-2">
                {cart.items?.length ? (
                  cart.items.map((item) => (
                    <div key={item.dishId} className="flex justify-between">
                      <span>
                        {item.name} × {item.quantity}
                      </span>
                      <span>₹{item.lineTotal}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-neutral-500">Cart is empty.</p>
                )}
              </div>
            </div>

            <div className="border border-black">
              <div className="border-b border-black px-4 py-2 font-semibold text-sm">
                MCP Tool Calls
              </div>
              <div className="p-4 space-y-3 text-xs font-mono">
                {toolCalls.length ? (
                  toolCalls.map((tc, i) => (
                    <div key={i} className="border border-neutral-300 p-2">
                      <div className="font-bold">{tc.tool}({JSON.stringify(tc.args)})</div>
                      <pre className="mt-1 overflow-x-auto max-h-40">
                        {JSON.stringify(tc.result, null, 2)}
                      </pre>
                    </div>
                  ))
                ) : (
                  <p className="text-neutral-500 font-sans text-sm">
                    No tool calls yet.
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