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

const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
];

const QUICK_PROMPTS = [
  { label: "Search restaurants", emoji: "🍽️", value: "search restaurants" },
  { label: "Show veg dishes", emoji: "🥗", value: "show veg dishes" },
  { label: "Preview order", emoji: "🧾", value: "preview order" },
  { label: "Test guardrail", emoji: "🛡️", value: "add D0002" },
];

const CATEGORIES = [
  { label: "Biryani", emoji: "🍛" },
  { label: "South Indian", emoji: "🥞" },
  { label: "North Indian", emoji: "🍲" },
  { label: "Healthy", emoji: "🥗" },
  { label: "Chinese", emoji: "🍜" },
  { label: "Pizza", emoji: "🍕" },
  { label: "Desserts", emoji: "🍨" },
  { label: "Beverages", emoji: "🥤" },
];

const FEATURED_SPOTS = [
  {
    name: "Spice Garden Kitchen",
    cuisines: "North Indian, Tandoor, Veg",
    rating: "4.6",
    time: "22–28 mins",
    offer: "₹125 OFF",
    emoji: "🍛",
    gradient: "from-amber-400 to-orange-500",
    prompt: "show top veg dishes from North Indian restaurants",
  },
  {
    name: "Sattvic Thali House",
    cuisines: "Jain, Pure Veg, Thalis",
    rating: "4.8",
    time: "20–25 mins",
    offer: "FREE DELIVERY",
    emoji: "🥗",
    gradient: "from-emerald-400 to-teal-500",
    prompt: "show me pure veg and jain-friendly dishes",
  },
  {
    name: "Dosa & Filter Co.",
    cuisines: "South Indian, Tiffin",
    rating: "4.5",
    time: "18–24 mins",
    offer: "20% OFF",
    emoji: "🥞",
    gradient: "from-orange-400 to-rose-500",
    prompt: "find South Indian restaurants near me",
  },
  {
    name: "Wok & Roll Express",
    cuisines: "Chinese, Noodles, Bowls",
    rating: "4.4",
    time: "25–32 mins",
    offer: "₹100 OFF",
    emoji: "🍜",
    gradient: "from-red-400 to-amber-500",
    prompt: "search for Chinese bowls under 400",
  },
  {
    name: "Oven Craft Pizzeria",
    cuisines: "Italian, Wood-fired Pizza",
    rating: "4.7",
    time: "28–35 mins",
    offer: "BUY 1 GET 1",
    emoji: "🍕",
    gradient: "from-yellow-400 to-orange-500",
    prompt: "search for pizza and Italian restaurants",
  },
  {
    name: "Royal Dum Biryani",
    cuisines: "Hyderabadi, Biryani, Kebabs",
    rating: "4.6",
    time: "30–38 mins",
    offer: "₹150 OFF",
    emoji: "🍚",
    gradient: "from-orange-500 to-amber-600",
    prompt: "show me popular biryani dishes",
  },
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

        if (trimmed.startsWith("###")) {
          return (
            <h4
              key={i}
              className="text-xs font-bold text-stone-900 pt-2 first:pt-0"
            >
              {renderFormattedInline(trimmed.replace(/^###\s*/, ""))}
            </h4>
          );
        }

        if (trimmed.startsWith("* ") || trimmed.startsWith("- ")) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-orange-500 mt-1 text-[9px]">●</span>
              <p className="leading-relaxed">
                {renderFormattedInline(trimmed.slice(2))}
              </p>
            </div>
          );
        }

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

  // Floating Genie popup state
  const [isOpen, setIsOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<"chat" | "cart" | "tools">("chat");

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen && activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, isOpen, activeTab]);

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
        setIsOpen(true);
        setActiveTab("chat");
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
    setActiveTab("chat");
  }

  async function sendPrompt(text: string) {
    if (!text.trim() || !token || loading) return;
    setIsOpen(true);
    setActiveTab("chat");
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

  function handleSpotClick(prompt: string) {
    setIsOpen(true);
    setActiveTab("chat");
    if (token && !loading) {
      void sendPrompt(prompt);
    }
  }

  const cartTotal = cart.totalAmount ?? 0;
  const cartCount = cart.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const requiresHighValueConfirm = cartTotal > 2000;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 font-sans relative pb-28">
      {/* Sticky Twiggy App Top Navbar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Brand + City */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center text-white text-xl shadow-sm">
              🍽️
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight text-stone-900">
                  twiggy
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
                  Genie MCP
                </span>
              </div>
              <p className="text-[11px] text-stone-500 leading-none">
                Delivering in <span className="font-semibold text-stone-700">{city}</span>
              </p>
            </div>
          </div>

          {/* Session / Profile Controls */}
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
              <button
                type="button"
                onClick={() => {
                  setIsOpen(true);
                  setActiveTab("cart");
                }}
                className="bg-orange-50 text-orange-700 border border-orange-200 px-3 py-1 rounded-full font-semibold hover:bg-orange-100 transition-colors"
              >
                🛒 {cartCount} • ₹{cartTotal}
              </button>
              <button
                onClick={resetSession}
                className="border border-stone-200 text-stone-700 px-3 py-1 rounded-full font-medium hover:bg-stone-900 hover:text-white hover:border-stone-900 transition-colors"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Twiggy Food App Background Feed */}
      <main className="max-w-7xl mx-auto px-4 md:px-6 pt-6 space-y-8">
        {/* Hero Banner */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-orange-500 via-orange-500 to-amber-500 text-white p-6 md:p-10 shadow-md">
          <div className="relative z-10 max-w-2xl space-y-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider bg-white/20 backdrop-blur px-3 py-1 rounded-full">
              ✨ AI-Powered Ordering • MCP 8 Tools
            </span>
            <h1 className="text-2xl md:text-4xl font-extrabold tracking-tight leading-tight">
              Craving something delicious in {city}?
            </h1>
            <p className="text-sm md:text-base text-orange-50 max-w-xl">
              Ask <span className="font-bold text-white">Twiggy Genie</span> in the bottom-right corner to discover menus, build your cart, and enforce your dietary &amp; spending guardrails automatically.
            </p>
            <div className="pt-1 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(true);
                  setActiveTab("chat");
                }}
                className="bg-white text-orange-600 font-bold text-sm px-5 py-2.5 rounded-xl shadow-sm hover:bg-orange-50 transition-colors"
              >
                Open Genie Assistant →
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(true);
                  setActiveTab("tools");
                }}
                className="bg-white/15 border border-white/30 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-white/25 transition-colors"
              >
                ⚡ Inspect MCP Tools ({toolCalls.length})
              </button>
            </div>
          </div>
          <div className="hidden md:flex absolute right-10 top-1/2 -translate-y-1/2 text-[110px] opacity-25 select-none pointer-events-none">
            🍜
          </div>
        </section>

        {/* Categories Row */}
        <section className="space-y-3">
          <h2 className="text-base font-bold text-stone-800">
            What&apos;s on your mind?
          </h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.label}
                type="button"
                onClick={() => handleSpotClick(`show me ${cat.label} dishes`)}
                className="shrink-0 bg-white border border-stone-200 rounded-2xl px-4 py-3 flex items-center gap-2.5 shadow-xs hover:border-orange-300 hover:shadow-sm transition-all"
              >
                <span className="text-xl">{cat.emoji}</span>
                <span className="text-xs font-semibold text-stone-700">
                  {cat.label}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Restaurant Cards Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base md:text-lg font-bold text-stone-900">
              Top restaurants in {city}
            </h2>
            <span className="text-xs text-stone-500">
              Click any card to ask Genie
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURED_SPOTS.map((spot) => (
              <button
                key={spot.name}
                type="button"
                onClick={() => handleSpotClick(spot.prompt)}
                className="group text-left bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs hover:shadow-md hover:border-orange-300 transition-all"
              >
                <div
                  className={`h-36 bg-gradient-to-br ${spot.gradient} p-4 flex flex-col justify-between relative overflow-hidden`}
                >
                  <span className="self-start text-[10px] font-extrabold uppercase tracking-wider bg-black/50 text-white backdrop-blur px-2.5 py-1 rounded-lg">
                    {spot.offer}
                  </span>
                  <span className="text-5xl self-end group-hover:scale-110 transition-transform">
                    {spot.emoji}
                  </span>
                </div>
                <div className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-stone-900 text-sm truncate">
                      {spot.name}
                    </h3>
                    <span className="shrink-0 text-[11px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded-md">
                      ★ {spot.rating}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 truncate">
                    {spot.cuisines}
                  </p>
                  <div className="pt-1 flex items-center justify-between text-[11px] font-medium text-stone-400">
                    <span>⏱ {spot.time}</span>
                    <span className="text-orange-600 font-semibold group-hover:underline">
                      Ask Genie →
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </main>

      {/* Floating Twiggy Genie Popup Window */}
      {isOpen && (
        <aside className="fixed bottom-20 right-4 md:right-6 z-50 w-[calc(100vw-2rem)] sm:w-[410px] h-[600px] max-h-[calc(100vh-7rem)] bg-white border border-stone-200 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
          {/* Popup Header */}
          <div className="bg-gradient-to-r from-orange-500 to-amber-500 text-white px-4 py-3 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-sm font-bold">
                G
              </div>
              <div>
                <p className="font-bold text-sm leading-tight">Twiggy Genie</p>
                <p className="text-[11px] text-orange-100 flex items-center gap-1.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      token ? "bg-emerald-300" : "bg-white/60"
                    }`}
                  />
                  {token ? `${city} • ${diet}` : "Start a session above"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-sm font-bold transition-colors"
              aria-label="Minimize Genie"
            >
              ✕
            </button>
          </div>

          {/* Popup Tabs */}
          <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50 text-xs font-semibold shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`py-2.5 transition-colors border-b-2 ${
                activeTab === "chat"
                  ? "border-orange-500 text-orange-600 bg-white"
                  : "border-transparent text-stone-500 hover:text-stone-800"
              }`}
            >
              💬 Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("cart")}
              className={`py-2.5 transition-colors border-b-2 ${
                activeTab === "cart"
                  ? "border-orange-500 text-orange-600 bg-white"
                  : "border-transparent text-stone-500 hover:text-stone-800"
              }`}
            >
              🛒 Cart ({cartCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("tools")}
              className={`py-2.5 transition-colors border-b-2 ${
                activeTab === "tools"
                  ? "border-orange-500 text-orange-600 bg-white"
                  : "border-transparent text-stone-500 hover:text-stone-800"
              }`}
            >
              ⚡ Tools ({toolCalls.length})
            </button>
          </div>

          {/* Tab Body: CHAT */}
          {activeTab === "chat" && (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs bg-stone-50/60">
                {!messages.length && !loading && (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2.5">
                    <div className="w-12 h-12 rounded-2xl bg-orange-100 flex items-center justify-center text-2xl">
                      🍜
                    </div>
                    <p className="font-bold text-stone-800 text-sm">
                      Hi! I&apos;m your AI food buddy.
                    </p>
                    <p className="text-[11px] text-stone-500 leading-relaxed">
                      Pick your diet, city, and allergens in the top bar and click{" "}
                      <span className="font-semibold text-orange-600">
                        Start Session
                      </span>{" "}
                      to unlock chat.
                    </p>
                  </div>
                )}

                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`flex items-end gap-2 ${
                      m.role === "user" ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] shrink-0 shadow-xs ${
                        m.role === "user"
                          ? "bg-stone-900 text-white"
                          : "bg-gradient-to-br from-orange-500 to-amber-500 text-white"
                      }`}
                    >
                      {m.role === "user" ? "U" : "G"}
                    </div>
                    <div
                      className={`px-3.5 py-2.5 max-w-[82%] shadow-xs ${
                        m.role === "user"
                          ? "bg-orange-500 text-white rounded-2xl rounded-br-sm"
                          : "bg-white border border-stone-200 text-stone-800 rounded-2xl rounded-bl-sm"
                      }`}
                    >
                      {m.role === "user" ? (
                        <p className="leading-relaxed whitespace-pre-wrap">
                          {m.text}
                        </p>
                      ) : (
                        <FormattedMessage text={m.text} />
                      )}
                    </div>
                  </div>
                ))}

                {loading && (
                  <div className="flex items-end gap-2">
                    <div className="w-6 h-6 rounded-full bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center text-[10px] shrink-0">
                      G
                    </div>
                    <div className="bg-white border border-stone-200 px-3.5 py-2.5 rounded-2xl rounded-bl-sm flex items-center gap-2 text-[11px] text-stone-500">
                      <span className="flex gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce [animation-delay:-0.3s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce [animation-delay:-0.15s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce" />
                      </span>
                      <span>Checking menus &amp; MCP…</span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Quick Chips + Input */}
              <div className="border-t border-stone-100 p-3 bg-white space-y-2 shrink-0">
                {token && (
                  <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    {QUICK_PROMPTS.map((chip) => (
                      <button
                        key={chip.value}
                        type="button"
                        disabled={loading}
                        onClick={() => void sendPrompt(chip.value)}
                        className="shrink-0 text-[11px] font-medium bg-orange-50 text-orange-700 border border-orange-200 px-2.5 py-1 rounded-full hover:bg-orange-500 hover:text-white hover:border-orange-500 transition-all disabled:opacity-40 flex items-center gap-1"
                      >
                        <span>{chip.emoji}</span>
                        <span>{chip.label}</span>
                      </button>
                    ))}
                  </div>
                )}
                <form onSubmit={handleSubmit} className="flex gap-2">
                  <input
                    className="flex-1 bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-400 focus:bg-white transition-all"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={
                      token ? "Ask Genie to order food…" : "Start session first"
                    }
                    disabled={!token || loading}
                  />
                  <button
                    type="submit"
                    disabled={!token || loading || !input.trim()}
                    className="bg-orange-500 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-xs hover:bg-orange-600 transition-all disabled:opacity-40"
                  >
                    Send
                  </button>
                </form>
              </div>
            </>
          )}

          {/* Tab Body: CART */}
          {activeTab === "cart" && (
            <div className="flex-1 flex flex-col overflow-hidden bg-stone-50/50">
              {requiresHighValueConfirm && (
                <div className="bg-amber-50 border-b border-amber-200 text-amber-800 px-4 py-2.5 text-xs font-medium flex items-center gap-2 shrink-0">
                  <span>⚠️</span>
                  <span>
                    Order exceeds ₹2,000 — explicit confirmation required before placing.
                  </span>
                </div>
              )}
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {cart.items?.length ? (
                  cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="bg-white border border-stone-200 rounded-xl p-3 flex items-center justify-between shadow-xs"
                    >
                      <div>
                        <p className="font-semibold text-stone-900 text-xs leading-tight">
                          {item.name}
                        </p>
                        <p className="text-[10px] font-mono text-stone-400 mt-0.5">
                          {item.dishId} • ₹{item.price} × {item.quantity}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-stone-800 text-xs">
                        ₹{item.lineTotal}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-stone-400 text-center py-10">
                    Your cart is empty. Ask Genie to add a dish!
                  </p>
                )}
              </div>
              <div className="border-t border-stone-200 bg-white p-4 flex items-center justify-between shrink-0">
                <span className="text-xs font-semibold text-stone-500">
                  Total Amount
                </span>
                <span className="font-mono text-base font-extrabold text-orange-600">
                  ₹{cartTotal}
                </span>
              </div>
            </div>
          )}

          {/* Tab Body: MCP TOOL CALLS */}
          {activeTab === "tools" && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2 bg-stone-50/50">
              {toolCalls.length ? (
                toolCalls.map((tc, i) => {
                  const blocked = isBlockedResult(tc.result);
                  const isOpenTool = expandedTool === i;
                  return (
                    <div
                      key={i}
                      className="bg-white border border-stone-200 rounded-xl overflow-hidden text-xs font-mono shadow-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedTool(isOpenTool ? null : i)}
                        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-stone-50 transition-colors"
                      >
                        <span className="font-semibold text-stone-800 truncate">
                          {tc.tool}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-[9px] px-2 py-0.5 rounded-full uppercase font-bold ${
                              blocked
                                ? "bg-rose-100 text-rose-700"
                                : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {blocked ? "Guardrail" : "OK"}
                          </span>
                          <span className="text-stone-400">
                            {isOpenTool ? "−" : "+"}
                          </span>
                        </div>
                      </button>
                      {isOpenTool && (
                        <div className="border-t border-stone-100 p-2.5 bg-stone-50 space-y-1.5">
                          <div className="text-[10px] text-stone-500 break-all">
                            args: {JSON.stringify(tc.args)}
                          </div>
                          <pre className="overflow-x-auto max-h-40 text-[10px] leading-snug bg-stone-900 text-stone-100 rounded-lg p-2.5">
                            {JSON.stringify(tc.result, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="text-xs text-stone-400 text-center py-10">
                  No MCP tool calls yet. Every tool call and guardrail block will appear here.
                </p>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="fixed bottom-5 right-4 md:right-6 z-50 flex items-center gap-2.5 bg-gradient-to-r from-orange-500 to-amber-500 text-white px-5 py-3 rounded-full shadow-xl hover:shadow-2xl hover:scale-105 active:scale-95 transition-all font-bold text-sm"
      >
        <span className="text-lg">{isOpen ? "✕" : "✨"}</span>
        <span>{isOpen ? "Close Genie" : "Ask Genie"}</span>
        {cartCount > 0 && (
          <span className="ml-0.5 bg-white text-orange-600 text-xs font-extrabold px-2 py-0.5 rounded-full shadow-xs">
            {cartCount}
          </span>
        )}
      </button>
    </div>
  );
}