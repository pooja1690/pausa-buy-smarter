import assert from "node:assert/strict";
import { analyticsEventSchema } from "./analytics-events.ts";
import {
  ADMIN_RULES,
  AI_RULES,
  DECISION_RULES,
  DEEP_CHECK_AI_CALLS,
  FEEDBACK_RULES,
  chargeLimit,
  isRateLimited,
  rateLimitMessage,
  type Bucket,
} from "./rate-limit.ts";

function memoryStore() {
  const buckets = new Map<string, Bucket>();
  return {
    buckets,
    load: async (key: string) => buckets.get(key) ?? null,
    save: async (key: string, bucket: Bucket) => {
      buckets.set(key, bucket);
    },
  };
}

const now = Date.UTC(2026, 0, 1);

async function charge(store: ReturnType<typeof memoryStore>, key: string, at: number) {
  return chargeLimit({
    key,
    rules: AI_RULES,
    now: at,
    load: store.load,
    save: store.save,
  });
}

const minute = AI_RULES.find((rule) => rule.id === "minute");
const tenMinutes = AI_RULES.find((rule) => rule.id === "tenMinutes");
const day = AI_RULES.find((rule) => rule.id === "day");
assert.ok(minute && tenMinutes && day);
assert.equal(DEEP_CHECK_AI_CALLS, 5);
assert.equal(DECISION_RULES[0]?.limit, 20);
assert.equal(FEEDBACK_RULES[0]?.limit, 20);
assert.equal(ADMIN_RULES[0]?.limit, 5);
assert.equal(DECISION_RULES[0]?.windowMs, 60_000);
assert.ok(minute.limit >= 5 * DEEP_CHECK_AI_CALLS, "at least 5 full deep checks per minute");
assert.ok(day.limit >= 40 * DEEP_CHECK_AI_CALLS, "at least 40 full deep checks per day");

const store = memoryStore();
for (let i = 0; i < minute.limit; i++) {
  const decision = await charge(store, "alice", now);
  assert.equal(decision.ok, true, `call ${i + 1} should be allowed`);
}
const blocked = await charge(store, "alice", now);
assert.equal(blocked.ok, false);
if (!blocked.ok) {
  assert.ok(blocked.retryAfterSeconds >= 1 && blocked.retryAfterSeconds <= 60);
}

const other = await charge(store, "bob", now);
assert.equal(other.ok, true, "a different address has its own counter");

let at = now;
const bursts = Math.floor(tenMinutes.limit / minute.limit);
for (let window = 0; window < bursts; window++) {
  for (let i = 0; i < minute.limit; i++) {
    const decision = await charge(store, "carol", at);
    assert.equal(decision.ok, true, `carol window ${window} call ${i + 1}`);
  }
  at += 60_000;
}
const tenMinuteBlock = await charge(store, "carol", at);
assert.equal(tenMinuteBlock.ok, false, "the 10-minute window should stop a sustained burst");

const dayRules = [{ id: "day", limit: 2, windowMs: 86_400_000 }];
const dayStore = memoryStore();
assert.equal(
  (await chargeLimit({ key: "d", rules: dayRules, now, load: dayStore.load, save: dayStore.save }))
    .ok,
  true,
);
assert.equal(
  (
    await chargeLimit({
      key: "d",
      rules: dayRules,
      now: now + 120_000,
      load: dayStore.load,
      save: dayStore.save,
    })
  ).ok,
  true,
);
const dayBlocked = await chargeLimit({
  key: "d",
  rules: dayRules,
  now: now + 240_000,
  load: dayStore.load,
  save: dayStore.save,
});
assert.equal(dayBlocked.ok, false);

assert.match(rateLimitMessage(30), /1 minute/);
assert.match(rateLimitMessage(61), /2 minutes/);
assert.match(rateLimitMessage(3600), /1 hour/);
assert.match(rateLimitMessage(7200), /2 hours/);

assert.equal(isRateLimited({ rateLimited: true, message: "Please wait." }), true);
assert.equal(isRateLimited({ rateLimited: true, message: "" }), false);
assert.equal(isRateLimited({ questions: ["headphones"] }), false);

assert.equal(analyticsEventSchema.safeParse({ name: "verdict_started" }).success, true);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "verdict_completed",
    outcome: "WAIT",
    kind: "questions",
  }).success,
  true,
);
assert.equal(analyticsEventSchema.safeParse({ name: "share" }).success, true);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "example_chip_tap",
    text: "$400 noise-cancelling headphones",
  }).success,
  true,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "example_chip_tap",
    text: "see https://example.com",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "example_chip_tap",
    text: "<b>headphones</b>",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({
    name: "verdict_completed",
    outcome: "BUY",
    kind: "essential",
    item: "headphones",
  }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({ name: "verdict_started", item: "shoes" }).success,
  false,
);
assert.equal(
  analyticsEventSchema.safeParse({ name: "share", note: "look at this bag" }).success,
  false,
);

console.log("foundations tests passed");
