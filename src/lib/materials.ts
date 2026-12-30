export type MaterialClass = "natural" | "semi" | "synthetic";

export type FiberShare = {
  name: string;
  percent: number;
  kind: MaterialClass | "unknown";
};

export type MaterialReading = {
  category: "clothing";
  fibers: FiberShare[];
  natural: number;
  semi: number;
  synthetic: number;
  summary: string;
};

export type MaterialCategory = {
  id: "clothing" | "furniture" | "cookware" | "toys";
  live: boolean;
  fibers: Record<string, MaterialClass>;
};

const CLOTHING_FIBERS: Record<string, MaterialClass> = {
  cotton: "natural",
  wool: "natural",
  merino: "natural",
  mohair: "natural",
  cashmere: "natural",
  alpaca: "natural",
  silk: "natural",
  linen: "natural",
  hemp: "natural",
  ramie: "natural",
  angora: "natural",
  camel: "natural",
  yak: "natural",
  llama: "natural",
  bamboo: "natural",
  polyester: "synthetic",
  nylon: "synthetic",
  polyamide: "synthetic",
  acrylic: "synthetic",
  spandex: "synthetic",
  elastane: "synthetic",
  lycra: "synthetic",
  polypropylene: "synthetic",
  polyurethane: "synthetic",
  olefin: "synthetic",
  viscose: "semi",
  rayon: "semi",
  modal: "semi",
  lyocell: "semi",
  tencel: "semi",
  cupro: "semi",
  acetate: "semi",
};

export const MATERIAL_CATEGORIES: MaterialCategory[] = [
  { id: "clothing", live: true, fibers: CLOTHING_FIBERS },
  { id: "furniture", live: false, fibers: {} },
  { id: "cookware", live: false, fibers: {} },
  { id: "toys", live: false, fibers: {} },
];

const CLOTHING_WORDS =
  /\b(sweaters?|jumpers?|cardigans?|shirts?|tees?|t-shirts?|hoodies?|jackets?|coats?|pants|trousers|jeans|dress(?:es)?|skirts?|socks?|scar(?:f|ves)|sweatshirts?|pullovers?|knits?|blouses?|shorts|leggings|apparel|clothing)\b/i;

const HYPE = /\b(kith|supreme|off-white|bape|palace|stussy|fear of god|logo)\b/i;

const MARKETED = [
  "mohair",
  "cashmere",
  "merino",
  "wool",
  "silk",
  "linen",
  "cotton",
  "alpaca",
] as const;

export function isClothing(text: string): boolean {
  return CLOTHING_WORDS.test(text);
}

export function isHypeItem(text: string): boolean {
  return HYPE.test(text);
}

export function clothingNoun(text: string): string {
  const match = text.toLowerCase().match(CLOTHING_WORDS);
  if (!match) return "piece";
  const word = match[1].toLowerCase();
  if (word === "tees" || word === "t-shirts") return "tee";
  if (word.endsWith("s") && word !== "pants" && word !== "jeans" && word !== "shorts") {
    return word.slice(0, -1);
  }
  return word;
}

function fiberKind(name: string): MaterialClass | "unknown" {
  const key = name.toLowerCase().replace(/[^a-z]/g, "");
  return CLOTHING_FIBERS[key] ?? "unknown";
}

function roundShare(value: number): number {
  return Math.round(value * 10) / 10;
}

export function summarizeReading(reading: Omit<MaterialReading, "summary">): string {
  const parts: string[] = [];
  if (reading.synthetic > 0) parts.push(`${reading.synthetic}% synthetic`);
  if (reading.natural > 0) parts.push(`${reading.natural}% natural`);
  if (reading.semi > 0) parts.push(`${reading.semi}% semi-synthetic`);
  return parts.join(", ");
}

export function parseComposition(text: string): MaterialReading | null {
  const source = text.replace(/\s+/g, " ").trim();
  if (!source) return null;
  const fibers: FiberShare[] = [];
  const pattern = /(\d+(?:\.\d+)?)\s*%\s*([A-Za-z][A-Za-z -]{1,24})/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const name = match[2].replace(/\b(and|with)\b.*$/i, "").trim();
    if (!name) continue;
    fibers.push({
      name: name.toLowerCase(),
      percent: Number(match[1]),
      kind: fiberKind(name),
    });
  }
  if (fibers.length === 0) {
    const only = source.match(/\b(100\s*%\s*)?([A-Za-z]+)\b/);
    if (only && fiberKind(only[2]) !== "unknown" && /100\s*%|made of|material/i.test(source)) {
      fibers.push({ name: only[2].toLowerCase(), percent: 100, kind: fiberKind(only[2]) });
    }
  }
  if (fibers.length === 0) return null;
  const sum = (kind: MaterialClass) =>
    roundShare(fibers.filter((fiber) => fiber.kind === kind).reduce((total, fiber) => total + fiber.percent, 0));
  const reading = {
    category: "clothing" as const,
    fibers,
    natural: sum("natural"),
    semi: sum("semi"),
    synthetic: sum("synthetic"),
  };
  return { ...reading, summary: summarizeReading(reading) };
}

const FIBER_WORDS = Object.keys(CLOTHING_FIBERS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const COMPOSITION_PIECE = `\\d+(?:\\.\\d+)?\\s*%\\s*(?:${FIBER_WORDS})\\b`;
const COMPOSITION_LIST = `${COMPOSITION_PIECE}(?:\\s*(?:\\/|,|and)?\\s*${COMPOSITION_PIECE}){0,7}`;

function formatComposition(raw: string): string | null {
  const parts = [...raw.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*%\\s*(${FIBER_WORDS})\\b`, "gi"))].map(
    (part) => `${part[1]}% ${part[2]}`,
  );
  return parts.length > 0 ? parts.join(" / ") : null;
}

export function extractMaterialLine(htmlOrText: string): string | null {
  const text = htmlOrText
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
  const labeled = text.match(
    new RegExp(
      `\\b(?:materials?|composition|fabric)\\s*[:\\-]?\\s*(${COMPOSITION_LIST})`,
      "i",
    ),
  );
  const listed = text.match(new RegExp(`(${COMPOSITION_LIST})`, "i"));
  const single = text.match(new RegExp(`\\b(100\\s*%\\s*(?:${FIBER_WORDS}))\\b`, "i"));
  const raw = labeled?.[1] ?? (listed && listed[1].match(new RegExp(COMPOSITION_PIECE, "gi"))?.length !== 1 ? listed[1] : null) ?? single?.[1];
  return raw ? formatComposition(raw) : null;
}

export function materialsExplanation(reading: MaterialReading, note: string | null): string {
  if (note) return note;
  const fibers = reading.fibers.map((fiber) => `${fiber.percent}% ${fiber.name}`).join(", ");
  return fibers ? `${fibers}. ${reading.summary}.` : `${reading.summary}.`;
}

export function marketingNote(marketing: string, reading: MaterialReading): string | null {
  const lower = marketing.toLowerCase();
  const named = MARKETED.filter((fiber) => new RegExp(`\\b${fiber}\\b`, "i").test(lower));
  if (named.length === 0) return null;
  const shares = named.map((fiber) => ({
    fiber,
    actual: reading.fibers
      .filter((item) => item.name.includes(fiber))
      .reduce((total, item) => total + item.percent, 0),
  }));
  if (shares.some((share) => share.actual >= 50)) return null;
  const claimed = shares[0];
  const only =
    claimed.actual > 0
      ? `only ${roundShare(claimed.actual)}% ${claimed.fiber}`
      : `no ${claimed.fiber} in the material list`;
  const synthetic = reading.synthetic > 0 ? ` and ${reading.synthetic}% synthetic` : "";
  return `Marketed as ${claimed.fiber}, but ${only}${synthetic}.`;
}

export function readingFromShopper(
  choice: "natural" | "mixed" | "synthetic",
): MaterialReading {
  const natural = choice === "natural" ? 100 : choice === "mixed" ? 50 : 0;
  const synthetic = choice === "synthetic" ? 100 : choice === "mixed" ? 50 : 0;
  const reading = {
    category: "clothing" as const,
    fibers: [],
    natural,
    semi: 0,
    synthetic,
  };
  return { ...reading, summary: summarizeReading(reading) };
}

export function syntheticBucket(
  reading: MaterialReading | null,
): "none" | "low" | "mid" | "high" {
  if (!reading) return "none";
  if (reading.synthetic < 40) return "low";
  if (reading.synthetic < 70) return "mid";
  return "high";
}

export type Verdict = "BUY" | "WAIT" | "SKIP";

export function nudgeForMaterials(
  decision: Verdict,
  reading: MaterialReading | null,
  price: number | null,
): Verdict {
  if (!reading || price == null || price <= 0) return decision;
  const premium = price >= 150;
  const fair = price <= 80;
  if (reading.synthetic >= 60 && premium) {
    if (decision === "BUY") return "WAIT";
    if (decision === "WAIT") return "SKIP";
    return decision;
  }
  if (reading.natural >= 60 && reading.synthetic < 40 && fair) {
    if (decision === "SKIP") return "WAIT";
    if (decision === "WAIT") return "BUY";
    return decision;
  }
  return decision;
}

export function materialsQuestion(
  item: string,
  reading: MaterialReading,
  price: number | null,
): string {
  const noun = clothingNoun(item);
  const share =
    reading.synthetic >= reading.natural
      ? `${reading.synthetic}% synthetic`
      : `${reading.natural}% natural`;
  if (price != null && price > 0) {
    const dollars = Math.round(price).toLocaleString("en-US");
    return `This ${noun} is ${share}. Would you still pay $${dollars}?`;
  }
  return `This ${noun} is ${share}. Does that still feel worth it?`;
}

export function logoQuestion(price: number | null): string {
  if (price != null && price > 0) {
    const dollars = Math.round(price).toLocaleString("en-US");
    return `Would you pay $${dollars} if it had no logo?`;
  }
  return "Would you still want this if it had no logo?";
}

export const MATERIALS_ASK = "Do you know what it's made of?";

export function weaveQuestions(
  base: string[],
  item: string,
  reading: MaterialReading | null,
  price: number | null,
): string[] {
  const extra: string[] = [];
  if (reading) extra.push(materialsQuestion(item, reading, price));
  else if (isClothing(item)) extra.push(MATERIALS_ASK);
  if (isHypeItem(item)) extra.push(logoQuestion(price));
  const seen = new Set(extra.map((question) => question.toLowerCase()));
  const rest = base.filter((question) => !seen.has(question.toLowerCase()));
  return [...extra, ...rest].slice(0, 4);
}

export const MATERIALS_CHOICES = [
  { label: "Mostly natural", score: 0 as const, kind: "natural" as const },
  { label: "Mixed", score: 1 as const, kind: "mixed" as const },
  { label: "Mostly synthetic", score: 2 as const, kind: "synthetic" as const },
  { label: "Not sure", score: 1 as const, kind: null },
];
