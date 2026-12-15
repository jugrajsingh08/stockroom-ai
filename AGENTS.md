# Stockroom

Preserve Stockroom branding and existing flows. This is a TypeScript assessment for a Nike catalog with synthetic stock and sales. Keep the source links and demo labels. Work incrementally in the current workspace. Use PowerShell and npm.cmd on Windows.

## Architecture

- Root npm workspaces cover frontend, backend and mcp-server. Use Node 22.19 or compatible newer Node. Keep the lockfile.
- React, Vite, Tailwind, Lucide and Recharts use same-origin /api requests. Vite proxies development traffic. Express serves frontend/dist with --production. The flag selects static hosting independently of NODE_ENV.
- backend/src/db.ts loads root .env. PGlite persists in .local-db for development. Tests use memory. Cloud access uses pg with TLS and DATABASE_URL. The Supabase SDK helper is separate. See docs/setup.txt.
- backend/sql/schema.sql is the initial migration. seed.sql is for a new assessment schema only. Never rerun it against live data. Add numbered forward migrations for future schema changes and test upgrades on disposable databases.
- Express routes authenticate and validate transport details. Keep business rules, role checks and transactional audit writes in services.ts. Archive products to retain history. Inventory imports replace counts by SKU. Sales imports append historical rows without adjusting stock. USD prices use two decimal places.
- The Command Center uses @google/genai and backend/src/assistant.ts for bounded tool calling. backend/src/tools.ts owns Zod declarations and role checks. backend/src/sheets.ts handles spreadsheets for both UI paths. Keep pending operations server-side. Do not register the confirmation endpoint as a model tool. The official SDK exposes stateless Streamable HTTP at /mcp. The local stdio bridge uses the same endpoint. Authorize every request, including discovery and calls. Keep stdout protocol-only.

## Engineering and security

Use strict TypeScript, ES modules, .js suffixes for relative backend imports, Zod at trust boundaries, parameterized SQL, explicit response fields and Prettier. Avoid new any types. Keep UI usable at 390px and desktop. Do not print credentials, connection strings, hashes, tokens or sensitive request bodies. Keep secrets outside source, frontend bundles, screenshots and VITE_ variables. Never downgrade TLS or disable RLS. Do not use production data in tests.

Admin manages products and reads audit history. Managers create and edit products, adjust inventory and import/export. Only admins can archive. Analysts read and export. Scoped agents have only individual grants. Human admins review agent mutations through Agents. Recheck key grants before execution. Viewer keys are read-only. Never trust roles supplied by a browser or a model. Enforce permissions in services even when the UI hides actions. Use bcrypt for passwords and high-entropy random API keys stored as digests. Rotate JWT_SECRET to invalidate existing tokens when required. Remote demo provisioning requires explicit opt-in.

## Checks and remaining milestones

Run npm.cmd run typecheck, npm.cmd run build and npm.cmd test. Run npm.cmd run test:browser with Chrome for UI changes. This also runs the API suite. Inspect ignored test-results screenshots. Use one persistent local server at a time.

1. Verify migrations, TLS, RLS, restricted runtime permissions and account provisioning on a disposable Supabase project. Document measured results.
2. Add session revocation, stronger upload resource limits, sales pagination and deployment monitoring before public use.
3. No unrestricted SQL tools. Move chat state and single-use decisions to a shared transactional store before horizontal scaling.
4. Add cloud smoke tests, accessibility checks, backup and restore drills, and hosted verification. Report local and cloud evidence separately.

Run npm.cmd run test:ai after building for isolated tool checks. The opt-in test:ai:live and test:browser:live scripts consume Gemini quota and send synthetic records only. See docs/command-center.txt.

## Agent integrations and deployment

Use backend/src/agent.ts for the versioned JSON API and human key-management routes, backend/src/mcp.ts for Streamable HTTP, and backend/src/discovery.ts for OpenAPI and capabilities. Never expose approval as an agent tool. Run npm.cmd run spec after building to regenerate docs/openapi.json and docs/agent-manifest.json. Run npm.cmd run test:agents and npm.cmd run test:brand. Preserve source records and synthetic labeling. Read docs/agents.md, docs/brand-setup.md and docs/deployment.md. Never deploy, run a cloud migration or reseed a live catalog as part of a test. Keep the Render service single-instance until approvals use durable storage.
