# Stockroom agent API and MCP

Run `npm.cmd run build` and `npm.cmd start`. The local production preview uses http://127.0.0.1:43123 unless PORT is set. For existing Supabase databases first follow deployment.md. The Vite development proxy also forwards the discovery documents and MCP.

## Roles

| Identity | Access |
| --- | --- |
| Admin | All business operations, product archival, audit history, key management and agent decisions |
| Inventory Manager | Operational reads, create/edit products, update stock, import and export. Cannot archive, manage keys or approve agent requests |
| Analyst | Operational reads, reporting and exports. No writes or imports |
| Legacy viewer key | Read tools and exports. Existing operational read routes remain available until scoped or revoked |
| Scoped agent | Granted operations only. Mutations are proposals requiring a signed-in human administrator |

Use Agents to issue a dedicated key for each client. Copy the one-time display to a secret store within 60 seconds. Only the SHA-256 digest of the random 256-bit secret is stored. Permissions can be edited. Revocation is permanent. To rotate, issue a replacement under a new name and revoke the original. Names remain reserved. Refresh Agents to see pending proposals and recent activity.

## HTTP

The two public discovery documents are [OpenAPI](openapi.json) and [manifest](agent-manifest.json), served at /openapi.json and /.well-known/stockroom-agent.json. Regenerate with `npm.cmd run spec` after building. All /api/agent/v1 endpoints require X-API-Key or an agent bearer token. Human JWTs do not work here. Never pass credentials in a query or tool argument.

```powershell
$base = 'http://127.0.0.1:43123/api/agent/v1'
$headers = @{ 'X-API-Key' = $env:STOCKROOM_AGENT_KEY }
Invoke-RestMethod -Headers $headers -Uri "$base/tools"
Invoke-RestMethod -Headers $headers -Uri "$base/inventory/low-stock?threshold=10&page=1&limit=10"
Invoke-RestMethod -Headers $headers -Method Post -Uri "$base/tools/get_dashboard_metrics" -ContentType 'application/json' -Body '{"days":7}'
```

Collections return data and pagination with page, limit, total and pages. Page starts at 1. Limit defaults to 25 and caps at 100. Support for q, sku, category, inclusive from/to dates and threshold varies by endpoint. Tool bodies are raw argument objects. XLSX/CSV import tools require file_base64 and validate_only. Export downloads return a filename and base64 content. Errors return error.code and error.message. The API and MCP share an IP request limit of 180 per minute.

GET products requires search_products, product detail requires get_product, inventory requires get_inventory, low stock requires get_low_stock_products, sales requires get_sales and dashboard requires get_dashboard_metrics. Scopes authorize whole tools, not individual rows. Reports, exports and searches can reveal overlapping data.

The six write tools never execute directly. HTTP 202 returns data.requestId. Poll GET /requests/{id} with the originating key. An admin reviews the exact server-held proposal in Agents and approves or rejects once. Approval expires in five minutes. Status is retained for a further five minutes. Changing permissions or revoking the key invalidates pending requests. Agents cannot invoke the human decision route. Proposals live in one server process and expire on restart. Audit records persist.

## MCP

For Streamable HTTP configure /mcp with an X-API-Key header from the client secret store. Every POST authenticates independently. The transport is stateless with JSON responses. GET and DELETE return 405. Supply the exact allowed browser origin in PUBLIC_ORIGIN. Native clients can omit Origin.

For stdio start the backend first. Configure the client to launch node with the absolute path to mcp-server/dist/index.js as its only argument. Set STOCKROOM_MCP_URL to the trusted HTTPS /mcp URL and STOCKROOM_AGENT_KEY in the client environment. Loopback HTTP is allowed. Without explicit configuration the local bridge uses the root viewer key and local port. Do not use an npm banner-producing wrapper for stdio. No protocol credentials are included in tool arguments.

Run `npm.cmd run test:agents` to exercise both official SDK transports, roles, permission changes, approval and revocation with an isolated database.
