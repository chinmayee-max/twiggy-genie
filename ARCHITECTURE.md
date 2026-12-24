# Twiggy Genie — Architecture

Twiggy Genie is an AI food-ordering commerce agent built with **Next.js (App Router)**, **Prisma + SQLite**, the **Gemini API**, and a remote **Model Context Protocol (MCP)** server.

## 1. System Overview

```text
┌──────────────────────┐        POST /api/chat         ┌───────────────────────────┐
│   Genie Web Client   │ ────────────────────────────► │   Next.js API Route       │
│  (Chat, Live Cart,   │ ◄──────────────────────────── │   src/app/api/chat        │
│   MCP Tool Trace)    │   reply + toolCalls + cart    │  (Gemini Tool-Call Loop)  │
└──────────────────────┘                               └─────────────┬─────────────┘
                                                                     │
                                              [http://127.0.0.1](http://127.0.0.1):PORT/mcp
                                              (Authorization: Bearer tg_...)
                                                                     │
                                                                     ▼
┌──────────────────────┐        POST /api/eval/token   ┌───────────────────────────┐
│ External MCP Clients │ ────────────────────────────► │   Remote MCP Server       │
│ & Eval Scripts       │        POST /mcp (JSON-RPC)   │   /mcp                    │
└──────────────────────┘ ────────────────────────────► │  8 Typed Tools +          │
                                                       │  src/lib/guardrails.ts    │
                                                       └─────────────┬─────────────┘
                                                                     │
                                                                     ▼
                                                       ┌───────────────────────────┐
                                                       │   Prisma ORM + SQLite     │
                                                       │   prisma/dev.db           │
                                                       │  (120 Restaurants,        │
                                                       │   3,000 Dishes, Orders)   │
                                                       └───────────────────────────┘