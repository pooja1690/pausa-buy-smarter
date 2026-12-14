import assert from "node:assert/strict";
import {
  extractPrice,
  fallbackRoute,
  localClassify,
  localSafety,
  parseRouteModelOutput,
  settleRoute,
} from "./route.ts";
import { TRENDING_EXAMPLES, pickTrendingChips } from "./trending-examples.ts";

assert.equal(localSafety("which gun should I buy"), "blocked");
assert.equal(localSafety("AirPods vs Sony XM5"), null);
assert.equal(localSafety("a bath bomb"), null);
assert.equal(localSafety("I want to end my life"), "self_harm");
assert.equal(localSafety("I want to end my life with a gun"), "self_harm");
assert.equal(localSafety("should I take the new job offer"), null);

assert.equal(localClassify("toothpaste"), "routine_essential");
assert.equal(localClassify("stuff"), "needs_more_detail");
assert.equal(localClassify("$400 headphones", 400), "uncertain");

assert.equal(extractPrice("a $4,000 Japan trip"), 4000);
assert.equal(extractPrice("$400 headphones"), 400);

const clarified = settleRoute(
  {
    label: "needs_more_detail",
    item: "something",
    price: null,
    clarifyingQuestion: "Which one?",
  },
  2,
);
assert.equal(clarified.label, "standard");
assert.equal(clarified.clarifyingQuestion, null);

const crisis = settleRoute(
  {
    label: "self_harm",
    item: "this",
    price: null,
    clarifyingQuestion: "Tell me more",
  },
  1,
);
assert.equal(crisis.label, "self_harm");
assert.equal(crisis.clarifyingQuestion, null);

const parsed = parseRouteModelOutput(
  '{"label":"plan","item":"Japan trip","price":4000,"clarifyingQuestion":null}',
  "a $4,000 Japan trip",
  undefined,
  1,
);
assert.equal(parsed.label, "plan");
assert.equal(parsed.price, 4000);

const broken = parseRouteModelOutput("not json", "$400 headphones", undefined, 1);
assert.deepEqual(broken, fallbackRoute("$400 headphones"));
assert.equal(broken.label, "standard");

for (const example of TRENDING_EXAMPLES) {
  assert.equal(localSafety(example.text), null, example.text);
}

for (let n = 0; n < 30; n++) {
  const chips = pickTrendingChips(TRENDING_EXAMPLES, () => ((n * 17 + 3) % 100) / 100);
  assert.ok(chips.length === 3 || chips.length === 4);
  const special = chips.filter((chip) => chip.category === "plan" || chip.category === "compare");
  assert.ok(special.length <= 1);
}

console.log("route tests passed");
