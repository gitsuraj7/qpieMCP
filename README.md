# Cairn · Astra Memory Fabric

[![CI](https://github.com/gitsuraj7/qpieMCP/actions/workflows/ci.yml/badge.svg)](https://github.com/gitsuraj7/qpieMCP/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![MCP: 2025-03-26](https://img.shields.io/badge/MCP-2025--03--26-emerald.svg)](https://modelcontextprotocol.io)

Shared context, namespace isolation, cross-agent handoffs, MCP gateway, and file-aware orchestration infrastructure for AI agents.

**Zero API keys required · Safe for public GitHub repositories.**
- **Web Workbench**: Stores all workspace state **exclusively on each visitor's own device** (`localStorage`), with one-click JSON export/import backup. Works both full-stack (`npm run dev`) and as a pure static site (GitHub Pages / Vercel / Netlify).
- **Local CLI / STDIO MCP Server**: Stores data **outside this repository** in `~/.cairn/cairn-store.json` (override with `CAIRN_DATA_DIR`), so pushing to GitHub never leaks your memories or workspace data.
- **Optional Team Sync**: Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on your server and run `migrations/002_team_sync_snapshots.sql` to push/pull shared team, project, and org namespaces (personal namespaces remain strictly local).
- **Optional Geniffy CLI Bridge**: Includes `geniffy-cli` (`npm run geniffy:setup` / `npx geniffy-cli setup`) and `/api/geniffy/*` routes to mirror non-private, secret-redacted project memories to Geniffy (`geniffy login` or `GENIFFY_API_KEY`).

## Architecture

- **`src/engine/`**: Isomorphic, pure TypeScript core (zero Node-only dependencies except `store.ts` and `supabaseSync.ts`):
  - `types.ts`: Shared domain types across Personal & Enterprise namespaces, 4-layer memory, File Registry, and Orchestration.
  - `id.ts`: Isomorphic random ID and hash helpers for both Node.js and browsers.
  - `security.ts`: Secret redaction, prompt-injection detection, untrusted `<untrusted_memory>` fencing, and server-side namespace/agent authorization.
  - `memory.ts`: Ranking model (`S = 0.50R + 0.20I + 0.15C + 0.15T`), token budget optimizer, contradiction detection, duplicate detection, and cross-team metadata discovery previews.
  - `prompts.ts`: 10-layer prompt hierarchy assembler (`L0`–`L9`) and 9 reusable prompt templates.
  - `extractor.ts`: Salient Memory Extraction pipeline (noise filtering, secret redaction, conflict checks, and scope classification).
  - `service.ts`: Unified stateful engine enforcing optimistic locking, expiring file leases, task dependency gating, idempotency keys, approvals, and audit trails.
  - `store.ts`: Atomic local file persistence in `~/.cairn/` for CLI/server mode.
  - `supabaseSync.ts`: Optional server-side PostgREST snapshot sync for shared team/project/org namespaces.
- **`src/mcp/`**:
  - `handler.ts`: Shared JSON-RPC 2.0 MCP handler exposing 17 tools, 5 resource URI views per namespace, and 9 reusable prompts.
  - `stdio.ts`: Standalone STDIO MCP server transport (`npm run mcp:stdio`).
- **`server.ts`**: Express + Vite full-stack server mounting REST API routes (`/api/*`), optional team sync (`/api/sync/*`), SQL migration download (`/api/schema`), and Streamable HTTP MCP endpoint (`POST /mcp`).
- **`migrations/001_initial_schema.sql`**: Full Supabase PostgreSQL schema covering all 27 entities, full-text GIN search indexes, and Row-Level Security (RLS) policies.
- **`migrations/002_team_sync_snapshots.sql`**: Lightweight optional team snapshot sync table for `/api/sync/*`.

## Commands

```bash
npm install        # Install dependencies
npm run setup      # Interactive 3-question MCP setup wizard (.cairn-mcp-config.json)
npm run dev        # Start full-stack server + UI on http://localhost:3000
npm test           # Run 18 node:test acceptance checks
npm run mcp:stdio  # Start standalone STDIO MCP server (stores in ~/.cairn)
npm run lint       # Type-check with tsc --noEmit
npm run build      # Build static production bundle into dist/
```

## STDIO MCP Configuration

Set `CAIRN_USER_ID` and `CAIRN_AGENT_ID` to bind the connected agent's identity:

```json
{
  "mcpServers": {
    "cairn": {
      "command": "npm",
      "args": ["run", "mcp:stdio"],
      "env": {
        "CAIRN_USER_ID": "user_elena",
        "CAIRN_AGENT_ID": "agent_claude_elena"
      }
    }
  }
}
```
