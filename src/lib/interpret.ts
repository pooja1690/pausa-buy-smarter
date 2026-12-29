export type ReadingKind = "kit" | "lego" | "toy" | "accessory" | "replica" | "real" | "plain";

export type ReadingChoice = {
  id: "meant" | "real";
  label: string;
  item: string;
  note: string | null;
  kind: ReadingKind;
};

export type Ambiguity = {
  question: string;
  choices: [ReadingChoice, ReadingChoice];
};

const MISREAD =
  /\b(commut|ride to work|cycle to work|cycling to work|mileage|road bike|bicycle)\b/i;

const TAILORED: Record<Exclude<ReadingKind, "plain" | "real">, readonly string[]> = {
  kit: [
    "Will you enjoy building this kit?",
    "Do you already have a similar kit?",
    "Is this a gift for someone else?",
    "Is the price comfortable for a hobby project?",
  ],
  lego: [
    "Will you enjoy building this set?",
    "Do you already have a similar set?",
    "Is this a gift for someone else?",
    "Is the price comfortable for a Lego set?",
  ],
  toy: [
    "Will this get real play, not just a look?",
    "Does someone already have a toy like this?",
    "Is this a gift for someone else?",
    "Is the price comfortable for a toy?",
  ],
  accessory: [
    "Does this fit a device you already have?",
    "Do you already have a case or cover that works?",
    "Will you use this most days?",
    "Is the price comfortable for an accessory?",
  ],
  replica: [
    "Are you okay that this is not the real item?",
    "Is this for display rather than daily use?",
    "Would you still want it next week?",
    "Is the price comfortable for a replica?",
  ],
};

function withoutPrice(text: string): string {
  return text
    .replace(/\$\s*\d[\d,]*(?:\.\d+)?\s*k?\b/gi, " ")
    .replace(/\b\d[\d,]*(?:\.\d+)?\s*k?\s*\$/gi, " ")
    .replace(/\b(?:usd|us\$)\s*\d[\d,]*(?:\.\d+)?\s*k?\b/gi, " ")
    .replace(/\b\d[\d,]*(?:\.\d+)?\s*k?\s*(?:usd|dollars?)\b/gi, " ")
    .replace(/\b(?:around|about|approx(?:imately)?|~)\s*\$?\s*\d[\d,]*(?:\.\d+)?\s*k?\b/gi, " ")
    .replace(/\b\d+(?:\.\d+)?\s*k\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DROP =
  /\b(lego|mega\s*bloks|megablocks|scale|hobby|models?|toys?|replicas?|knock-?offs?|counterfeits?|look-?alikes?|cases?|covers?|sleeves?|skins?|kits?|sets?|building|the|a|an|for|my|of)\b/gi;

function subjectOf(text: string): string {
  const kept = withoutPrice(text).replace(DROP, " ").replace(/\s+/g, " ").trim();
  return kept || "item";
}

export function formatUsd(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const cents = Math.abs(rounded - Math.round(rounded)) >= 0.005;
  return rounded.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
}

export function interpretationLine(
  noun: string,
  price: number | null,
  note: string | null,
): string {
  const name = noun.replace(/\s+/g, " ").trim();
  if (!name) return "";
  const head = price != null && price > 0 ? `a ${formatUsd(price)} ${name}` : name;
  const line = note ? `${head} (${note})` : head;
  return line.slice(0, 300);
}

function pair(meant: ReadingChoice, real: ReadingChoice): Ambiguity {
  return { question: "Which one did you mean?", choices: [meant, real] };
}

function detectKind(text: string): ReadingKind | null {
  const value = withoutPrice(text);
  if (!value) return null;
  if (/\b(lego|mega\s*bloks|megablocks)\b/i.test(value)) return "lego";
  if (
    /\bmodel\s+kits?\b/i.test(value) ||
    /\bscale\s+models?\b/i.test(value) ||
    (/\bmodels?\b/i.test(value) && /\bkits?\b/i.test(value)) ||
    /\b(gunpla|plastic model)\b/i.test(value)
  ) {
    return "kit";
  }
  if (/\b(replicas?|knock-?offs?|counterfeits?|look-?alikes?)\b/i.test(value)) return "replica";
  if (/\btoys?\s+(?!for\b|and\b|of\b|the\b)[a-z0-9]/i.test(value)) return "toy";
  const device =
    "iphones?|ipads?|phones?|pixels?|galax(?:y|ies)|airpods?|macbooks?|laptops?|watches?|samsungs?|ipods?|kindles?";
  const accessory = "cases?|covers?|sleeves?|skins?";
  if (
    new RegExp(`\\b(?:${device})\\s+(?:${accessory})\\b`, "i").test(value) ||
    new RegExp(`\\b(?:${accessory})\\s+for\\s+(?:my\\s+)?(?:${device})\\b`, "i").test(value)
  ) {
    return "accessory";
  }
  return null;
}

export function detectAmbiguity(text: string): Ambiguity | null {
  const kind = detectKind(text);
  if (!kind || kind === "plain" || kind === "real") return null;
  const noun = withoutPrice(text).slice(0, 200);
  const subject = subjectOf(text);
  const named = subject === "item" ? "one" : subject;

  if (kind === "kit") {
    return pair(
      {
        id: "meant",
        label: "A hobby model kit",
        item: noun,
        note:
          named === "one"
            ? "a hobby build, not the real thing"
            : `a hobby build, not a real ${named}`,
        kind,
      },
      {
        id: "real",
        label: named === "one" ? "The real thing" : `A real ${named}`,
        item: named === "one" ? "the real item" : named,
        note: null,
        kind: "real",
      },
    );
  }

  if (kind === "lego") {
    return pair(
      {
        id: "meant",
        label: "A Lego set",
        item: noun,
        note:
          named === "one" ? "a Lego set, not the real thing" : `a Lego set, not a real ${named}`,
        kind,
      },
      {
        id: "real",
        label: named === "one" ? "The real thing" : `A real ${named}`,
        item: named === "one" ? "the real item" : named,
        note: null,
        kind: "real",
      },
    );
  }

  if (kind === "toy") {
    return pair(
      {
        id: "meant",
        label: "A toy",
        item: noun,
        note: named === "one" ? "a toy, not the real thing" : `a toy, not a real ${named}`,
        kind,
      },
      {
        id: "real",
        label: `A real ${named}`,
        item: named,
        note: null,
        kind: "real",
      },
    );
  }

  if (kind === "accessory") {
    const word = accessoryWord(text);
    return pair(
      {
        id: "meant",
        label: "A case or accessory",
        item: noun,
        note: `a ${word}, not the ${named}`,
        kind,
      },
      {
        id: "real",
        label: `The ${named} itself`,
        item: named,
        note: null,
        kind: "real",
      },
    );
  }

  return pair(
    {
      id: "meant",
      label: "A replica",
      item: noun,
      note: named === "one" ? "a replica, not the real thing" : `a replica, not a real ${named}`,
      kind: "replica",
    },
    {
      id: "real",
      label: named === "one" ? "The real thing" : `A real ${named}`,
      item: named === "one" ? "the real item" : named,
      note: null,
      kind: "real",
    },
  );
}

function accessoryWord(text: string): string {
  const match = text.match(/\b(cases?|covers?|sleeves?|skins?)\b/i);
  const word = match?.[1]?.toLowerCase() ?? "case";
  if (word.startsWith("cover")) return "cover";
  if (word.startsWith("sleeve")) return "sleeve";
  if (word.startsWith("skin")) return "skin";
  return "case";
}

export function tailoredQuestions(kind: ReadingKind): string[] | null {
  if (kind === "plain" || kind === "real") return null;
  return [...TAILORED[kind]];
}

export function questionsForReading(kind: ReadingKind, fromModel: string[] | null): string[] {
  const tailored = tailoredQuestions(kind);
  if (!tailored) return fromModel ?? [];
  if (!fromModel || fromModel.length === 0) return tailored;
  if (fromModel.some((question) => MISREAD.test(question))) return tailored;
  return fromModel;
}
