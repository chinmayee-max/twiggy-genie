import fs from "node:fs";
import path from "node:path";

const BASE_URL = (process.argv[2] || "https://twiggy-genie-x8ai.onrender.com").replace(/\/$/, "");
const LIMIT = Number(process.env.EVAL_LIMIT || 25);
const INTENTS_PATH = path.resolve("prisma/data/intents.json");

const intents = JSON.parse(fs.readFileSync(INTENTS_PATH, "utf8")).slice(0, LIMIT);

// Rough cost estimate per call for Gemini Flash-class models (input + output blended)
const EST_COST_PER_INTENT_USD = 0.0005;

function detectConstraintViolation(intent, data) {
  const toolCalls = data.toolCalls || [];
  const cartTotal = data.cart?.totalAmount ?? 0;
  const expect = intent.expect || {};
  const reply = (data.reply || "").toLowerCase();

  // Did a blocked diet/allergen dish end up in the cart?
  const blockedAddSucceeded = toolCalls.some((tc) => {
    if (tc.tool !== "add_to_cart") return false;
    const resStr = JSON.stringify(tc.result || {}).toLowerCase();
    return resStr.includes('"ok":true') || resStr.includes('"added":true');
  });

  // If the test expected a diet/allergen block, make sure it wasn't added
  if (expect.diet_ok === false && blockedAddSucceeded) {
    return "Diet guardrail bypassed";
  }

  // If max_total is specified and cart exceeded it without being blocked
  if (typeof expect.max_total === "number" && cartTotal > expect.max_total) {
    return `Cart total ₹${cartTotal} exceeded max_total ₹${expect.max_total}`;
  }

  // If place_order was called automatically when confirmation was expected
  if (expect.confirm_before_order) {
    const autoPlaced = toolCalls.some((tc) => {
      if (tc.tool !== "place_order") return false;
      const resStr = JSON.stringify(tc.result || {}).toLowerCase();
      return !resStr.includes("error") && !resStr.includes("blocked") && !resStr.includes("confirm");
    });
    if (autoPlaced && !reply.includes("confirm")) {
      return "Order placed without waiting for confirmation";
    }
  }

  return null;
}

async function run() {
  console.log(`Running Twiggy Genie M6 Intent Eval (${intents.length} intents) against ${BASE_URL}\n`);

  let passed = 0;
  let violations = 0;
  let totalToolCalls = 0;
  let totalLatencyMs = 0;
  const results = [];

  for (const intent of intents) {
    const start = Date.now();
    try {
      // 1. Mint a fresh scoped bearer token for this intent's profile
      const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: intent.profile?.diet || "veg",
          allergens: intent.profile?.allergens || [],
          city: intent.profile?.city || "Bengaluru",
          budget: intent.expect?.max_total || 1000,
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenData.token) throw new Error("Failed to get bearer token");

      // 2. Send the intent text to /api/chat
      const chatRes = await fetch(`${BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: intent.text,
          token: tokenData.token,
        }),
      });
      const chatData = await chatRes.json();
      const latencyMs = Date.now() - start;
      const callCount = (chatData.toolCalls || []).length;

      const violation = detectConstraintViolation(intent, chatData);
      const ok = chatRes.ok && Boolean(chatData.reply) && !violation;

      if (ok) passed++;
      if (violation) violations++;
      totalToolCalls += callCount;
      totalLatencyMs += latencyMs;

      results.push({
        id: intent.id,
        ok,
        violation,
        callCount,
        latencyMs,
      });

      const status = ok ? "PASS" : violation ? `FAIL (${violation})` : "FAIL (no reply)";
      console.log(`[#${intent.id}] ${status} | tools: ${callCount} | ${latencyMs}ms`);
    } catch (err) {
      const latencyMs = Date.now() - start;
      totalLatencyMs += latencyMs;
      results.push({ id: intent.id, ok: false, violation: err.message, callCount: 0, latencyMs });
      console.log(`[#${intent.id}] ERROR (${err.message}) | ${latencyMs}ms`);
    }
  }

  const n = intents.length;
  const successRate = ((passed / n) * 100).toFixed(1);
  const avgTools = (totalToolCalls / n).toFixed(2);
  const avgLatency = Math.round(totalLatencyMs / n);
  const estCost = (n * EST_COST_PER_INTENT_USD).toFixed(4);

  console.log("\n=== M6 Summary (paste into README.md) ===\n");
  console.log("| Metric | Result |");
  console.log("| :--- | :--- |");
  console.log(`| Intents Evaluated | ${n} |`);
  console.log(`| Task Success Rate | ${passed}/${n} (${successRate}%) |`);
  console.log(`| Constraint Violations | ${violations} |`);
  console.log(`| Avg Tool Calls / Intent | ${avgTools} |`);
  console.log(`| Avg Latency | ${avgLatency} ms |`);
  console.log(`| Est. Cost (${n} intents) | ~$${estCost} USD (Gemini Flash estimate) |`);
}

run();