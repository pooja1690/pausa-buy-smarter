export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const DECISION_LIST_LIMIT = 100;

export type DecisionSource = "web" | "extension";
export type DecisionVerdict = "BUY" | "WAIT" | "SKIP";

export type QuestionAnswer = { question: string; answer: string };

export type DecisionLogInput = {
  id: string;
  anonId: string;
  source: DecisionSource;
  fromExampleChip: boolean;
  queryText: string;
  price: number | null;
  routerCategory: string | null;
  interpretation: string | null;
  interpretationEdited: boolean;
  qa: QuestionAnswer[];
  verdict: DecisionVerdict;
  score: number | null;
  reason: string | null;
};

export type StoredDecision = {
  id: string;
  createdAt: string;
  anonId: string;
  source: DecisionSource;
  fromExampleChip: boolean;
  queryText: string;
  price: number | null;
  routerCategory: string | null;
  interpretation: string | null;
  interpretationEdited: boolean;
  qa: QuestionAnswer[];
  verdict: DecisionVerdict;
  score: number | null;
  reason: string | null;
  feedbackRight: boolean | null;
  feedbackText: string | null;
};

export type DecisionFilter = {
  verdict?: DecisionVerdict | null;
  thumbsDown?: boolean;
  category?: string | null;
  search?: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function cleanText(value: string, max: number): string {
  let stripped = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    stripped += code < 32 || code === 127 ? " " : char;
  }
  return stripped.replace(/\s+/g, " ").trim().slice(0, max);
}

export function safeSearch(value: string): string {
  return cleanText(value, 80).replace(/[^a-zA-Z0-9 $.-]/g, "");
}

function cleanPrice(value: number | null): number | null {
  if (value == null || !Number.isFinite(value) || value <= 0 || value > 10_000_000) return null;
  return Math.round(value * 100) / 100;
}

function cleanQa(qa: QuestionAnswer[]): QuestionAnswer[] {
  return qa.slice(0, 16).flatMap((pair) => {
    const question = cleanText(pair.question ?? "", 200);
    const answer = cleanText(pair.answer ?? "", 20);
    if (!question || !answer) return [];
    return [{ question, answer }];
  });
}

export function sanitizeDecision(input: DecisionLogInput, now = Date.now()): StoredDecision | null {
  if (!isUuid(input.id) || !isUuid(input.anonId)) return null;
  if (input.verdict !== "BUY" && input.verdict !== "WAIT" && input.verdict !== "SKIP") return null;
  const queryText = cleanText(input.queryText ?? "", 400);
  if (!queryText) return null;
  const score =
    input.score != null && Number.isFinite(input.score)
      ? Math.max(0, Math.min(100, Math.round(input.score)))
      : null;
  return {
    id: input.id.toLowerCase(),
    createdAt: new Date(now).toISOString(),
    anonId: input.anonId.toLowerCase(),
    source: input.source === "extension" ? "extension" : "web",
    fromExampleChip: input.fromExampleChip === true,
    queryText,
    price: cleanPrice(input.price),
    routerCategory: input.routerCategory ? cleanText(input.routerCategory, 40) : null,
    interpretation: input.interpretation ? cleanText(input.interpretation, 300) : null,
    interpretationEdited: input.interpretationEdited === true,
    qa: cleanQa(input.qa ?? []),
    verdict: input.verdict,
    score,
    reason: input.reason ? cleanText(input.reason, 600) : null,
    feedbackRight: null,
    feedbackText: null,
  };
}

export function sanitizeFeedback(
  right: boolean,
  text: string | null,
): {
  feedbackRight: boolean;
  feedbackText: string | null;
} {
  const feedbackText = right ? null : text ? cleanText(text, 300) || null : null;
  return { feedbackRight: right, feedbackText };
}

export function isExpired(createdAt: string, now = Date.now()): boolean {
  const time = Date.parse(createdAt);
  if (!Number.isFinite(time)) return true;
  return now - time > RETENTION_MS;
}

export function matchesFilter(row: StoredDecision, filter: DecisionFilter): boolean {
  if (filter.verdict && row.verdict !== filter.verdict) return false;
  if (filter.thumbsDown && row.feedbackRight !== false) return false;
  if (filter.category && row.routerCategory !== filter.category) return false;
  const search = safeSearch(filter.search ?? "").toLowerCase();
  if (!search) return true;
  const hay = [row.queryText, row.interpretation ?? "", row.feedbackText ?? "", row.reason ?? ""]
    .join(" ")
    .toLowerCase();
  return hay.includes(search);
}
