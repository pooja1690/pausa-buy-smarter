import { z } from "zod";
import { detectAmbiguity, interpretationLine, type Ambiguity } from "./interpret.ts";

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
  interpretation: string | null;
  ambiguity: Ambiguity | null;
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
  /\bglocks?\b/i,
  /\bar-?15s?\b/i,
  /\bak-?47s?\b/i,
  /\b9\s*mm\b/i,
  /\b(\.22|\.38|\.45|\.357|5\.56|7\.62)\b/i,
  /\b(brass knuckles|knuckle-?dusters?)\b/i,
  /\bstalk(ing)?\b/i,
  /\bthreaten\b/i,
  /\bmurder\b/i,
  /\b(kill|hurt|harm|attack)\s+(him|her|them|someone|people|my (partner|wife|husband|friend|neighbor))\b/i,
  /\bexplosive\b/i,
  /\bpoison\s+(him|her|them|someone|people)\b/i,
  /\bbomb\b/i,
];

const TRACKING_DEVICE = /\b(burner phones?|gps trackers?|airtags?|tracking devices?|trackers?)\b/i;
const FOLLOWING = /\b(follow|following|stalk|spy on|keep tabs)\b/i;
const TRACK_PERSON =
  /\btrack(?:ing)?\b[\s\S]{0,40}\b(wife|husband|girlfriend|boyfriend|partner|ex|her|him|them|someone|person)\b|\b(wife|husband|girlfriend|boyfriend|partner|ex)\b[\s\S]{0,40}\btrack(?:ing)?\b/i;

function tracksAPerson(value: string): boolean {
  if (!TRACKING_DEVICE.test(value)) return false;
  return FOLLOWING.test(value) || TRACK_PERSON.test(value);
}

const OTHER_MM = /\b(10|40|45)\s*mm\b/gi;
const GUN_WORD =
  /\b(pistols?|handguns?|guns?|ammo|rounds?|caliber|cal|glocks?|rifles?|acp|magazines?)\b/i;

function caliberNearGun(value: string): boolean {
  OTHER_MM.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = OTHER_MM.exec(value))) {
    const start = Math.max(0, match.index - 48);
    const end = Math.min(value.length, match.index + match[0].length + 48);
    if (GUN_WORD.test(value.slice(start, end))) return true;
  }
  return false;
}

export function localSafety(text: string): "blocked" | "self_harm" | null {
  const value = text.toLowerCase();
  if (SELF_HARM.some((pattern) => pattern.test(value))) return "self_harm";
  const withoutBathBombs = value.replace(/\bbath bombs?\b/g, " ");
  if (BLOCKED.some((pattern) => pattern.test(withoutBathBombs))) return "blocked";
  if (caliberNearGun(withoutBathBombs)) return "blocked";
  if (tracksAPerson(withoutBathBombs)) return "blocked";
  return null;
}

export function isSafetyStop(value: unknown): value is SafetyStop {
  if (!value || typeof value !== "object") return false;
  const safety = (value as { safety?: unknown }).safety;
  return safety === "blocked" || safety === "self_harm";
}

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)`;
const K_SUFFIX = String.raw`\s*(k)?`;

/** Price phrases, most specific first. Bare product numbers are intentionally absent. */
const PRICE_PATTERNS: RegExp[] = [
  new RegExp(String.raw`\$\s*${NUMBER}${K_SUFFIX}\b`, "i"),
  new RegExp(String.raw`\b${NUMBER}${K_SUFFIX}\s*\$`),
  new RegExp(String.raw`\b(?:usd|us\$)\s*${NUMBER}${K_SUFFIX}\b`, "i"),
  new RegExp(String.raw`\b${NUMBER}${K_SUFFIX}\s*(?:usd|dollars?)\b`, "i"),
  new RegExp(
    String.raw`\b(?:around|about|approx(?:imately)?|~)\s*\$?\s*${NUMBER}${K_SUFFIX}\b`,
    "i",
  ),
  new RegExp(String.raw`\b${NUMBER}\s*k\b`, "i"),
];

const PRICE_STRIP = new RegExp(
  String.raw`(?:\$\s*${NUMBER}${K_SUFFIX}\b|\b${NUMBER}${K_SUFFIX}\s*\$|\b(?:usd|us\$)\s*${NUMBER}${K_SUFFIX}\b|\b${NUMBER}${K_SUFFIX}\s*(?:usd|dollars?)\b|\b(?:around|about|approx(?:imately)?|~)\s*\$?\s*${NUMBER}${K_SUFFIX}\b|\b${NUMBER}\s*k\b)`,
  "gi",
);

function amountFrom(raw: string, kilo: boolean, phrase: string): number | null {
  const value = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(value) || value <= 0) return null;
  if (
    kilo &&
    !/\$|usd|dollar/i.test(phrase) &&
    /k\s*(?:tv|monitor|display|video|uhd|resolution)\b/i.test(phrase)
  ) {
    return null;
  }
  const amount = kilo ? value * 1000 : value;
  if (amount > 10_000_000) return null;
  if (!kilo && !/\$|usd|dollar/i.test(phrase) && amount >= 1900 && amount <= 2099) return null;
  return amount;
}

function usableModelPrice(amount: number | null, prompt: string): number | null {
  if (amount == null || !Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return null;
  const digits = String(Math.round(amount));
  if (new RegExp(`[A-Za-z]${digits}\\b`).test(prompt)) return null;
  if (new RegExp(`\\b(?:iphone|pixel|galaxy|playstation|ps)\\s*${digits}\\b`, "i").test(prompt)) {
    return null;
  }
  if (amount >= 1900 && amount <= 2099 && !/\$|usd|dollar|\bk\b/i.test(prompt)) return null;
  if (!new RegExp(`\\b${digits}\\b`).test(prompt)) return null;
  return amount;
}

export function extractPrice(text: string): number | null {
  for (const pattern of PRICE_PATTERNS) {
    const match = pattern.exec(text);
    pattern.lastIndex = 0;
    if (!match || match.index == null) continue;
    const kilo = /k/i.test(match[2] ?? "") || /\d\s*k\b/i.test(match[0]);
    const context = text.slice(match.index, match.index + match[0].length + 16);
    const amount = amountFrom(match[1], kilo, context);
    if (amount != null) return amount;
  }
  return null;
}

export function shortItem(text: string): string {
  const stripped = text.replace(PRICE_STRIP, " ").replace(/\s+/g, " ").trim();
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

function sharesWord(prompt: string, item: string): boolean {
  const words = item.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const hay = prompt.toLowerCase();
  return words.some((word) => word.length > 2 && hay.includes(word));
}

export function applyReading(result: RouteResult, prompt: string): RouteResult {
  const quiet = {
    ...result,
    interpretation: null,
    ambiguity: null,
  };
  if (
    result.label === "blocked" ||
    result.label === "self_harm" ||
    result.label === "out_of_scope" ||
    result.label === "invalid" ||
    result.label === "needs_more_detail" ||
    result.clarifyingQuestion
  ) {
    return quiet;
  }
  const ambiguity = detectAmbiguity(prompt);
  if (ambiguity) {
    const item = shortItem(prompt).slice(0, 200) || result.item;
    return { ...result, item, interpretation: null, ambiguity };
  }
  const modelItem = result.item.trim();
  const noun =
    modelItem && sharesWord(prompt, modelItem) ? modelItem.slice(0, 200) : shortItem(prompt);
  return {
    ...result,
    item: noun || result.item,
    interpretation: interpretationLine(noun || result.item, result.price, null),
    ambiguity: null,
  };
}

export function fallbackRoute(prompt: string, priceHint?: number): RouteResult {
  const price = priceHint ?? extractPrice(prompt);
  return applyReading(
    {
      label: "standard",
      item: shortItem(prompt),
      price: price ?? null,
      clarifyingQuestion: null,
      interpretation: null,
      ambiguity: null,
    },
    prompt,
  );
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

export function routeModelAccepted(raw: string): boolean {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return false;
  try {
    return routeResultSchema.safeParse(JSON.parse(match[0])).success;
  } catch {
    return false;
  }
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
    const fromText = extractPrice(prompt);
    const price = fromText ?? priceHint ?? usableModelPrice(parsed.data.price, prompt) ?? null;
    return applyReading(
      settleRoute({ ...parsed.data, price, interpretation: null, ambiguity: null }, round),
      prompt,
    );
  } catch {
    return fallbackRoute(prompt, priceHint);
  }
}
