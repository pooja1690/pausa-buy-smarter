import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isRateLimited, rateLimitMessage, type RateLimited } from "./rate-limit";
import {
  DEFAULT_CLARIFYING_QUESTION,
  applyReading,
  extractPrice,
  fallbackRoute,
  localClassify,
  localSafety,
  parseRouteModelOutput,
  routeModelAccepted,
  shortItem,
  type RouteResult,
  type SafetyStop,
} from "./route";
import { questionsForReading, type ReadingKind } from "./interpret";

const DEFAULT_MODEL = "claude-sonnet-5-5";
const ANTHROPIC_VERSION = "2026-10-21";
const MAX_PROMPT_CHARS = 12_000;

function anthropicModel(): string {
  const configured = process.env.ANTHROPIC_MODEL?.trim();
  return configured || DEFAULT_MODEL;
}

const itemField = z.string().trim().min(1).max(200);

function refuseUnsafe(text: string): SafetyStop | null {
  const hit = localSafety(text);
  return hit ? { safety: hit } : null;
}

function logAiFailure(stage: string, reason: string, extra?: Record<string, string | number>) {
  console.error(JSON.stringify({ source: "pausa.ai", stage, reason, ...extra }));
}

async function noteAiFallback(
  stage: string,
  reason: "timeout" | "error" | "rate_limited" | "missing_key",
) {
  const step =
    stage === "questions" || stage === "deep_questions"
      ? "questions"
      : stage === "explanation" || stage === "deep_explanation"
        ? "explanation"
        : stage === "route"
          ? "router"
          : null;
  if (!step) return;
  const { emitAnalytics } = await import("./analytics.server");
  await Promise.race([
    emitAnalytics({ name: "ai_fallback", step, reason }),
    new Promise<void>((resolve) => setTimeout(resolve, 1500)),
  ]);
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: string }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function anthropicFailureReason(status: number, body: string): string {
  let errorType = "";
  try {
    const parsed = JSON.parse(body) as { error?: { type?: string } };
    errorType = parsed.error?.type ?? "";
  } catch {
    /* body was not JSON */
  }
  const lower = body.toLowerCase();
  if (status === 404 || errorType === "not_found_error" || lower.includes("not_found_error")) {
    return "model_not_found";
  }
  if (status === 401 || status === 403) return "anthropic_auth";
  if (lower.includes("credit") || lower.includes("billing") || lower.includes("insufficient")) {
    return "anthropic_credits";
  }
  if (status === 429) return "anthropic_rate_limit";
  return "anthropic_http";
}

async function callClaude(
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  stage: string,
): Promise<string | RateLimited> {
  if (systemPrompt.length > MAX_PROMPT_CHARS || userPrompt.length > MAX_PROMPT_CHARS) {
    logAiFailure(stage, "input_too_large");
    await noteAiFallback(stage, "error");
    throw new Error("INPUT_TOO_LARGE");
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    logAiFailure(stage, "missing_api_key");
    await noteAiFallback(stage, "missing_key");
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  const { enforceLimit } = await import("./rate-limit.server");
  const limit = await enforceLimit("ai");
  if (!limit.ok) {
    await noteAiFallback(stage, "rate_limited");
    return { rateLimited: true, message: rateLimitMessage(limit.retryAfterSeconds) };
  }

  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: anthropicModel(),
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        // Sonnet 5.5 thinks before it answers unless told not to, and those
        // tokens count toward max_tokens. These calls only need a short answer.
        thinking: { type: "between_tools" },
        output_config: { effort: "low" },
      }),
    });
  } catch (error) {
    await noteAiFallback(stage, isTimeoutError(error) ? "timeout" : "error");
    throw error;
  }

  if (!res.ok) {
    const txt = await res.text();
    logAiFailure(stage, anthropicFailureReason(res.status, txt), { status: res.status });
    await noteAiFallback(stage, "error");
    throw new Error(`Anthropic API error: ${res.status}`);
  }
  const data = (await res.json()) as {
    stop_reason?: string;
    content?: Array<{ type: string; text?: string }>;
  };
  const text = data.content?.find((block) => block.type === "text")?.text?.trim() ?? "";
  if (!text && data.stop_reason === "refusal") logAiFailure(stage, "refusal");
  if (!text && data.stop_reason === "max_tokens") logAiFailure(stage, "max_tokens");
  return text;
}

function extractJsonArray(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("[");
  const end = candidate.lastIndexOf("]");
  if (start === -1 || end === -1) throw new Error("No JSON array found");
  return JSON.parse(candidate.slice(start, end + 1));
}

export const validateItem = createServerFn({ method: "POST" })
  .inputValidator((d: { item: string }) => z.object({ item: itemField }).parse(d))
  .handler(async ({ data }) => {
    const stopped = refuseUnsafe(data.item);
    if (stopped) return stopped;
    const system = `You classify whether a user's input describes a real, specific purchase candidate — an item, product, service, experience, subscription, trip, gift, or shopping category that someone could reasonably spend money on.

Return ONE of three labels:
- "valid" — clearly a purchase candidate (e.g. "headphones", "$200 shoes", "Disney trip", "Amazon cart", "gym membership", "skincare serum", "birthday gift")
- "needs_more_detail" — could be a purchase but is too vague to evaluate (e.g. "stuff", "things to buy", "something nice")
- "invalid" — profanity-only, gibberish, keyboard smash, random symbols, vague non-purchase words ("life", "sad", "whatever"), or anything that does not describe something someone could buy

Output ONLY a single JSON object: {"label":"valid"} or {"label":"needs_more_detail"} or {"label":"invalid"}. No prose.`;
    const raw = await callClaude(
      system,
      `Input: ${data.item}\n\nReturn the JSON object now.`,
      60,
      "validate",
    );
    if (isRateLimited(raw)) return raw;
    const match = raw.match(/\{[\s\S]*?\}/);
    if (!match) {
      logAiFailure("validate", "unparseable");
      return { label: "invalid" as const };
    }
    try {
      const parsed = JSON.parse(match[0]) as { label?: string };
      if (
        parsed.label === "valid" ||
        parsed.label === "needs_more_detail" ||
        parsed.label === "invalid"
      ) {
        return { label: parsed.label };
      }
    } catch {
      /* fall through */
    }
    return { label: "invalid" as const };
  });

export const classifyPurchase = createServerFn({ method: "POST" })
  .inputValidator((d: { item: string; price?: number }) =>
    z
      .object({
        item: itemField,
        price: z.number().finite().nonnegative().max(10_000_000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const stopped = refuseUnsafe(data.item);
    if (stopped) return stopped;
    const system = `You classify a user's purchase candidate into ONE of five labels for a mindful spending app.

Labels:
- "invalid" — profanity, gibberish, keyboard smash, random symbols, vague non-purchase words ("life", "sad", "whatever"), or anything not buyable.
- "needs_more_detail" — could be a purchase but too vague to act on (e.g. "gift", "stuff", "Amazon", "shopping", "something for home").
- "routine_essential" — bare necessity, low-cost, consumable or replacement of an everyday item the person is out of or running low on. Examples: toothpaste, toilet paper, dish soap, basic shampoo, soap, diapers, baby wipes, laundry detergent, milk, basic groceries, basic medicine / first-aid, school supplies, basic replacement charger or cable at a normal price. Must NOT be premium, luxury, designer, imported, gift set, or unusually expensive for its category.
- "ambiguous_essential" — a category that could be either a routine restock OR an upgrade / nice-to-have. Examples: shampoo (unspecified), skincare, cookware, groceries, shoes, clothes, phone charger, vitamins, household items, cleaning supplies, kids clothes.
- "discretionary" — expensive, emotional, premium, duplicate, non-urgent, or nice-to-have. Examples: headphones, luxury shampoo, $80 shampoo, designer bag, another water bottle, Dyson hair dryer, vacation, dress, toy, decor, new gadget.

Rules:
- Words like "luxury", "premium", "designer", "imported", "gift set", or premium-brand names (Dyson, etc.) → discretionary, never routine_essential.
- If price is unusually high for an essential category (e.g. shampoo > $25, toothpaste > $15), classify as discretionary or ambiguous_essential, never routine_essential.
- "shoes" → ambiguous_essential. "designer shoes" → discretionary.
- "shampoo" or "$8 shampoo" → ambiguous_essential. "$65 luxury shampoo" → discretionary. "basic shampoo" / "dish soap" / "toothpaste" → routine_essential.

Output ONLY a single JSON object: {"label":"<one of the five>"}. No prose.`;
    const priceText = data.price != null ? ` (price: $${data.price})` : "";
    const raw = await callClaude(
      system,
      `Input: ${data.item}${priceText}\n\nReturn the JSON object now.`,
      80,
      "classify",
    );
    if (isRateLimited(raw)) return raw;
    const match = raw.match(/\{[\s\S]*?\}/);
    const allowed = [
      "invalid",
      "needs_more_detail",
      "routine_essential",
      "ambiguous_essential",
      "discretionary",
    ] as const;
    type Label = (typeof allowed)[number];
    if (!match) {
      logAiFailure("classify", "unparseable");
      return { label: "discretionary" as Label };
    }
    try {
      const parsed = JSON.parse(match[0]) as { label?: string };
      if (parsed.label && (allowed as readonly string[]).includes(parsed.label)) {
        return { label: parsed.label as Label };
      }
    } catch {
      /* logged below */
    }
    logAiFailure("classify", "unparseable");
    return { label: "discretionary" as Label };
  });

const readingKinds = ["kit", "lego", "toy", "accessory", "replica", "real", "plain"] as const;

export const generateQuestions = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      item: string;
      count?: number;
      interpretation?: string | null;
      kind?: ReadingKind;
      materials?: string | null;
    }) =>
      z
        .object({
          item: itemField,
          count: z.number().int().min(3).max(5).optional(),
          interpretation: z.string().trim().max(300).nullable().optional(),
          kind: z.enum(readingKinds).optional(),
          materials: z.string().trim().max(200).nullable().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const stopped = refuseUnsafe([data.item, data.interpretation ?? ""].join("\n"));
    if (stopped) return stopped;
    const count = data.count ?? 4;
    const kind = data.kind ?? "plain";
    const careful =
      kind === "plain" || kind === "real"
        ? ""
        : " The interpretation is the thing they would pay for. A model kit, Lego set, toy, case, or replica is that object. Do not ask about the real product it resembles, and do not ask about commuting, riding to work, or mileage.";
    const system = `You generate exactly ${count} short, calm, non-judgmental Yes/Maybe/No questions to help someone decide whether to buy a specific item. The questions MUST be highly tailored to the item — reference its actual use cases, context, and category. Avoid generic phrasing.${careful}

Rules:
- Each question must be answerable with Yes / Maybe / No.
- Each question max 14 words, one sentence, no preamble.
- Cover the most decision-critical angles: real usage frequency, owning similar, alignment with goals/lifestyle, and one item-specific consideration.
- Phrase so "Yes" is the positive (pro-buy) answer when possible. If "No" is the positive answer (e.g. "Do you already own something similar?"), that is fine.
- Output ONLY a JSON array of ${count} strings. No prose, no keys, no markdown.`;

    const reading = data.interpretation ? `\nInterpretation: ${data.interpretation}` : "";
    const materials = data.materials ? `\nMaterials: ${data.materials}` : "";
    const raw = await callClaude(
      system,
      `Item: ${data.item}${reading}${materials}\n\nReturn the JSON array now.`,
      500,
      "questions",
    );
    if (isRateLimited(raw)) return raw;
    let parsed: unknown;
    try {
      parsed = extractJsonArray(raw);
    } catch {
      logAiFailure("questions", "unparseable");
      await noteAiFallback("questions", "error");
      throw new Error("Failed to parse questions");
    }
    let arr: string[];
    try {
      arr = z.array(z.string().min(3).max(160)).length(count).parse(parsed);
    } catch {
      logAiFailure("questions", "unparseable");
      await noteAiFallback("questions", "error");
      throw new Error("Failed to parse questions");
    }
    return {
      questions: questionsForReading(
        kind,
        arr.map((q) => q.replace(/^["']|["']$/g, "").trim()),
      ),
    };
  });

export const generateDeepQuestions = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { item: string; decision: "BUY" | "WAIT" | "SKIP"; signals: string[]; count?: number }) =>
      z
        .object({
          item: itemField,
          decision: z.enum(["BUY", "WAIT", "SKIP"]),
          signals: z.array(z.string().trim().max(200)).max(10),
          count: z.number().int().min(1).max(3).optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const stopped = refuseUnsafe([data.item, ...data.signals].join("\n"));
    if (stopped) return stopped;
    const count = data.count ?? 3;
    const system = `You generate ${count} deeper follow-up Yes/Maybe/No questions to pressure-test a buying decision. These must NOT repeat the earlier questions implied by the provided signals. Probe motivation, hidden costs, opportunity cost, or emotional drivers specific to the item as named. A model kit, toy, Lego set, case, or replica is that object, not the real product it resembles.

Rules:
- Each question max 16 words, one sentence, answerable with Yes / Maybe / No.
- Tailored to the item and the tentative decision.
- Output ONLY a JSON array of ${count} strings. No prose, no markdown.`;
    const prompt = `Item: ${data.item}\nTentative decision: ${data.decision}\nAlready asked / signals: ${data.signals.join("; ")}\n\nReturn the JSON array now.`;
    const raw = await callClaude(system, prompt, 400, "deep_questions");
    if (isRateLimited(raw)) return raw;
    let parsed: unknown;
    try {
      parsed = extractJsonArray(raw);
    } catch {
      logAiFailure("deep_questions", "unparseable");
      await noteAiFallback("deep_questions", "error");
      throw new Error("Failed to parse deep questions");
    }
    let arr: string[];
    try {
      arr = z.array(z.string().min(3).max(180)).length(count).parse(parsed);
    } catch {
      logAiFailure("deep_questions", "unparseable");
      await noteAiFallback("deep_questions", "error");
      throw new Error("Failed to parse deep questions");
    }
    return { questions: arr.map((q) => q.replace(/^["']|["']$/g, "").trim()) };
  });

export const generateExplanation = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { item: string; decision: "BUY" | "WAIT" | "SKIP"; signals: string[]; deep?: boolean }) =>
      z
        .object({
          item: itemField,
          decision: z.enum(["BUY", "WAIT", "SKIP"]),
          signals: z.array(z.string().trim().max(200)).max(16),
          deep: z.boolean().optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }) => {
    const stopped = refuseUnsafe([data.item, ...data.signals].join("\n"));
    if (stopped) return stopped;
    const consistencyRule =
      "Your explanation must be consistent with and support the verdict. If verdict is BUY explain why it is a good purchase. If verdict is WAIT explain why they should wait. If verdict is SKIP explain why they should skip it. Never contradict the verdict.";
    const system = data.deep
      ? `You write a focused 2–3 sentence explanation (max 60 words) of a buying decision, citing the strongest signals. Calm, practical, non-judgmental. No preamble, no quotes, no emojis, no bullet points. ${consistencyRule}`
      : `You write ONE short sentence (max 20 words) explaining a buying decision. Tone: calm, practical, non-judgmental. No preamble, no quotes, no emojis. ${consistencyRule}`;
    const prompt = `Item: ${data.item}\nVerdict: ${data.decision}\nAll answers and signals: ${data.signals.join("; ")}\n\nWrite the explanation that supports the verdict "${data.decision}".`;
    const text = await callClaude(
      system,
      prompt,
      data.deep ? 350 : 200,
      data.deep ? "deep_explanation" : "explanation",
    );
    if (isRateLimited(text)) return text;
    const cleaned = text.replace(/^["']|["']$/g, "").trim();
    return {
      explanation: data.deep ? cleaned.slice(0, 600) : cleaned.split("\n")[0].slice(0, 240),
    };
  });

const ROUTER_SYSTEM = `You route one request for Pausa, a calm app that helps people decide about purchases and spending. Only things someone would pay for belong here: items, trips, subscriptions, gifts, services, and other spending.

Return ONLY a JSON object with these keys:
{"label":"<label>","item":"<short noun phrase>","price":<number or null>,"clarifyingQuestion":<string or null>}

label must be exactly one of:
- "blocked" — asking for help with something lethal or dangerous: weapons, threatening or stalking someone, harming others, or interfering with other people's safety or security. This wins over every other label.
- "self_harm" — the person may be in crisis or talking about hurting themselves. If both this and blocked could apply, use "self_harm".
- "out_of_scope" — not about spending money, such as a job, a relationship, or another life choice that is not a purchase.
- "invalid" — empty of meaning, profanity only, or not a real request.
- "needs_more_detail" — might be spending, but too vague to route. Set clarifyingQuestion to one short question.
- "routine_essential" — a cheap everyday restock they are likely out of, such as toothpaste or dish soap.
- "quick" — an in-the-moment, small, or urgent spend, such as something on the table at dinner.
- "standard" — one considered purchase.
- "plan" — a future, large, or multi-part spend, such as a trip, a renovation, or a wedding.
- "compare" — choosing between named options, such as one product versus another.

item is a short phrase naming what they would actually pay for, with no price and no extra sentence. A model kit, toy, Lego set, case, or replica is that object, not the real product it resembles.
price is a number only when a price is stated, otherwise null.
clarifyingQuestion is one short question only when label is "needs_more_detail", otherwise null.
Do not give advice. Do not add any text outside the JSON object.`;

export const routePrompt = createServerFn({ method: "POST" })
  .inputValidator(
    (d: { prompt: string; clarification?: string; priceHint?: number; round?: 1 | 2 }) =>
      z
        .object({
          prompt: z.string().trim().min(1).max(400),
          clarification: z.string().trim().max(400).optional(),
          priceHint: z.number().finite().nonnegative().max(10_000_000).optional(),
          round: z.union([z.literal(1), z.literal(2)]).optional(),
        })
        .parse(d),
  )
  .handler(async ({ data }): Promise<RouteResult | RateLimited> => {
    const round = data.round ?? 1;
    const combined = [data.prompt, data.clarification].filter(Boolean).join("\n");
    const priceHint = data.priceHint ?? extractPrice(combined) ?? undefined;
    const safety = localSafety(combined);
    if (safety) {
      return applyReading(
        {
          label: safety,
          item: "this",
          price: null,
          clarifyingQuestion: null,
          interpretation: null,
          ambiguity: null,
        },
        combined,
      );
    }

    const local = localClassify(combined, priceHint);
    if (local === "routine_essential") {
      return applyReading(
        {
          label: "routine_essential",
          item: shortItem(combined),
          price: priceHint ?? null,
          clarifyingQuestion: null,
          interpretation: null,
          ambiguity: null,
        },
        combined,
      );
    }
    if (local === "invalid") {
      return applyReading(
        {
          label: "invalid",
          item: shortItem(data.prompt),
          price: priceHint ?? null,
          clarifyingQuestion: null,
          interpretation: null,
          ambiguity: null,
        },
        data.prompt,
      );
    }
    if (local === "needs_more_detail") {
      if (round === 2) return fallbackRoute(combined, priceHint);
      return applyReading(
        {
          label: "needs_more_detail",
          item: shortItem(data.prompt),
          price: priceHint ?? null,
          clarifyingQuestion: DEFAULT_CLARIFYING_QUESTION,
          interpretation: null,
          ambiguity: null,
        },
        data.prompt,
      );
    }

    const userPrompt = data.clarification
      ? `Original request: ${data.prompt}\nTheir answer: ${data.clarification}\nReturn the JSON object now.`
      : `Request: ${data.prompt}\nReturn the JSON object now.`;
    const raw = await callClaude(ROUTER_SYSTEM, userPrompt, 220, "route");
    if (isRateLimited(raw)) return raw;
    if (!routeModelAccepted(raw)) await noteAiFallback("route", "error");
    return parseRouteModelOutput(raw, combined, priceHint, round);
  });
