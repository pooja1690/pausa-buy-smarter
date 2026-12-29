import assert from "node:assert/strict";
import {
  isExpired,
  matchesFilter,
  sanitizeDecision,
  sanitizeFeedback,
  type StoredDecision,
} from "./decision-log.ts";

const row = sanitizeDecision({
  id: "11111111-1111-4111-8111-111111111111",
  anonId: "22222222-2222-4222-8222-222222222222",
  source: "web",
  fromExampleChip: false,
  queryText: "  $150 bike model kit  ",
  price: 150,
  routerCategory: "standard",
  interpretation: "a $150 bike model kit (a hobby build, not a real bike)",
  interpretationEdited: false,
  qa: [{ question: "Will you enjoy building this kit?", answer: "Yes" }],
  verdict: "WAIT",
  score: 3,
  reason: "A hobby kit can wait.",
});
assert.ok(row);
assert.equal(row?.queryText, "$150 bike model kit");
assert.equal(row?.feedbackRight, null);

const longFeedback = sanitizeFeedback(false, "x".repeat(400));
assert.equal(longFeedback.feedbackText?.length, 300);
assert.equal(sanitizeFeedback(true, "nope").feedbackText, null);

const stored = {
  ...row,
  feedbackRight: false,
  feedbackText: "It thought this was a real bike",
} as StoredDecision;
assert.equal(matchesFilter(stored, { thumbsDown: true, search: "model kit" }), true);
assert.equal(matchesFilter(stored, { verdict: "BUY" }), false);
assert.equal(isExpired(new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString()), true);
assert.equal(isExpired(new Date().toISOString()), false);

console.log("decision log tests passed");
