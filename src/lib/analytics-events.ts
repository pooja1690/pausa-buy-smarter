import { z } from "zod";
import { ROUTE_LABELS } from "./route.ts";
import { TRENDING_EXAMPLE_TEXTS } from "./trending-examples.ts";

// Item names, prices, and answers are intentionally not fields here.
// A caller cannot smuggle free text into the log or the analytics provider.
const routeLabelField = z.enum(ROUTE_LABELS).optional();

export const analyticsEventSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("verdict_started"), label: routeLabelField }).strict(),
  z
    .object({
      name: z.literal("verdict_completed"),
      outcome: z.enum(["BUY", "WAIT", "SKIP"]),
      kind: z.enum(["essential", "questions", "deep"]),
      label: routeLabelField,
    })
    .strict(),
  z.object({ name: z.literal("share") }).strict(),
  z
    .object({
      name: z.literal("example_chip_tap"),
      text: z
        .string()
        .refine((text) => (TRENDING_EXAMPLE_TEXTS as readonly string[]).includes(text)),
    })
    .strict(),
]);

export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;
