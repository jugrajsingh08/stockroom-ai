import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => {
  const { PORT = "43123" } = loadEnv(
    mode,
    resolve(import.meta.dirname, ".."),
    "PORT",
  );
  return {
    plugins: [react(), tailwindcss()],
    css: { postcss: { plugins: [] } },
    server: {
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem,key}",
          "**/.git/**",
          "**/.local-db/**",
          "**/.brand-db/**",
          "**/.private/**",
          "**/backend/**",
          "**/mcp-server/**",
        ],
      },
      proxy: Object.fromEntries(
        [
          "/api",
          "/mcp",
          "/openapi.json",
          "/.well-known/stockroom-agent.json",
        ].map((path) => [path, "http://127.0.0.1:" + PORT]),
      ),
    },
  };
});
