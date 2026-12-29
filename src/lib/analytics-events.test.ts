import assert from "node:assert/strict";
import { z } from "zod";
import { ANALYTICS_EVENT_NAMES, analyticsEventSchema } from "./analytics-events.ts";

const FREE_TEXT_KEYS = [
  "item",
  "query",
  "query_text",
  "answer",
  "answers",
  "feedback",
  "feedback_text",
  "prompt",
  "note",
  "explanation",
  "interpretation",
  "text_body",
];

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodOptional) return unwrap(schema.unwrap());
  if (schema instanceof z.ZodEffects) return unwrap(schema.innerType());
  return schema;
}

assert.ok(analyticsEventSchema instanceof z.ZodDiscriminatedUnion);
const names = analyticsEventSchema.options.map((option) => {
  const nameField = option.shape.name;
  assert.ok(nameField instanceof z.ZodLiteral);
  return String(nameField.value);
});
assert.deepEqual([...names].sort(), [...ANALYTICS_EVENT_NAMES].sort());

for (const option of analyticsEventSchema.options) {
  const eventName = String((option.shape.name as z.ZodLiteral<string>).value);
  for (const [key, field] of Object.entries(option.shape)) {
    assert.equal(FREE_TEXT_KEYS.includes(key), false, `${eventName}.${key}`);
    const inner = unwrap(field);
    if (inner instanceof z.ZodString) {
      assert.equal(eventName, "example_chip_tap");
      assert.equal(key, "text");
    }
  }
}

for (const name of ANALYTICS_EVENT_NAMES) {
  assert.equal(
    analyticsEventSchema.safeParse({
      name,
      item: "bike model kit",
      query: "what I typed",
      answer: "Yes",
      feedback_text: "you got the bike wrong",
    }).success,
    false,
    name,
  );
}

assert.equal(
  analyticsEventSchema.safeParse({
    name: "example_chip_tap",
    text: "see https://example.com",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "question_answered",
    index: 0,
    total: 4,
    text: "Will you use this often?",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "feedback_text_submitted",
    verdict: "WAIT",
    text: "you thought it was a real bike",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "ai_fallback",
    step: "router",
    reason: "the model was slow",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "front_door_submit",
    category: "standard",
    has_price: true,
    from_example_chip: false,
    source: "extension",
  }).success,
  true,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "verdict_shown",
    verdict: "SKIP",
    category: "quick",
    question_count: 4,
    seconds_to_verdict: 12,
    source: "web",
  }).success,
  true,
);

console.log("analytics event tests passed");
