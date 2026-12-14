// Fallback when the daily list cannot be loaded. The live list is trending-examples.json on
// the trending-data branch, refreshed from current spending trends (holiday gifts and what
// people are buying) without an app publish. Every prompt, here and in that file, must stay
// a safe purchase or spending decision. Do not add anything dangerous, anything about
// self-harm, or anything that is not about spending money.

export const TRENDING_EXAMPLES_URL =
  "https://raw.githubusercontent.com/pooja1690/pausa-buy-smarter/trending-data/trending-examples.json";

const EXAMPLE_CATEGORIES = ["quick", "standard", "plan", "compare"] as const;
const EXAMPLE_CACHE_MS = 60 * 60 * 1000;

let cachedExamples: { at: number; examples: TrendingExample[] } | null = null;

export type TrendingExample = {
  text: string;
  category?: "quick" | "standard" | "plan" | "compare" | "essential";
};

export const TRENDING_EXAMPLES_UPDATED_AT = "2026-12-14";

export const TRENDING_EXAMPLES: readonly TrendingExample[] = [
  { text: "$400 noise-cancelling headphones", category: "standard" },
  { text: "AirPods vs Sony XM5", category: "compare" },
  { text: "a $60 Stanley tumbler", category: "quick" },
  { text: "$250 Dyson Airwrap dupe", category: "standard" },
  { text: "$1,200 iPhone upgrade", category: "standard" },
  { text: "a $150 viral skincare set", category: "standard" },
  { text: "$90 Lululemon belt bag", category: "standard" },
  { text: "a $500 gaming console as a gift", category: "standard" },
  { text: "$35 Labubu blind box", category: "quick" },
  { text: "$80 Ugg minis", category: "standard" },
  { text: "a $3,000 Japan trip", category: "plan" },
  { text: "toothpaste", category: "essential" },
  { text: "a $28 Sephora holiday mini set", category: "quick" },
  { text: "$45 heated socks", category: "quick" },
  { text: "a $75 cashmere scarf", category: "standard" },
];

export const TRENDING_EXAMPLE_TEXTS = TRENDING_EXAMPLES.map((example) => example.text) as [
  string,
  ...string[],
];

export function isAllowedExampleText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (/[<>]/.test(trimmed) || trimmed.includes("\n") || trimmed.includes("\r")) return false;
  if (/https?:\/\//i.test(trimmed) || /\bwww\./i.test(trimmed) || trimmed.includes("://")) {
    return false;
  }
  return true;
}

export function parseTrendingPayload(data: unknown): TrendingExample[] | null {
  if (!data || typeof data !== "object") return null;
  const examples = (data as { examples?: unknown }).examples;
  if (!Array.isArray(examples)) return null;
  const parsed: TrendingExample[] = [];
  for (const item of examples) {
    if (!item || typeof item !== "object") continue;
    const text = (item as { text?: unknown }).text;
    const category = (item as { category?: unknown }).category;
    if (typeof text !== "string" || !isAllowedExampleText(text)) continue;
    if (
      typeof category !== "string" ||
      !(EXAMPLE_CATEGORIES as readonly string[]).includes(category)
    ) {
      continue;
    }
    parsed.push({
      text: text.trim(),
      category: category as (typeof EXAMPLE_CATEGORIES)[number],
    });
    if (parsed.length >= 30) break;
  }
  return parsed.length >= 4 ? parsed : null;
}

export async function loadTrendingExamples(): Promise<TrendingExample[] | null> {
  if (cachedExamples && Date.now() - cachedExamples.at < EXAMPLE_CACHE_MS) {
    return cachedExamples.examples;
  }
  try {
    const response = await fetch(TRENDING_EXAMPLES_URL, { signal: AbortSignal.timeout(2000) });
    if (!response.ok) return null;
    const examples = parseTrendingPayload(await response.json());
    if (!examples) return null;
    cachedExamples = { at: Date.now(), examples };
    return examples;
  } catch {
    return null;
  }
}

function chipRng(seedText: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    seed ^= seedText.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), seed | 1);
    seed ^= seed + Math.imul(seed ^ (seed >>> 7), seed | 61);
    return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
  };
}

export function initialTrendingChips(now = new Date()): TrendingExample[] {
  return pickTrendingChips(TRENDING_EXAMPLES, chipRng(now.toISOString().slice(0, 10)));
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Three or four prompts. At most one is Plan or Compare. */
export function pickTrendingChips(
  examples: readonly TrendingExample[] = TRENDING_EXAMPLES,
  rng: () => number = Math.random,
): TrendingExample[] {
  const special = examples.filter(
    (example) => example.category === "plan" || example.category === "compare",
  );
  const regular = examples.filter(
    (example) => example.category !== "plan" && example.category !== "compare",
  );
  const count = rng() < 0.5 ? 3 : 4;
  const includeSpecial = special.length > 0 && rng() < 0.7;
  const chosen = shuffle(regular, rng).slice(0, includeSpecial ? count - 1 : count);
  if (includeSpecial) {
    chosen.push(special[Math.floor(rng() * special.length)]);
  }
  return shuffle(chosen, rng);
}
