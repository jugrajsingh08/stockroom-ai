import express from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  agentAuth,
  agentLimit,
  agentErrors,
  granted,
  invoke,
  problem,
} from "./agent.js";
import { Failure, type Actor } from "./services.js";

export const mcp = express.Router();
mcp.use(
  (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    if (origin && origin !== process.env.PUBLIC_ORIGIN)
      throw new Failure(403, "Origin not permitted");
    next();
  },
  agentLimit,
  agentAuth,
);
mcp.post("/", express.json({ limit: "3mb" }), async (req, res) => {
  const actor: Actor = res.locals.actor;
  const server = new Server(
    { name: "stockroom", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: granted(actor).map((t) => ({
      name: t.name,
      description:
        t.description +
        (t.requiresApproval
          ? " Proposes only. A human administrator must approve."
          : ""),
      inputSchema: { ...t.inputSchema, type: "object" as const },
      annotations: {
        readOnlyHint: !t.requiresApproval,
        destructiveHint: t.name === "delete_product",
        openWorldHint: false,
      },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      const result = await invoke(actor, params.name, params.arguments ?? {});
      return {
        structuredContent: result,
        content: [{ type: "text" as const, text: JSON.stringify(result) }],
      };
    } catch (err) {
      return {
        isError: true,
        content: [
          { type: "text" as const, text: JSON.stringify(problem(err).error) },
        ],
      };
    }
  });
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void server.close().catch(() => {});
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
mcp.use((_, res) => {
  res
    .set("Allow", "POST")
    .status(405)
    .json({ error: { code: "METHOD_NOT_ALLOWED", message: "Use MCP POST" } });
});
mcp.use(agentErrors);
