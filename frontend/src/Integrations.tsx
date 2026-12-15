import { useState, useEffect, type FormEvent } from "react";
import { Photo } from "./Commerce";
import {
  Bot,
  Activity,
  Braces,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Check,
  RefreshCw,
  KeyRound,
  Plus,
  Play,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
type Tool = {
  name: string;
  description: string;
  requiresApproval: boolean;
  inputSchema: object;
};
type Agent = {
  id: number;
  name: string;
  permissions: string[] | null;
  revoked_at: string | null;
};
type Management = {
  agents: Agent[];
  tools: Tool[];
  logs: {
    id: number;
    name: string;
    action: string;
    status: string;
    created_at: string;
  }[];
  pending: {
    id: string;
    agent: string;
    tool: string;
    details: Record<string, unknown>;
    expires: number;
  }[];
};
type API = (path: string, method?: string, body?: unknown) => Promise<unknown>;
type Portal = {
  tools: Tool[];
  manifest: { endpoints: { method: string; path: string; summary: string }[] };
};
const pretty = (data: unknown) => JSON.stringify(data, null, 2);
function CopyButton({ value }: { value: string }) {
  const [done, set] = useState(false);
  return (
    <button
      type="button"
      aria-label="Copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set(true);
          setTimeout(() => set(false), 1600);
        } catch {
          alert("Clipboard unavailable. Select and copy manually.");
        }
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}
function Code({ value }: { value: string }) {
  return (
    <div className="codebox bg-[#112c29] text-white rounded-xl p-4 my-3 flex flex-col gap-2 items-start min-w-0">
      <pre className="max-w-full overflow-auto text-xs leading-relaxed max-h-72 whitespace-pre-wrap break-all">
        {value}
      </pre>
      <div className="self-end text-slate-800">
        <CopyButton value={value} />
      </div>
    </div>
  );
}
function Catalog({ tools }: { tools: Tool[] }) {
  return (
    <div className="divide-y divide-slate-100">
      {tools.map((t) => (
        <details key={t.name} className="py-3">
          <summary className="cursor-pointer font-mono text-sm break-all">
            {t.name}{" "}
            <small className="font-sans text-emerald-800">
              {t.requiresApproval ? "Review required" : "Read"}
            </small>
          </summary>
          <p className="mt-2">{t.description}</p>
          <Code value={pretty(t.inputSchema)} />
        </details>
      ))}
    </div>
  );
}
export function Agents({
  api,
  refresh,
}: {
  api: API;
  refresh: () => Promise<void>;
}) {
  const [editing, edit] = useState<Agent>();
  const [info, set] = useState<Management>(),
    [secret, reveal] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [creating, show] = useState(false);
  async function run(fn?: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn?.();
      set((await api("agents")) as Management);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  useEffect(() => {
    if (!secret) return;
    const timer = setTimeout(() => reveal(""), 60000);
    return () => clearTimeout(timer);
  }, [secret]);
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (!form.getAll("permission").length) {
      fail("Select at least one tool for this agent.");
      return;
    }
    void run(async () => {
      if (editing) {
        await api("agents/" + editing.id, "PATCH", {
          permissions: form.getAll("permission"),
        });
        edit(undefined);
        show(false);
        return;
      }
      const result = (await api("agents", "POST", {
        name: form.get("name"),
        permissions: form.getAll("permission"),
      })) as { key: string };
      reveal(result.key);
      show(false);
    });
  }
  return (
    <div className="agents space-y-5">
      <div className="flex gap-2 flex-wrap justify-between">
        <p className="max-w-lg text-slate-600">
          Issue a separate key for each integration. Only administrators can
          approve proposed changes.
        </p>
        <div className="flex gap-2">
          <button
            aria-label="Refresh agents"
            disabled={busy}
            onClick={() => run()}
          >
            <RefreshCw />
          </button>
          <button
            className="primary"
            disabled={busy || !!secret}
            onClick={() => {
              edit(undefined);
              show(!creating);
            }}
          >
            <Plus />
            {creating ? "Close" : "New agent"}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {busy && !info && (
        <div className="load-bars" role="status">
          Loading agent permissions…
        </div>
      )}
      {secret && (
        <section className="panel">
          <h2 className="flex gap-2 items-center">
            <KeyRound />
            Save your key now
          </h2>
          <p>
            This is the only time the full key is available. Store it in your
            secret manager. This panel closes in 60 seconds.
          </p>
          <Code value={secret} />
          <button onClick={() => reveal("")}>I saved the key</button>
        </section>
      )}
      {creating && info && (
        <form
          key={editing?.id ?? 0}
          onSubmit={create}
          className="panel space-y-4"
        >
          <h2>{editing ? "Edit permissions" : "New agent"}</h2>
          <label className="block">
            Agent name
            <input
              defaultValue={editing?.name}
              readOnly={!!editing}
              required
              name="name"
              minLength={2}
              maxLength={60}
              placeholder="Warehouse reporting"
            />
          </label>
          <fieldset>
            <legend className="font-medium mb-3">
              Grant only the tools this agent needs
            </legend>
            <div className="grid sm:grid-cols-2 gap-3">
              {info.tools.map((t) => (
                <label
                  key={t.name}
                  className="flex gap-2 items-center break-all"
                >
                  <input
                    className="!w-4 !mt-0 shrink-0 accent-emerald-800"
                    defaultChecked={
                      editing
                        ? (editing.permissions?.includes(t.name) ??
                          !t.requiresApproval)
                        : false
                    }
                    name="permission"
                    type="checkbox"
                    value={t.name}
                  />
                  {t.name}
                  {t.requiresApproval && <small>Approval</small>}
                </label>
              ))}
            </div>
          </fieldset>
          <button disabled={busy} className="primary">
            {editing ? "Save permissions" : "Create key"}
          </button>
        </form>
      )}
      {info && (
        <>
          <section className="panel approvals">
            <h2 className="flex gap-2 items-center">
              <ShieldCheck size={19} />
              Pending approvals ({info.pending.length})
            </h2>
            {!info.pending.length && (
              <p className="no-requests">
                <CheckCircle2 size={16} />
                No changes awaiting review.
              </p>
            )}
            {info.pending.map((p) => (
              <article key={p.id} className="agent-request">
                <strong>
                  {p.agent} · {p.tool.replaceAll("_", " ")}
                </strong>
                <p>Expires {new Date(p.expires).toLocaleTimeString()}</p>
                {p.tool === "adjust_stock" ? (
                  <div className="review-stock">
                    <Photo sku={String(p.details.sku)} />
                    <div>
                      <strong>{String(p.details.name)}</strong>
                      <small>{String(p.details.sku)}</small>
                    </div>
                    <dl>
                      <div>
                        <dt>Current at request</dt>
                        <dd>{String(p.details.before)} units</dd>
                      </div>
                      <div>
                        <dt>Proposed</dt>
                        <dd>{String(p.details.after)} units</dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <Code value={pretty(p.details)} />
                )}
                <div className="flex gap-2">
                  {[true, false].map((approve) => (
                    <button
                      key={String(approve)}
                      disabled={busy}
                      className={approve ? "primary" : ""}
                      onClick={() =>
                        run(async () => {
                          await api("agents/requests/" + p.id, "POST", {
                            approve,
                          });
                          await refresh();
                        })
                      }
                    >
                      {approve ? "Approve changes" : "Reject"}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </section>
          <section className="panel">
            <h2>Agent keys</h2>
            <p className="hint">
              {info.agents.filter((a) => !a.revoked_at).length} active ·{" "}
              {info.agents.filter((a) => a.revoked_at).length} revoked
            </p>
            {info.agents.map((a) => (
              <div key={a.id} className="agent-row">
                <div className="min-w-0 flex-1 break-words">
                  <strong>
                    <Bot size={17} />
                    {a.name}
                  </strong>
                  <p className="text-slate-500 text-xs mt-2">
                    {a.permissions ? (
                      <>
                        {a.permissions.map((name) => (
                          <span className="scope" key={name}>
                            {name}
                          </span>
                        ))}
                      </>
                    ) : (
                      "Legacy viewer · all read tools"
                    )}
                  </p>
                </div>
                {a.revoked_at ? (
                  <span className="text-red-800">Revoked</span>
                ) : (
                  <>
                    <button
                      disabled={busy || !!secret}
                      onClick={() => {
                        edit(a);
                        show(true);
                        window.scrollTo(0, 0);
                      }}
                    >
                      Permissions
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Revoke access for " + a.name + " immediately?",
                          )
                        )
                          void run(async () => {
                            await api("agents/" + a.id, "DELETE");
                          });
                      }}
                    >
                      <Trash2 />
                      Revoke
                    </button>
                  </>
                )}
              </div>
            ))}
          </section>
          <section className="panel">
            <h2 className="flex items-center gap-2">
              <Activity size={17} />
              Agent activity
            </h2>
            {!info.logs.length && (
              <p className="hint">
                Requests and permission decisions will appear here.
              </p>
            )}
            <div className="max-h-96 overflow-auto">
              {info.logs.map((l) => (
                <div
                  key={l.id}
                  className="py-3 border-b border-slate-100 flex flex-wrap justify-between gap-2"
                >
                  <span className="break-all">
                    {l.name} · {l.action} · {l.status}
                  </span>
                  <small>{new Date(l.created_at).toLocaleString()}</small>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
export function Developer({ api }: { api: API }) {
  const [info, set] = useState<Portal>(),
    [path, choose] = useState("/api/agent/v1/inventory"),
    [output, write] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    void api("developer")
      .then((x) => set(x as Portal))
      .catch(() => write("Unable to load catalog"));
  }, []);
  const base = location.origin;
  async function test(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const token = String(new FormData(form).get("key"));
    form.querySelector("input")!.value = "";
    wait(true);
    try {
      const r = await fetch(path, {
        headers: { "X-API-Key": token },
        redirect: "error",
        cache: "no-store",
      });
      write(r.status + " " + pretty(await r.json()));
    } catch {
      write("Request unavailable");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="portal">
      <section className="panel endpoint-list">
        <h2 className="flex items-center gap-2">
          <Terminal size={20} />
          Agent API · v1
        </h2>
        <p className="my-3">
          Authenticate with an agent key in the X-API-Key header. Human sessions
          do not grant API access.
        </p>
        <div className="flex flex-wrap gap-4 text-emerald-800 underline">
          <a href="/openapi.json" target="_blank" rel="noreferrer">
            OpenAPI 3.1 <ArrowUpRight size={13} />
          </a>
          <a
            href="/.well-known/stockroom-agent.json"
            target="_blank"
            rel="noreferrer"
          >
            Capability manifest <ArrowUpRight size={13} />
          </a>
        </div>
        <div className="mt-4 divide-y divide-slate-100">
          {!info && !output && (
            <div className="load-bars" role="status">
              Loading API catalog…
            </div>
          )}
          {info?.manifest.endpoints.map((e) => (
            <div key={e.path} className="endpoint">
              <code className="break-all">
                <b className={e.method === "GET" ? "get" : "post"}>
                  {e.method}
                </b>{" "}
                {e.path}
              </code>
              <span className="text-slate-500">{e.summary}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel">
        <h2 className="flex items-center gap-2">
          <Braces size={17} />
          Read-only API explorer
        </h2>
        <p className="mt-2">
          Use a scoped test key. It is cleared on submission. Results come from
          this workspace.
        </p>
        <form className="flex gap-2 flex-wrap mt-4" onSubmit={test}>
          <select
            aria-label="GET endpoint"
            className="max-w-full"
            value={path}
            onChange={(e) => {
              choose(e.target.value);
              write("");
            }}
          >
            {info?.manifest.endpoints
              .filter((e) => e.method === "GET" && !e.path.includes("{"))
              .map((e) => (
                <option key={e.path}>{e.path}</option>
              ))}
          </select>
          <input
            required
            className="key-input !mt-0 !w-auto min-w-0 flex-1"
            type="password"
            autoComplete="off"
            name="key"
            aria-label="Agent key"
            placeholder="Agent key"
          />
          <button className="primary" disabled={busy}>
            <Play />
            {busy ? "Running…" : "Run GET"}
          </button>
        </form>
        <Code
          value={
            'curl.exe -H "X-API-Key: $env:STOCKROOM_AGENT_KEY" "' +
            base +
            path +
            '"'
          }
        />
        <h3 className="font-semibold">
          {output ? "Response" : "Example error response"}
        </h3>
        <Code
          value={
            output ||
            pretty({
              error: {
                code: "UNAUTHENTICATED",
                message: "Valid agent key required",
              },
            })
          }
        />
      </section>
      <section className="panel">
        <h2>MCP connections</h2>
        <p className="my-2">
          Streamable HTTP uses the same agent key in X-API-Key. Configure the
          header in your client’s secret store.
        </p>
        <Code value={base + "/mcp"} />
        <p>
          For local stdio, build the project, start the backend and set
          STOCKROOM_AGENT_KEY and STOCKROOM_MCP_URL in the client environment.
          Replace the example path with the absolute server path.
        </p>
        <Code
          value={pretty({
            mcpServers: {
              stockroom: {
                command: "node",
                args: ["C:/path/to/stockroom/mcp-server/dist/index.js"],
              },
            },
          })}
        />
      </section>
      <section className="panel">
        <h2>Tool catalog · {info?.tools.length}</h2>
        <p className="text-slate-500 my-2">
          Clients discover only granted tools. Changes require human approval in
          Agents.
        </p>
        <Catalog tools={info?.tools ?? []} />
      </section>
    </div>
  );
}
