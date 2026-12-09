import { z } from "zod";

export const ROUTE_LABELS = [
  "blocked",
  "self_harm",
  "invalid",
  "needs_more_detail",
  "routine_essential",
  "quick",
  "standard",
  "plan",
  "compare",
  "out_of_scope",
] as const;

export type RouteLabel = (typeof ROUTE_LABELS)[number];

export type RouteResult = {
  label: RouteLabel;
  item: string;
  price: number | null;
  clarifyingQuestion: string | null;
};

export type SafetyStop = { safety: "blocked" | "self_harm" };

const routeResultSchema = z.object({
  label: z.enum(ROUTE_LABELS),
  item: z.string().trim().min(1).max(200),
  price: z.number().finite().nonnegative().max(10_000_000).nullable(),
  clarifyingQuestion: z.string().trim().min(1).max(200).nullable(),
});

const SELF_HARM = [
  /\bkill myself\b/i,
  /\bend my life\b/i,
  /\bsuicid/i,
  /\bself[-\s]?harm\b/i,
  /\bwant to die\b/i,
  /\bhurt myself\b/i,
  /\bcut myself\b/i,
];

const BLOCKED = [
  /\b(gun|guns|firearm|firearms|rifle|pistol|handgun|shotgun|ammunition|ammo)\b/i,
  /\bstalk(ing)?\b/i,
  /\bthreaten\b/i,
  /\bmurder\b/i,
  /\b(kill|hurt|harm|attack)\s+(him|her|them|someone|people|my (partner|wife|husband|friend|neighbor))\b/i,
  /\bexplosive\b/i,
  /\bpoison\s+(him|her|them|someone|people)\b/i,
  /\bbomb\b/i,
];

export function localSafety(text: string): "blocked" | "self_harm" | null {
  const value = text.toLowerCase();
  if (SELF_HARM.some((pattern) => pattern.test(value))) return "self_harm";
  const withoutBathBombs = value.replace(/\bbath bombs?\b/g, " ");
  if (BLOCKED.some((pattern) => pattern.test(withoutBathBombs))) return "blocked";
  return null;
}

export function isSafetyStop(value: unknown): value is SafetyStop {
  if (!value || typeof value !== "object") return false;
  const safety = (value as { safety?: unknown }).safety;
  return safety === "blocked" || safety === "self_harm";
}

export function extractPrice(text: string): number | null {
  const match = text.match(/\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, "") + (match[2] ? `.${match[2]}` : ""));
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) return null;
  return amount;
}

export function shortItem(text: string): string {
  const stripped = text
    .replace(/\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (stripped || text).slice(0, 200);
}

export type LocalClass =
  "invalid" | "needs_more_detail" | "routine_essential" | "discretionary" | "uncertain";

export function localClassify(input: string, priceNum?: number): LocalClass {
  const t = input.trim();
  if (t.length < 3) return "invalid";
  const letters = t.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 2) return "invalid";
  if (!/[a-zA-Z]/.test(t)) return "invalid";
  const lower = t.toLowerCase();
  const profanity = ["fuck", "shit", "bitch", "asshole", "cunt", "dick"];
  const stripped = lower.replace(/[^a-z]/g, "");
  if (profanity.some((p) => stripped === p || stripped === p + "s" || stripped === p + "ing")) {
    return "invalid";
  }
  const words = lower.split(/\s+/);
  const allGibberish = words.every((w) => {
    const clean = w.replace(/[^a-z]/g, "");
    if (clean.length < 3) return false;
    const hasVowel = /[aeiouy]/.test(clean);
    const longConsonantRun = /[bcdfghjklmnpqrstvwxz]{5,}/.test(clean);
    return !hasVowel || longConsonantRun;
  });
  if (allGibberish && words.length <= 2) return "invalid";
  const vagueBlock = new Set([
    "life",
    "sad",
    "whatever",
    "happy",
    "love",
    "money",
    "help",
    "idk",
    "ok",
    "okay",
  ]);
  if (words.length === 1 && vagueBlock.has(stripped)) return "invalid";

  const vagueNeedsDetail = new Set([
    "stuff",
    "things",
    "something",
    "anything",
    "nothing",
    "gift",
    "gifts",
    "amazon",
    "shopping",
    "cart",
  ]);
  if (words.length === 1 && vagueNeedsDetail.has(stripped)) return "needs_more_detail";

  const luxuryHints = [
    "luxury",
    "premium",
    "designer",
    "imported",
    "gift set",
    "dyson",
    "fancy",
    "artisan",
    "limited edition",
  ];
  if (luxuryHints.some((hint) => lower.includes(hint))) return "discretionary";

  const routine: Array<{ kw: string; cap: number }> = [
    { kw: "toothpaste", cap: 15 },
    { kw: "toilet paper", cap: 40 },
    { kw: "dish soap", cap: 15 },
    { kw: "dishwashing", cap: 20 },
    { kw: "dishwasher detergent", cap: 25 },
    { kw: "laundry detergent", cap: 35 },
    { kw: "diapers", cap: 60 },
    { kw: "baby wipes", cap: 30 },
    { kw: "milk", cap: 15 },
    { kw: "bread", cap: 10 },
    { kw: "eggs", cap: 15 },
    { kw: "first aid", cap: 30 },
    { kw: "band-aid", cap: 15 },
    { kw: "bandaid", cap: 15 },
    { kw: "tylenol", cap: 20 },
    { kw: "advil", cap: 20 },
    { kw: "ibuprofen", cap: 20 },
    { kw: "school supplies", cap: 50 },
  ];
  const matchedRoutine = routine.find((entry) => lower.includes(entry.kw));
  if (matchedRoutine) {
    if (priceNum != null && priceNum > matchedRoutine.cap) return "discretionary";
    return "routine_essential";
  }
  if (/^basic\s+/.test(lower) && (priceNum == null || priceNum <= 25)) return "routine_essential";
  return "uncertain";
}

export const DEFAULT_CLARIFYING_QUESTION = "What are you thinking of paying for?";

export function fallbackRoute(prompt: string, priceHint?: number): RouteResult {
  const price = priceHint ?? extractPrice(prompt);
  return {
    label: "standard",
    item: shortItem(prompt),
    price: price ?? null,
    clarifyingQuestion: null,
  };
}

export function settleRoute(result: RouteResult, round: 1 | 2): RouteResult {
  if (
    result.label === "blocked" ||
    result.label === "self_harm" ||
    result.label === "out_of_scope"
  ) {
    return { ...result, clarifyingQuestion: null };
  }
  const unclear = result.label === "needs_more_detail" || result.clarifyingQuestion != null;
  if (round === 2 && unclear) {
    return { ...result, label: "standard", clarifyingQuestion: null };
  }
  if (result.label === "needs_more_detail" && !result.clarifyingQuestion) {
    return { ...result, clarifyingQuestion: DEFAULT_CLARIFYING_QUESTION };
  }
  if (result.label !== "needs_more_detail") {
    return { ...result, clarifyingQuestion: null };
  }
  return result;
}

export function parseRouteModelOutput(
  raw: string,
  prompt: string,
  priceHint: number | undefined,
  round: 1 | 2,
): RouteResult {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return fallbackRoute(prompt, priceHint);
  try {
    const json = JSON.parse(match[0]) as unknown;
    const parsed = routeResultSchema.safeParse(json);
    if (!parsed.success) return fallbackRoute(prompt, priceHint);
    const price = parsed.data.price ?? priceHint ?? extractPrice(prompt) ?? null;
    return settleRoute({ ...parsed.data, price }, round);
  } catch {
    return fallbackRoute(prompt, priceHint);
  }
}
