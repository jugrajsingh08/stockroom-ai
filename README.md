# Stockroom AI

Stockroom manages a Nike catalog with synthetic inventory and sales. Staff can import spreadsheets, track stock and review changes proposed through the Command Center. Agents use the same business rules through JSON and MCP.

[Live app](https://stockroom-iv6i.onrender.com) · [Five-minute demo](https://github.com/jugrajsingh08/stockroom-ai/releases/tag/assessment-demo) · [OpenAPI](https://stockroom-iv6i.onrender.com/openapi.json) · [Agent manifest](https://stockroom-iv6i.onrender.com/.well-known/stockroom-agent.json)

The free Render instance may need time to wake up. The demo uses isolated data and replays tool selection offline. The application executes the tools locally. Live Gemini responses and hosted test credentials require separate verification.

## Explore the project

| Start here | What to look for |
| --- | --- |
| [Live demo](https://stockroom-iv6i.onrender.com/) | Sign in with a test account to explore the catalog, inventory and sales dashboard. |
| [Watch without signing in](https://github.com/jugrajsingh08/stockroom-ai/releases/tag/assessment-demo) | Jump to 00:36 for Excel, 01:12 for prompt replay, 03:00 for dashboards, 03:36 for JSON or 04:12 for MCP. |
| [Architecture](docs/architecture.md) and [permissions](docs/auth-rbac.md) | Trace how a request reaches the database and which actions require approval. |
| [Sample MCP client](mcp-server/mcp.json) and [agent examples](docs/agents.md) | Connect a client and compare stock for the same SKU across the UI, JSON and MCP. |

[Source on GitHub](https://github.com/jugrajsingh08/stockroom-ai) · [More projects](https://github.com/jugrajsingh08#selected-work)

## Run locally

Use Node.js 22.19.0 and npm from the repository root. Start with a clean environment without production variables. In PowerShell run

```powershell
npm.cmd ci
Copy-Item .env.example .env -ErrorAction Stop
```

If you already have a private .env, keep it and review the settings below. Use DB_MODE=embedded and NODE_ENV=development. Leave DATABASE_URL and BRAND_CONFIG empty. Generate a different random value for each of JWT_SECRET, ADMIN_PASSWORD, MANAGER_PASSWORD, ANALYST_PASSWORD and VIEWER_API_KEY. Run this locally once per value and keep the results private.

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

For live prompts, set GEMINI_API_KEY in the root .env. Keep secrets out of the frontend and version control.

```powershell
npm.cmd run build
npm.cmd start
```

Open [localhost](http://127.0.0.1:43123). The embedded database initializes in .local-db. Sign in with admin@demo.test, manager@demo.test or analyst@demo.test and the corresponding local password. For hosted PostgreSQL see [deployment](docs/deployment.md). Never run sample seed scripts on an existing database.

## Try the workflows

- In Inventory, export XLSX and import the unchanged workbook. [Inventory CSV](sample-data/inventory.csv) replaces counts by SKU. [Sales CSV](sample-data/sales.csv) appends transactions, so repeated imports can duplicate sales.
- In Command Center, try “Show a revenue dashboard for the last seven days” or “Export inventory below ten units as XLSX.”
- On disposable data, ask “Set the stock of IX3088-500 to 12.” Review the proposed change and confirm or cancel it.
- For an import, attach the inventory CSV and ask “Validate this inventory file without applying any changes.”

## Agent JSON and MCP

[Agent base](https://stockroom-iv6i.onrender.com/api/agent/v1) · [Streamable HTTP MCP endpoint](https://stockroom-iv6i.onrender.com/mcp)

Use an agent key issued for the target instance. In PowerShell, supply STOCKROOM_AGENT_KEY privately in the shell environment before running these examples. The first request is public.

```powershell
$base = 'http://127.0.0.1:43123'
curl.exe "$base/api/health"
curl.exe -H "X-API-Key: $env:STOCKROOM_AGENT_KEY" "$base/api/agent/v1/inventory?sku=IX3088-500"
curl.exe -H "X-API-Key: $env:STOCKROOM_AGENT_KEY" "$base/api/agent/v1/tools"
```

For stdio, start the web service first. Copy the [sample MCP configuration](mcp-server/mcp.json) into your client's private configuration, replace the example script path with the absolute path to the built bridge and set STOCKROOM_AGENT_KEY in the root .env. The sample targets localhost. For a remote server change STOCKROOM_MCP_URL to the hosted MCP endpoint and use its dedicated key. Run `npm.cmd run mcp` from the root to start the bridge manually. It waits for a protocol client on stdin.

## Stack and checks

React, Vite, Tailwind and Recharts provide the UI. Express and TypeScript serve the API and production frontend. Storage uses PGlite locally or PostgreSQL on Supabase with TLS. Gemini selects tools validated with Zod. The MCP SDK supports HTTP and stdio.

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:agents
npm.cmd run test:ai
npm.cmd run test:brand
npm.cmd run test:browser
```

Build first. Browser tests require Chrome. The default AI test checks tool behavior offline.

[Architecture](docs/architecture.md) · [Roles and authentication](docs/auth-rbac.md) · [Agent examples](docs/agents.md) · [Reusable setup prompt](docs/setup-prompt.md)
