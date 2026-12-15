import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { listDecisions } from "@/lib/decision-log.functions";
import type { StoredDecision } from "@/lib/decision-log";

export const Route = createFileRoute("/admin/decisions")({
  head: () => ({
    meta: [{ title: "Decisions — PAUSA" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminDecisions,
});

type Listed = StoredDecision;

function AdminDecisions() {
  const load = useServerFn(listDecisions);
  const [password, setPassword] = useState("");
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<Listed[]>([]);
  const [verdict, setVerdict] = useState("");
  const [thumbsDown, setThumbsDown] = useState(false);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  async function show(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await load({
        data: {
          password,
          verdict: verdict === "BUY" || verdict === "WAIT" || verdict === "SKIP" ? verdict : null,
          thumbsDown,
          category: category || null,
          search: search || null,
        },
      });
      if (result.reason === "unset") {
        setReady(false);
        setRows([]);
        setMessage("Add an ADMIN_PASSWORD secret in Lovable, then open this page again.");
        return;
      }
      if (result.reason === "wrong" || result.reason === "limited") {
        setReady(false);
        setRows([]);
        setMessage(
          result.reason === "limited"
            ? "Too many tries. Please wait a minute and try again."
            : "That password does not match.",
        );
        return;
      }
      setReady(true);
      setRows(result.rows);
      if (result.reason === "unconfigured") {
        setMessage(
          "The password works, but the decision log is not connected yet. Turn on Lovable Cloud and run the decision log SQL. New decisions will show up here after that.",
        );
      } else if (result.rows.length === 0) {
        setMessage("No decisions match.");
      }
    } catch {
      setMessage("Could not load decisions. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pausa-screen">
      <header className="flex items-center gap-3 pb-8">
        <Link
          to="/"
          className="h-9 w-9 rounded-full bg-white border border-border flex items-center justify-center text-muted-foreground"
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-semibold">Decisions</h1>
      </header>
      <form onSubmit={(event) => void show(event)} className="space-y-3 pb-8">
        {ready ? null : (
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Admin password"
            aria-label="Admin password"
            autoComplete="current-password"
            className="w-full rounded-[16px] bg-white border border-border px-4 py-3 text-base"
          />
        )}
        {ready ? (
          <>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search"
              aria-label="Search decisions"
              className="w-full rounded-[16px] bg-white border border-border px-4 py-3 text-base"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={verdict}
                onChange={(event) => setVerdict(event.target.value)}
                aria-label="Verdict"
                className="rounded-[16px] bg-white border border-border px-3 py-3 text-sm"
              >
                <option value="">Any verdict</option>
                <option value="BUY">Buy</option>
                <option value="WAIT">Wait</option>
                <option value="SKIP">Skip</option>
              </select>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label="Category"
                className="rounded-[16px] bg-white border border-border px-3 py-3 text-sm"
              >
                <option value="">Any category</option>
                <option value="quick">Quick</option>
                <option value="standard">Standard</option>
                <option value="routine_essential">Everyday essential</option>
                <option value="plan">Plan</option>
                <option value="compare">Compare</option>
              </select>
              <label className="flex min-h-12 items-center gap-2 rounded-[16px] bg-white border border-border px-3 text-sm">
                <input
                  type="checkbox"
                  checked={thumbsDown}
                  onChange={(event) => setThumbsDown(event.target.checked)}
                />
                Thumbs down
              </label>
            </div>
          </>
        ) : null}
        <button
          type="submit"
          disabled={busy || !password}
          className="w-full rounded-full bg-primary text-primary-foreground py-3 text-sm font-medium disabled:opacity-40"
        >
          {busy ? "Loading…" : ready ? "Update" : "Open"}
        </button>
      </form>
      {message ? <p className="pb-4 text-sm font-light leading-relaxed">{message}</p> : null}
      <ul className="space-y-4 pb-10">
        {rows.map((row) => (
          <li key={row.id} className="rounded-[16px] bg-white border border-border p-4 space-y-1">
            <p className="text-sm font-medium">
              {row.verdict}
              {row.price != null ? ` · $${row.price}` : ""} ·{" "}
              {row.routerCategory ?? "uncategorized"}
            </p>
            <p className="text-sm font-light">{row.queryText}</p>
            {row.interpretation ? (
              <p className="text-sm font-light text-muted-foreground">
                Got it: {row.interpretation}
              </p>
            ) : null}
            <p className="text-xs font-light text-muted-foreground">
              {row.source}
              {row.fromExampleChip ? " · example" : ""}
              {row.interpretationEdited ? " · edited" : ""}
              {row.feedbackRight === true ? " · thumbs up" : ""}
              {row.feedbackRight === false ? " · thumbs down" : ""}
              {" · "}
              {row.createdAt.slice(0, 16).replace("T", " ")}
            </p>
            {row.feedbackText ? <p className="text-sm font-light">{row.feedbackText}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
