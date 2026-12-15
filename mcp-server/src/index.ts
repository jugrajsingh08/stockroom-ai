import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { readFileSync, existsSync } from "node:fs";

async function main() {
  const path = resolve(import.meta.dirname, "../../.env");
  const local = existsSync(path) ? parse(readFileSync(path)) : {};
  const key =
    process.env.STOCKROOM_AGENT_KEY ||
    local.STOCKROOM_AGENT_KEY ||
    local.VIEWER_API_KEY;
  const url = new URL(
    process.env.STOCKROOM_MCP_URL ||
      local.STOCKROOM_MCP_URL ||
      "http://127.0.0.1:" + (local.PORT || 43123) + "/mcp",
  );
  if (
    !key ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/mcp" ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
      ))
  )
    throw Error();
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
    !process.env.STOCKROOM_AGENT_KEY &&
    !local.STOCKROOM_AGENT_KEY
  )
    throw Error();
  const client = new Client({ name: "stockroom-bridge", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { "x-api-key": key }, redirect: "error" },
    }),
  );
  const server = new Server(
    { name: "stockroom", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      return await client.listTools();
    } catch {
      return { tools: [] };
    }
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      return await client.callTool(params, undefined, { timeout: 30000 });
    } catch {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: "Stockroom request failed. Check agent access and backend availability.",
          },
        ],
      };
    }
  });
  server.onclose = () => {
    void client.close();
  };
  await server.connect(new StdioServerTransport());
}
main().catch(() => {
  console.error(
    "Stockroom MCP could not connect. Check the server URL and agent access.",
  );
  process.exitCode = 1;
});
