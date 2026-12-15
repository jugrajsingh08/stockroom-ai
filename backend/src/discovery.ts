import { toolDefinitions } from "./tools.js";
export const base = "/api/agent/v1";
export const tools = toolDefinitions.map((t) => {
  const { $schema, ...schema } = t.inputSchema;
  const inputSchema = t.name.startsWith("import_")
    ? {
        ...schema,
        properties: {
          ...(schema.properties as object),
          file_base64: {
            type: "string",
            contentEncoding: "base64",
            description: "CSV or XLSX, up to 2 MB",
          },
        },
        required: ["validate_only", "file_base64"],
      }
    : schema;
  return {
    name: t.name,
    description: t.description,
    inputSchema,
    requiresApproval: t.permission !== "read",
  };
});
export const routes = [
  ["", "Discover capabilities"],
  ["/products", "Active product catalog"],
  ["/products/{id}", "Get product by integer ID"],
  ["/inventory", "Current stock"],
  ["/inventory/low-stock", "Stock below threshold"],
  ["/sales", "Historical sales"],
  ["/dashboard", "Dashboard totals and daily series"],
  ["/tools", "List granted tools"],
  ["/tools/{name}", "Invoke a granted tool"],
  ["/requests/{id}", "Check own proposal status"],
] as const;
export const manifest = {
  name: "Stockroom",
  version: "1.0.0",
  base,
  openapi: "/openapi.json",
  mcp: { endpoint: "/mcp", transports: ["stdio", "streamable-http"] },
  authentication: "X-API-Key",
  tools: base + "/tools",
  policy:
    "Mutation requests require human admin approval. Keys cannot approve.",
  endpoints: routes.map(([path, summary]) => ({
    method: path === "/tools/{name}" ? "POST" : "GET",
    path: base + path,
    summary,
  })),
};
const queryFields: Record<string, object> = {
  page: { type: "integer", minimum: 1, maximum: 1000000, default: 1 },
  limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
  q: { type: "string", maxLength: 120 },
  sku: { type: "string" },
  category: { type: "string" },
  from: { type: "string", format: "date" },
  to: { type: "string", format: "date" },
  threshold: { type: "integer", minimum: 0, default: 10 },
  days: { type: "integer", minimum: 1, maximum: 365, default: 30 },
};
export function fields(path: string) {
  if (path === "/dashboard") return ["days"];
  if (path === "/sales") return ["page", "limit", "q", "sku", "from", "to"];
  if (["/products", "/inventory", "/inventory/low-stock"].includes(path))
    return [
      "page",
      "limit",
      "q",
      "sku",
      "category",
      ...(path.endsWith("low-stock") ? ["threshold"] : []),
    ];
  return [];
}
const response = (description: string, type: string) => ({
  description,
  content: {
    "application/json": { schema: { $ref: "#/components/schemas/" + type } },
  },
});
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Stockroom Agent API",
    version: "1.0.0",
    description:
      "Send an agent key in X-API-Key. Dates inclusive. Manager and admin JWTs cannot substitute for agent keys. Mutation proposals expire in five minutes.",
  },
  security: [{ AgentKey: [] }],
  components: {
    securitySchemes: {
      AgentKey: { type: "apiKey", in: "header", name: "X-API-Key" },
    },
    schemas: {
      Success: {
        type: "object",
        required: ["data"],
        properties: {
          data: {},
          pagination: {
            type: "object",
            properties: Object.fromEntries(
              ["page", "limit", "total", "pages"].map((k) => [
                k,
                { type: "integer" },
              ]),
            ),
          },
        },
      },
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
            },
          },
        },
      },
    },
  },
  paths: Object.fromEntries(
    routes.map(([path, summary]) => {
      const post = path === "/tools/{name}";
      const parameters: object[] = fields(path).map((name) => ({
        name,
        in: "query",
        schema: queryFields[name],
      }));
      if (path.includes("{"))
        parameters.push({
          name: post ? "name" : "id",
          in: "path",
          required: true,
          schema: post
            ? { type: "string", enum: tools.map((t) => t.name) }
            : path.startsWith("/products")
              ? { type: "integer", minimum: 1 }
              : { type: "string", format: "uuid" },
        });
      return [
        base + path,
        {
          [post ? "post" : "get"]: {
            summary,
            parameters,
            ...(post
              ? {
                  requestBody: {
                    required: true,
                    content: {
                      "application/json": {
                        schema: { type: "object" },
                        examples: {
                          inventory: { value: { sku: "IX3088-500" } },
                        },
                      },
                    },
                    "x-tool-schemas": Object.fromEntries(
                      tools.map((t) => [t.name, t.inputSchema]),
                    ),
                  },
                }
              : {}),
            responses: {
              200: response("Result", "Success"),
              ...(post ? { 202: response("Pending approval", "Success") } : {}),
              default: response("Request failed", "Error"),
            },
          },
        },
      ];
    }),
  ),
};
