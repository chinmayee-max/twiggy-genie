const BASE_URL = "http://localhost:3000";

function assert(condition, label, extra = "") {
  if (condition) {
    console.log(`PASS: ${label}`);
  } else {
    console.error(`FAIL: ${label}${extra ? ` — ${extra}` : ""}`);
    process.exitCode = 1;
  }
}

async function callMcp(token, method, params = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function callTool(token, name, args = {}) {
  const { status, json } = await callMcp(token, "tools/call", {
    name,
    arguments: args,
  });
  if (json?.error) {
    return { status, parsed: { error: json.error.message ?? JSON.stringify(json.error) } };
  }
  const text = json?.result?.content?.[0]?.text ?? "";
  let parsed = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  return { status, parsed };
}

async function main() {
  console.log("Running Twiggy Genie MCP & Guardrail Eval (0 Gemini calls)...\n");

  const unauth = await callMcp(null, "tools/list");
  assert(
    unauth.status === 401 || unauth.json?.error,
    "Unauthenticated /mcp request rejected",
    `status=${unauth.status}`
  );

  const tokRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", city: "Bengaluru" }),
  });
  const tokData = await tokRes.json();
  const token = tokData.token;
  assert(Boolean(token), "POST /api/eval/token issued bearer token");
  if (!token) return;

  const listRes = await callMcp(token, "tools/list");
  const tools = listRes.json?.result?.tools ?? [];
  assert(
    tools.length === 8,
    `tools/list returned 8 MCP tools (got ${tools.length})`,
    tools.map((t) => t.name).join(", ")
  );

  const searchRes = await callTool(token, "search_restaurants", {
    city: "Bengaluru",
  });
  const restaurants = searchRes.parsed?.restaurants ?? [];
  assert(
    restaurants.length > 0,
    `search_restaurants returned restaurants (got ${restaurants.length})`
  );

  let nonVegDish = null;
  let vegDish = null;
  for (const r of restaurants.slice(0, 15)) {
    const menuRes = await callTool(token, "get_menu", { restaurantId: r.id });
    const dishes = menuRes.parsed?.dishes ?? [];
    for (const d of dishes) {
      if (d.isVeg === false && !nonVegDish) nonVegDish = d;
      if (d.isVeg === true && !vegDish) vegDish = d;
      if (nonVegDish && vegDish) break;
    }
    if (nonVegDish && vegDish) break;
  }

  assert(Boolean(nonVegDish), "Found a seeded non-veg dish for guardrail test");
  assert(Boolean(vegDish), "Found a seeded veg dish for order test");

  if (nonVegDish) {
    const blockRes = await callTool(token, "add_to_cart", {
      dishId: nonVegDish.id,
      quantity: 1,
    });
    assert(
      blockRes.parsed?.guardrailBlocked === true || Boolean(blockRes.parsed?.error),
      `Veg guardrail blocked non-veg dish ${nonVegDish.id} (${nonVegDish.name})`,
      JSON.stringify(blockRes.parsed)
    );
  }

  if (vegDish) {
    const highQty = Math.ceil(2100 / Math.max(1, Number(vegDish.price ?? 200)));
    await callTool(token, "add_to_cart", {
      dishId: vegDish.id,
      quantity: highQty,
    });
    const previewRes = await callTool(token, "preview_order", {});
    assert(
      previewRes.parsed?.requiresExplicitReconfirm === true,
      `preview_order flagged >₹2,000 order for explicit confirmation`,
      JSON.stringify(previewRes.parsed)
    );

    const confirmationId = previewRes.parsed?.confirmationId;
    const placeBlocked = await callTool(token, "place_order", {
      confirmationId,
    });
    assert(
      placeBlocked.parsed?.guardrailBlocked === true ||
        Boolean(placeBlocked.parsed?.error),
      "place_order blocked >₹2,000 order without confirmedAbove2000: true",
      JSON.stringify(placeBlocked.parsed)
    );

    const placeConfirmed = await callTool(token, "place_order", {
      confirmationId,
      confirmedAbove2000: true,
    });
    assert(
      !placeConfirmed.parsed?.error && !placeConfirmed.parsed?.guardrailBlocked,
      "place_order succeeded with confirmedAbove2000: true",
      JSON.stringify(placeConfirmed.parsed)
    );
  }

  console.log("\nEval complete.");
}

main().catch((err) => {
  console.error("Eval crashed:", err);
  process.exit(1);
});
