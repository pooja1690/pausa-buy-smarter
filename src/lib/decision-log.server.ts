import { createServerFn } from "@tanstack/react-start";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  DECISION_LIST_LIMIT,
  RETENTION_MS,
  isExpired,
  isUuid,
  matchesFilter,
  safeSearch,
  sanitizeDecision,
  sanitizeFeedback,
  type DecisionFilter,
  type DecisionSource,
  type DecisionVerdict,
  type StoredDecision,
} from "./decision-log";

const memory = new Map<string, StoredDecision>();

type SupabaseAuth = { url: string; key: string };

function supabaseAuth(): SupabaseAuth | null {
  const url = (process.env.SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.SUPABASE_SECRET_KEY ??
    ""
  ).trim();
  if (!url || !key) return null;
  return { url, key };
}

function useMemory(): boolean {
  return process.env.NODE_ENV !== "production" && !supabaseAuth();
}

function purgeMemory(now = Date.now()) {
  for (const [id, row] of memory) {
    if (isExpired(row.createdAt, now)) memory.delete(id);
  }
}

function headers(auth: SupabaseAuth, prefer: string): HeadersInit {
  return {
    apikey: auth.key,
    authorization: `Bearer ${auth.key}`,
    "content-type": "application/json",
    prefer,
  };
}

async function purgeSupabase(auth: SupabaseAuth): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_MS).toISOString();
  const res = await fetch(
    `${auth.url}/rest/v1/decision_logs?created_at=lt.${encodeURIComponent(cutoff)}`,
    { method: "DELETE", headers: headers(auth, "return=minimal") },
  );
  if (!res.ok) {
    console.error(JSON.stringify({ source: "pausa.decisions", reason: "purge_failed" }));
  }
}

function rowToDb(row: StoredDecision, includeCreated: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    id: row.id,
    anon_id: row.anonId,
    source: row.source,
    from_example_chip: row.fromExampleChip,
    query_text: row.queryText,
    price: row.price,
    router_category: row.routerCategory,
    interpretation: row.interpretation,
    interpretation_edited: row.interpretationEdited,
    questions_answers: row.qa,
    verdict: row.verdict,
    score: row.score,
    reason: row.reason,
  };
  if (includeCreated) body.created_at = row.createdAt;
  return body;
}

function rowFromDb(raw: Record<string, unknown>): StoredDecision | null {
  const id = String(raw.id ?? "");
  const anonId = String(raw.anon_id ?? "");
  const verdict = raw.verdict;
  if (!isUuid(id) || !isUuid(anonId)) return null;
  if (verdict !== "BUY" && verdict !== "WAIT" && verdict !== "SKIP") return null;
  const qaRaw = Array.isArray(raw.questions_answers) ? raw.questions_answers : [];
  const qa = qaRaw.flatMap((pair) => {
    if (!pair || typeof pair !== "object") return [];
    const question = String((pair as { question?: unknown }).question ?? "");
    const answer = String((pair as { answer?: unknown }).answer ?? "");
    if (!question || !answer) return [];
    return [{ question, answer }];
  });
  return {
    id,
    createdAt: String(raw.created_at ?? ""),
    anonId,
    source: raw.source === "extension" ? "extension" : "web",
    fromExampleChip: raw.from_example_chip === true,
    queryText: String(raw.query_text ?? ""),
    price: typeof raw.price === "number" ? raw.price : raw.price == null ? null : Number(raw.price),
    routerCategory: raw.router_category == null ? null : String(raw.router_category),
    interpretation: raw.interpretation == null ? null : String(raw.interpretation),
    interpretationEdited: raw.interpretation_edited === true,
    qa,
    verdict,
    score: raw.score == null ? null : Number(raw.score),
    reason: raw.reason == null ? null : String(raw.reason),
    feedbackRight: typeof raw.feedback_right === "boolean" ? raw.feedback_right : null,
    feedbackText: raw.feedback_text == null ? null : String(raw.feedback_text),
  };
}

async function saveSupabase(auth: SupabaseAuth, row: StoredDecision): Promise<void> {
  await purgeSupabase(auth);
  const patch = await fetch(
    `${auth.url}/rest/v1/decision_logs?id=eq.${row.id}&anon_id=eq.${row.anonId}`,
    {
      method: "PATCH",
      headers: headers(auth, "return=representation"),
      body: JSON.stringify(rowToDb(row, false)),
    },
  );
  if (patch.ok) {
    const updated = (await patch.json()) as unknown;
    if (Array.isArray(updated) && updated.length > 0) return;
  }
  const inserted = await fetch(`${auth.url}/rest/v1/decision_logs`, {
    method: "POST",
    headers: headers(auth, "return=minimal"),
    body: JSON.stringify(rowToDb(row, true)),
  });
  if (!inserted.ok) {
    console.error(JSON.stringify({ source: "pausa.decisions", reason: "save_failed" }));
  }
}

async function feedbackSupabase(
  auth: SupabaseAuth,
  id: string,
  anonId: string,
  feedbackRight: boolean,
  feedbackText: string | null,
): Promise<void> {
  await purgeSupabase(auth);
  const res = await fetch(`${auth.url}/rest/v1/decision_logs?id=eq.${id}&anon_id=eq.${anonId}`, {
    method: "PATCH",
    headers: headers(auth, "return=minimal"),
    body: JSON.stringify({ feedback_right: feedbackRight, feedback_text: feedbackText }),
  });
  if (!res.ok) {
    console.error(JSON.stringify({ source: "pausa.decisions", reason: "feedback_failed" }));
  }
}

function listMemory(filter: DecisionFilter): StoredDecision[] {
  purgeMemory();
  return [...memory.values()]
    .filter((row) => matchesFilter(row, filter))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, DECISION_LIST_LIMIT);
}

async function listSupabase(auth: SupabaseAuth, filter: DecisionFilter): Promise<StoredDecision[]> {
  await purgeSupabase(auth);
  const params = new URLSearchParams();
  params.set("select", "*");
  params.set("order", "created_at.desc");
  params.set("limit", String(DECISION_LIST_LIMIT));
  if (filter.verdict) params.set("verdict", `eq.${filter.verdict}`);
  if (filter.thumbsDown) params.set("feedback_right", "eq.false");
  if (filter.category) params.set("router_category", `eq.${filter.category}`);
  const search = (filter.search ?? "").replace(/[%*,()]/g, "");
  if (search) {
    const star = `*${search}*`;
    params.set(
      "or",
      `(query_text.ilike.${star},interpretation.ilike.${star},feedback_text.ilike.${star},reason.ilike.${star})`,
    );
  }
  const res = await fetch(`${auth.url}/rest/v1/decision_logs?${params.toString()}`, {
    headers: headers(auth, "return=representation"),
  });
  if (!res.ok) {
    console.error(JSON.stringify({ source: "pausa.decisions", reason: "list_failed" }));
    return [];
  }
  const raw = (await res.json()) as unknown;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const parsed = rowFromDb(row as Record<string, unknown>);
    return parsed && !isExpired(parsed.createdAt) ? [parsed] : [];
  });
}

function passwordState(given: string): "ok" | "unset" | "wrong" {
  const expected = process.env.ADMIN_PASSWORD ?? "";
  if (!expected.trim()) return "unset";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return "wrong";
  return timingSafeEqual(a, b) ? "ok" : "wrong";
}

const decisionInput = z.object({
  id: z.string().trim().max(80),
  anonId: z.string().trim().max(80),
  source: z.enum(["web", "extension"]),
  fromExampleChip: z.boolean(),
  queryText: z.string().max(800),
  price: z.number().finite().nullable(),
  routerCategory: z.string().max(80).nullable(),
  interpretation: z.string().max(600).nullable(),
  interpretationEdited: z.boolean(),
  qa: z.array(z.object({ question: z.string().max(400), answer: z.string().max(40) })).max(20),
  verdict: z.enum(["BUY", "WAIT", "SKIP"]),
  score: z.number().finite().nullable(),
  reason: z.string().max(1200).nullable(),
});

const feedbackInput = z.object({
  id: z.string().trim().max(80),
  anonId: z.string().trim().max(80),
  right: z.boolean(),
  text: z.string().max(600).nullable(),
});

const listInput = z.object({
  password: z.string().max(200),
  verdict: z.enum(["BUY", "WAIT", "SKIP"]).nullable().optional(),
  thumbsDown: z.boolean().optional(),
  category: z.string().max(40).nullable().optional(),
  search: z.string().max(80).nullable().optional(),
});

export const saveDecision = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => decisionInput.parse(data))
  .handler(async ({ data }) => {
    try {
      const row = sanitizeDecision({
        ...data,
        source: data.source as DecisionSource,
        verdict: data.verdict as DecisionVerdict,
      });
      if (!row) return { ok: false as const };
      const auth = supabaseAuth();
      if (auth) {
        await saveSupabase(auth, row);
        return { ok: true as const };
      }
      if (useMemory()) {
        purgeMemory();
        const existing = memory.get(row.id);
        if (existing && existing.anonId === row.anonId) {
          memory.set(row.id, {
            ...row,
            createdAt: existing.createdAt,
            feedbackRight: existing.feedbackRight,
            feedbackText: existing.feedbackText,
          });
        } else if (!existing) {
          memory.set(row.id, row);
        }
      }
      return { ok: true as const };
    } catch {
      console.error(JSON.stringify({ source: "pausa.decisions", reason: "save_failed" }));
      return { ok: false as const };
    }
  });

export const saveDecisionFeedback = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => feedbackInput.parse(data))
  .handler(async ({ data }) => {
    try {
      if (!isUuid(data.id) || !isUuid(data.anonId)) return { ok: false as const };
      const feedback = sanitizeFeedback(data.right, data.text);
      const auth = supabaseAuth();
      if (auth) {
        await feedbackSupabase(
          auth,
          data.id.toLowerCase(),
          data.anonId.toLowerCase(),
          feedback.feedbackRight,
          feedback.feedbackText,
        );
        return { ok: true as const };
      }
      if (useMemory()) {
        const existing = memory.get(data.id.toLowerCase());
        if (existing && existing.anonId === data.anonId.toLowerCase()) {
          memory.set(existing.id, { ...existing, ...feedback });
        }
      }
      return { ok: true as const };
    } catch {
      console.error(JSON.stringify({ source: "pausa.decisions", reason: "feedback_failed" }));
      return { ok: false as const };
    }
  });

export const listDecisions = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => listInput.parse(data))
  .handler(async ({ data }) => {
    const gate = passwordState(data.password);
    if (gate === "unset") return { ok: false as const, reason: "unset" as const, rows: [] };
    if (gate === "wrong") return { ok: false as const, reason: "wrong" as const, rows: [] };
    const category = (data.category ?? "").trim().toLowerCase();
    const filter: DecisionFilter = {
      verdict: data.verdict ?? null,
      thumbsDown: data.thumbsDown === true,
      category: /^[a-z0-9_]{1,40}$/.test(category) ? category : null,
      search: safeSearch(data.search ?? "") || null,
    };
    try {
      const auth = supabaseAuth();
      if (auth) {
        const rows = await listSupabase(auth, filter);
        return { ok: true as const, reason: "ready" as const, rows };
      }
      if (useMemory()) {
        return { ok: true as const, reason: "ready" as const, rows: listMemory(filter) };
      }
      return { ok: true as const, reason: "unconfigured" as const, rows: [] };
    } catch {
      console.error(JSON.stringify({ source: "pausa.decisions", reason: "list_failed" }));
      return { ok: false as const, reason: "failed" as const, rows: [] };
    }
  });
