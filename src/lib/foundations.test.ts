import assert from "node:assert/strict";
import { analyticsEventSchema } from "./analytics-events.ts";
import {
  AI_RULES,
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

const store = memoryStore();
for (let i = 0; i < 12; i++) {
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
for (let window = 0; window < 3; window++) {
  for (let i = 0; i < 12; i++) {
    const decision = await charge(store, "carol", at);
    assert.equal(decision.ok, true, `carol window ${window} call ${i + 1}`);
  }
  at += 60_000;
}
const tenMinuteBlock = await charge(store, "carol", at);
assert.equal(tenMinuteBlock.ok, false, "36 calls in 10 minutes should block the next one");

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
