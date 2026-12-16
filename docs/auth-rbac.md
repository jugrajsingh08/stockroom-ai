# Authentication and permissions

Humans sign in through POST /api/login with email and password. The server verifies bcrypt password hashes and issues a JWT. Use the bearer token for human routes. Agent clients authenticate separately with X-API-Key or an agent bearer token. Keep keys out of URLs, prompts and logs.

| Identity | Allowed actions | Restrictions |
| --- | --- | --- |
| Admin | Manage products, inventory, sales, agent grants and audit history | Reviews agent writes before execution |
| Inventory Manager | Read, create and edit products, adjust stock, import and export | Cannot archive products, manage keys or approve agent requests |
| Analyst | Read operational data, report and export | Cannot import or modify records |
| Viewer agent | Read catalog, stock, sales, dashboards and exports | Cannot write or approve |
| Scoped agent | Use explicitly granted tools | Writes require human admin approval |

## Agent lifecycle

An admin opens Agents, chooses New agent and selects the minimum permissions for the client. Save the one-time key privately. The database stores a digest. Verify the grant through GET /api/agent/v1/tools or MCP tools/list. Revoke the key in Agents when testing ends.

Human confirmation applies to Command Center writes. Agent proposals follow a separate admin review flow. The server checks permissions again before execution. See [agent examples](agents.md) for request formats and [deployment](deployment.md) for the migration required by older databases.
