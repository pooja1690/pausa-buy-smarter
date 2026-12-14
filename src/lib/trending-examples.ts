// Refreshed periodically from current spending trends, such as holiday gifts and what people
// are buying. Swap this list with a one-file change. Every prompt must stay a safe purchase
// or spending decision. Do not add anything dangerous, anything about self-harm, or anything
// that is not about spending money.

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
