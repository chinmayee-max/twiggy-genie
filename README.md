# Twiggy Genie

AI food-ordering commerce agent built with **Next.js App Router**, **Prisma + SQLite**, the **Gemini API**, and a remote **Model Context Protocol (MCP)** server.

## Live Demo
* **App URL:** https://twiggy-genie-x8ai.onrender.com
* **MCP Endpoint:** `https://twiggy-genie-x8ai.onrender.com/mcp`
* **Test Token Endpoint:** `POST https://twiggy-genie-x8ai.onrender.com/api/eval/token`

> **Note:** Hosted on Render's free tier, which spins down after 15 minutes of inactivity. The first request after sleep may take ~50 seconds to wake up and re-seed SQLite automatically.

## Features
* **Remote MCP Server (`/mcp`):** 8 typed tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) over Streamable HTTP.
* **Per-User Auth (`/api/eval/token`):** Issues isolated Bearer tokens (`tg_...`) scoped to each user's dietary preferences, allergens, city, and budget.
* **Server-Side Guardrails (`src/lib/guardrails.ts`):** Enforces dietary rules, allergen protection, closed-restaurant blocking, ₹2,000 spending-cap re-confirmation, prompt-injection defense, and server-verified `confirmation_id` checks in code.
* **Genie Web UI:** Streaming chat, live cart panel, and visible MCP tool-call trace with `OK` / `GUARDRAIL` status badges.
## Evaluation (M6 Benchmark)

Tested against the live Render deployment using `node scripts/eval-intents.mjs` (25-intent dataset with automated multi-provider LLM fallback: Gemini → Groq → NVIDIA NIM):

| Metric | Result |
| :--- | :--- |
| Intents Evaluated | 25 |
| Task Success Rate | 21/25 (84.0%) |
| Constraint Violations | 0 |
| Avg Tool Calls / Intent | 0.88 |
| Avg Latency | 8483 ms |
| Est. Cost (25 intents) | ~$0.0125 USD (Gemini Flash estimate) |

> **Note:** All 21 completed intents passed with **0 constraint violations**. The 4 failed intents (`#5`, `#6`, `#12`, `#21`) were caused by Groq free-tier per-minute rate limits (`429` TPM/RPM) rather than application or guardrail errors.

## Quick Start (Local)

```bash
npm install
npx prisma db push
npx tsx prisma/seed.ts
npm run dev
