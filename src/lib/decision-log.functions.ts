import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const decisionInput = z.object({
  id: z.string().trim().max(80),
  anonId: z.string().trim().max(80),
  source: z.enum(["web", "extension"]),
  fromExampleChip: z.boolean(),
  queryText: z.string().max(800),
  price: z.number().finite().nullable(),
  routerCategory: z.string().max(80).nullable(),
  interpretation: z.string().max(600).nullable(),
  interpretationEdited: z.boolean(),
  qa: z.array(z.object({ question: z.string().max(400), answer: z.string().max(40) })).max(20),
  verdict: z.enum(["BUY", "WAIT", "SKIP"]),
  score: z.number().finite().nullable(),
  reason: z.string().max(1200).nullable(),
});

const feedbackInput = z.object({
  id: z.string().trim().max(80),
  anonId: z.string().trim().max(80),
  right: z.boolean(),
  text: z.string().max(600).nullable(),
});

const listInput = z.object({
  password: z.string().max(200),
  verdict: z.enum(["BUY", "WAIT", "SKIP"]).nullable().optional(),
  thumbsDown: z.boolean().optional(),
  category: z.string().max(40).nullable().optional(),
  search: z.string().max(80).nullable().optional(),
});

export const saveDecision = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => decisionInput.parse(data))
  .handler(async ({ data }) => {
    const { saveDecisionRecord } = await import("./decision-log.server");
    return saveDecisionRecord(data);
  });

export const saveDecisionFeedback = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => feedbackInput.parse(data))
  .handler(async ({ data }) => {
    const { saveFeedbackRecord } = await import("./decision-log.server");
    return saveFeedbackRecord(data);
  });

export const listDecisions = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => listInput.parse(data))
  .handler(async ({ data }) => {
    const { listDecisionRecords } = await import("./decision-log.server");
    return listDecisionRecords(data);
  });
