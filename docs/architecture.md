# Stockroom architecture

```mermaid
flowchart TD
  UI[React dashboard] -->|Human JWT| API[Express API]
  UI --> Chat[Command Center]
  Chat <-->|Tool selection| Gemini[Gemini]
  Chat --> Tools[Validated tools]
  Agent[Agent client] -->|X-API-Key| JSON["/api/agent/v1"]
  Client[MCP client] -->|stdio| Bridge[Node bridge]
  Bridge --> HTTP["/mcp"]
  Client -->|Streamable HTTP| HTTP
  HTTP --> Tools
  JSON --> Tools
  JSON --> Services
  Tools --> Services[Role checks and business services]
  API --> Services
  Services --> DB[(PGlite or Supabase PostgreSQL)]
  Services --> Audit[Transactional audit records]
  Audit --> DB
```

In development, Vite proxies API traffic. In production, Express serves the compiled UI and API from the same origin. The stdio bridge forwards requests to the HTTP service. Pending approvals and conversations live in process memory and are lost on restart. Use one instance. The health endpoint reports startup readiness and does not continuously test database connectivity.
