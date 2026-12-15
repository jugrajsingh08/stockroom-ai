import { useState, useRef, useEffect } from "react";
import {
  CheckCircle2,
  Clock3,
  Sparkles,
  Paperclip,
  ArrowUp,
  Download,
  ShieldCheck,
  ChartSpline,
  PackageSearch,
  FileSpreadsheet,
  Plus,
  X,
  LoaderCircle,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
type Row = Record<string, unknown>;
type Card = {
  name: string;
  data: Row;
  preview?: Row[];
  approval?: string;
  decision?: string;
  download?: { name: string; base64: string };
};
type Message = { text: string; mine?: boolean; results?: Card[] };
type Answer = Message & { conversation?: string };
type Props = {
  send: (path: string, body: unknown) => Promise<Answer & { id?: string }>;
  refresh: () => Promise<void>;
};
const prompts = [
  {
    icon: PackageSearch,
    title: "Plan a restock",
    text: "Which products need restocking for 14 days of coverage based on the past 30 days?",
  },
  {
    icon: ChartSpline,
    title: "Review sales",
    text: "Generate a dashboard showing the last 30 days.",
  },
  {
    icon: FileSpreadsheet,
    title: "Export low stock",
    text: "Export all low-stock products as Excel.",
  },
];
const label = (s: string) => s.replaceAll("_", " ");
const display = (key: string, value: unknown) =>
  typeof value === "number"
    ? value.toLocaleString(
        "en-US",
        ["revenue", "price", "unit_price", "value"].includes(key)
          ? { style: "currency", currency: "USD" }
          : {},
      )
    : String(value);
function Table({ rows }: { rows: Row[] }) {
  if (!rows.length) return <p>No matching records</p>;
  const keys = Object.keys(rows[0]).filter(
    (k) => k !== "source_url" && k !== "id",
  );
  return (
    <div className="overflow-auto max-h-64 my-3">
      <table className="ai-table">
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{label(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {keys.map((k) => (
                <td key={k}>{display(k, r[k])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Result({
  card,
  busy,
  decide,
}: {
  card: Card;
  busy: boolean;
  decide: (id: string, approve: boolean) => void;
}) {
  const { rows, series, truncated, ...info } = card.data;
  return (
    <div className={"tool-result " + (card.approval ? "pending" : "")}>
      <div className="flex items-center gap-2 capitalize font-semibold mb-3">
        {card.approval ? (
          <Clock3 size={17} />
        ) : (
          <ShieldCheck className="text-emerald-700" size={18} />
        )}
        {label(card.name)}{" "}
        <span className="execution-state">
          {card.approval ? "Review required" : (card.decision ?? "Complete")}
        </span>
      </div>
      <dl className="flex gap-3 flex-wrap">
        {Object.entries(info).map(([k, v]) => (
          <div key={k} className="max-w-full">
            <dt className="text-xs text-slate-500 capitalize">{label(k)}</dt>
            <dd className="font-medium break-words">
              {typeof v === "object" ? (
                <pre className="whitespace-pre-wrap text-xs">
                  {JSON.stringify(v, null, 2)}
                </pre>
              ) : (
                display(k, v)
              )}
            </dd>
          </div>
        ))}
      </dl>
      {typeof rows === "number" && (
        <p className="mt-2">{rows} validated rows</p>
      )}
      {Array.isArray(series) && (
        <div className="h-48 mt-4">
          <ResponsiveContainer>
            <AreaChart data={series}>
              <XAxis
                dataKey="day"
                tickFormatter={(v) => v.slice(5)}
                minTickGap={32}
              />
              <YAxis tickFormatter={(v) => "$" + v} />
              <Tooltip formatter={(v) => display("revenue", Number(v))} />
              <Area
                isAnimationActive={false}
                dataKey="revenue"
                stroke="#047857"
                fill="#d1fae5"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      {Array.isArray(rows) && <Table rows={rows} />}
      {truncated === true && <small>Showing the first 30 results</small>}
      {card.preview && <Table rows={card.preview} />}
      {card.download && (
        <button
          className="primary mt-4"
          onClick={() => {
            const file = card.download!;
            const bytes = Uint8Array.from(atob(file.base64), (c) =>
              c.charCodeAt(0),
            );
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([bytes]));
            a.download = file.name;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          }}
        >
          <Download />
          {card.download.name}
        </button>
      )}
      {card.approval && (
        <div className="flex gap-2 flex-wrap mt-4">
          <button
            className="primary"
            disabled={busy}
            onClick={() => decide(card.approval!, true)}
          >
            Confirm changes
          </button>
          <button disabled={busy} onClick={() => decide(card.approval!, false)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
export function CommandCenter({ send, refresh }: Props) {
  const [messages, set] = useState<Message[]>([]),
    [text, type] = useState(""),
    [busy, wait] = useState(false),
    [file, attach] = useState<File>(),
    [error, fail] = useState(""),
    [conversation, remember] = useState<string>();
  const bottom = useRef<HTMLDivElement>(null),
    picker = useRef<HTMLInputElement>(null);
  const pending = messages.some((m) => m.results?.some((r) => r.approval));
  useEffect(() => {
    if (messages.length) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);
  async function submit() {
    if (!text.trim() || busy || pending) return;
    wait(true);
    fail("");
    try {
      const attachment = file ? (await send("upload", file)).id : undefined;
      const answer = await send("chat", {
        conversation,
        message: text.trim(),
        attachment,
      });
      set((old) =>
        [
          ...old,
          { mine: true, text: text + (file ? " · " + file.name : "") },
          answer,
        ].slice(-24),
      );
      remember(answer.conversation);
      type("");
      attach(undefined);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function decide(id: string, approve: boolean) {
    wait(true);
    fail("");
    try {
      const answer = await send("decision", { id, approve });
      set((old) => [
        ...old.map((m) => ({
          ...m,
          results: m.results?.map((r) =>
            r.approval === id
              ? {
                  ...r,
                  decision: approve ? "Approved" : "Cancelled",
                  approval: undefined,
                }
              : r,
          ),
        })),
        answer,
      ]);
      if (approve) await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel command flex flex-col gap-5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <Sparkles size={18} className="text-emerald-700" />
          Stockroom AI
        </div>
        <button
          disabled={busy}
          title="Start a new conversation"
          onClick={() => {
            set([]);
            remember(undefined);
            fail("");
            type("");
            attach(undefined);
          }}
        >
          <Plus />
          New chat
        </button>
      </div>
      {!messages.length && (
        <div className="command-welcome py-5 md:py-12 max-w-3xl mx-auto">
          <div className="ai-mark">
            <Sparkles size={32} />
          </div>
          <h2 className="text-center text-2xl md:text-3xl my-4">
            What would you like to check?
          </h2>
          <p className="text-center text-slate-500">
            Explore live records, prepare reports or review changes before
            saving.
          </p>
          <div className="prompts grid sm:grid-cols-3 gap-3 mt-8">
            {prompts.map(({ icon: Icon, title, text }) => (
              <button
                key={title}
                className="!flex-col !items-start text-left !p-4 !gap-3"
                onClick={() => type(text)}
              >
                <Icon className="text-emerald-700" />
                {title}
                <small className="font-normal">{text}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-4 min-w-0" aria-live="polite">
        {messages.map((m, i) => (
          <div
            key={i}
            className={
              m.mine
                ? "question ml-auto w-fit max-w-[90%] bg-[#17463b] text-white rounded-2xl px-4 py-3"
                : "answer rounded-2xl bg-[#f3f7f4] p-4 min-w-0"
            }
          >
            <p className="whitespace-pre-wrap break-words">{m.text}</p>
            {!!m.results?.length && (
              <div className="execution">
                <h3>
                  <CheckCircle2 size={15} />
                  Tool activity · {m.results.length}{" "}
                  {m.results.length === 1 ? "step" : "steps"}
                </h3>
                <ol>
                  {m.results.map((card, j) => (
                    <li key={j}>
                      <Result card={card} busy={busy} decide={decide} />
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex gap-2 items-center">
            <LoaderCircle size={16} className="animate-spin" />
            {pending
              ? "Recording decision…"
              : file
                ? "Checking spreadsheet…"
                : "Consulting Stockroom…"}
          </div>
        )}
        {error && (
          <p role="alert" className="text-red-800 bg-red-50 p-3 rounded-xl">
            {error}
          </p>
        )}
        <div ref={bottom} />
      </div>
      <form
        className="composer border rounded-2xl border-emerald-900/25 p-3 focus-within:ring-2 ring-emerald-700/20"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {file && (
          <button
            type="button"
            className="max-w-full"
            onClick={() => attach(undefined)}
          >
            <span className="truncate">{file.name}</span>
            <X />
          </button>
        )}
        <textarea
          aria-label="Message Stockroom AI"
          className="resize-none p-2 w-full outline-none"
          rows={3}
          maxLength={3000}
          disabled={busy || pending}
          value={text}
          placeholder={
            pending
              ? "Confirm or cancel the proposed changes above"
              : "Ask about inventory, sales or an attached spreadsheet…"
          }
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <div className="flex justify-between gap-2 items-center">
          <input
            hidden
            ref={picker}
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f && (!/\.(csv|xlsx)$/i.test(f.name) || f.size > 2097152)) {
                fail("Choose a CSV or XLSX up to 2 MB.");
                return;
              }
              fail("");
              attach(f);
            }}
          />
          <button
            type="button"
            disabled={busy || pending}
            onClick={() => picker.current?.click()}
          >
            <Paperclip />
            Attach file
          </button>
          <button
            className="primary"
            disabled={!text.trim() || busy || pending}
          >
            <ArrowUp />
            Send
          </button>
        </div>
      </form>
      <small>
        Gemini receives prompts and relevant business data. Keep secrets out of
        chat. Attach CSV or XLSX up to 2 MB. Sessions expire after 30 minutes.
      </small>
    </section>
  );
}
