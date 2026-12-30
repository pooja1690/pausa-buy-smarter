import { z } from "zod";
import { ROUTE_LABELS } from "./route.ts";
import { isAllowedExampleText } from "./trending-examples.ts";

// Payloads are categories, counts, booleans, and indexes.
// The only words allowed are example-chip text we wrote ourselves.
// A caller cannot add the item, the answers, or the feedback.

const sourceField = z.enum(["web", "extension"]).optional();
const verdictField = z.enum(["BUY", "WAIT", "SKIP"]);
const routeCategoryField = z.enum(ROUTE_LABELS);
const ambiguityCategoryField = z.enum(["kit", "lego", "toy", "accessory", "replica"]);
const countField = z.number().int().min(0).max(20);
const secondsField = z.number().int().min(0).max(86_400);

export const ANALYTICS_EVENT_NAMES = [
  "verdict_started",
  "verdict_completed",
  "share",
  "example_chip_tap",
  "front_door_submit",
  "blocked_shown",
  "self_harm_shown",
  "out_of_scope_shown",
  "needs_more_detail_shown",
  "ambiguity_shown",
  "ambiguity_choice",
  "interpretation_edit",
  "price_edit",
  "question_answered",
  "questions_abandoned",
  "verdict_shown",
  "go_deeper_tap",
  "deeper_verdict_shown",
  "feedback_yes",
  "feedback_no",
  "feedback_text_submitted",
  "history_open",
  "history_item_open",
  "privacy_open",
  "ai_fallback",
  "rate_limited_shown",
  "page_unreadable_shown",
] as const;

export const analyticsEventSchema = z.discriminatedUnion("name", [
  z
    .object({
      name: z.literal("verdict_started"),
      label: routeCategoryField.optional(),
      source: sourceField,
    })
    .strict(),
  z
    .object({
      name: z.literal("verdict_completed"),
      outcome: verdictField,
      kind: z.enum(["essential", "questions", "deep"]),
      label: routeCategoryField.optional(),
      source: sourceField,
    })
    .strict(),
  z.object({ name: z.literal("share"), source: sourceField }).strict(),
  z
    .object({
      name: z.literal("example_chip_tap"),
      text: z.string().refine((text) => isAllowedExampleText(text)),
      source: sourceField,
    })
    .strict(),
  z
    .object({
      name: z.literal("front_door_submit"),
      category: routeCategoryField,
      has_price: z.boolean(),
      from_example_chip: z.boolean(),
      source: sourceField,
    })
    .strict(),
  z.object({ name: z.literal("blocked_shown"), source: sourceField }).strict(),
  z.object({ name: z.literal("self_harm_shown"), source: sourceField }).strict(),
  z.object({ name: z.literal("out_of_scope_shown"), source: sourceField }).strict(),
  z.object({ name: z.literal("needs_more_detail_shown"), source: sourceField }).strict(),
  z
    .object({
      name: z.literal("ambiguity_shown"),
      category: ambiguityCategoryField,
      source: sourceField,
    })
    .strict(),
  z
    .object({
      name: z.literal("ambiguity_choice"),
      choice_index: z.number().int().min(0).max(2),
      source: sourceField,
    })
    .strict(),
  z.object({ name: z.literal("interpretation_edit"), source: sourceField }).strict(),
  z.object({ name: z.literal("price_edit"), source: sourceField }).strict(),
  z
    .object({
      name: z.literal("question_answered"),
      index: countField,
      total: countField,
      source: sourceField,
    })
    .strict(),
  z
    .object({
      name: z.literal("questions_abandoned"),
      last_index: countField,
      total: countField,
      source: sourceField,
    })
    .strict(),
  z
    .object({
      name: z.literal("verdict_shown"),
      verdict: verdictField,
      category: routeCategoryField,
      question_count: countField,
      seconds_to_verdict: secondsField,
      materials_found: z.boolean().optional(),
      synthetic_share_bucket: z.enum(["none", "low", "mid", "high"]).optional(),
      source: sourceField,
    })
    .strict(),
  z.object({ name: z.literal("go_deeper_tap"), source: sourceField }).strict(),
  z
    .object({
      name: z.literal("deeper_verdict_shown"),
      verdict: verdictField,
      changed: z.boolean(),
      source: sourceField,
    })
    .strict(),
  z
    .object({ name: z.literal("feedback_yes"), verdict: verdictField, source: sourceField })
    .strict(),
  z.object({ name: z.literal("feedback_no"), verdict: verdictField, source: sourceField }).strict(),
  z
    .object({
      name: z.literal("feedback_text_submitted"),
      verdict: verdictField,
      source: sourceField,
    })
    .strict(),
  z.object({ name: z.literal("history_open"), source: sourceField }).strict(),
  z.object({ name: z.literal("history_item_open"), source: sourceField }).strict(),
  z.object({ name: z.literal("privacy_open"), source: sourceField }).strict(),
  z
    .object({
      name: z.literal("ai_fallback"),
      step: z.enum(["questions", "explanation", "router"]),
      reason: z.enum(["timeout", "error", "rate_limited", "missing_key"]),
      source: sourceField,
    })
    .strict(),
  z.object({ name: z.literal("rate_limited_shown"), source: sourceField }).strict(),
  z.object({ name: z.literal("page_unreadable_shown"), source: sourceField }).strict(),
]);

export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;
export type AnalyticsEventName = (typeof ANALYTICS_EVENT_NAMES)[number];
