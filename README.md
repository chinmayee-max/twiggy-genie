# Twiggy Genie

An AI-powered food-ordering commerce platform and Model Context Protocol (MCP) server built with **Next.js 16 (App Router, Turbopack)**, **TypeScript**, **Prisma 6**, and **SQLite**.

Designed for the 5-day Twiggy Genie challenge (Dec 21–27, 2026), it enables both external AI assistants (via `/mcp`) and the built-in Genie web chat (`/api/chat`) to browse restaurants, manage carts, enforce dietary and spending guardrails, and place confirmed orders.

---

## Key Features

- **Seeded Commerce Database (SQLite + Prisma 6):** Seeded with 120 restaurants and 3,000 dishes via `prisma/seed.ts`.
- **Authenticated MCP Server (`/mcp`):** Exposes 8 commerce tools over JSON-RPC with bearer token authentication (`POST /api/eval/token`).
- **Guardrails & Safety (`src/lib/guardrails.ts`):** Enforces dietary restrictions (veg/non-veg), spending/price limits, prompt-injection resistance, and confirmation IDs before order placement.
- **Streaming Genie Chat (`/api/chat`):** Interactive web UI (`src/app/page.tsx`) with streaming responses and live tool-call visibility.
- **Zero-Cost Automated Evaluation:** `scripts/eval-guardrails.mjs` verifies 10/10 guardrail scenarios locally without requiring paid LLM API calls.

---

## Tech Stack

- **Framework:** Next.js 16.5.3 (App Router, Turbopack)
- **Language:** TypeScript
- **Database:** SQLite (`dev.db`) via Prisma 6
- **Validation:** Zod
- **Protocol:** Model Context Protocol (MCP)

---

## Local Setup

1. **Clone the repository**
   ```bash
   git clone [https://github.com/chinmayee-max/twiggy-genie.git](https://github.com/chinmayee-max/twiggy-genie.git)
   cd twiggy-genie