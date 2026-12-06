import { z } from "zod";

// Item names, prices, and answers are intentionally not fields here.
// A caller cannot smuggle free text into the log or the analytics provider.
export const analyticsEventSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("verdict_started") }).strict(),
  z
    .object({
      name: z.literal("verdict_completed"),
      outcome: z.enum(["BUY", "WAIT", "SKIP"]),
      kind: z.enum(["essential", "questions", "deep"]),
    })
    .strict(),
  z.object({ name: z.literal("share") }).strict(),
]);

export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;
