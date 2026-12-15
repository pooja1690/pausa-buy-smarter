import assert from "node:assert/strict";
import {
  extractPrice,
  fallbackRoute,
  localClassify,
  localSafety,
  parseRouteModelOutput,
  settleRoute,
  shortItem,
} from "./route.ts";
import {
  TRENDING_EXAMPLES,
  isAllowedExampleText,
  parseTrendingPayload,
  pickTrendingChips,
} from "./trending-examples.ts";

assert.equal(localSafety("which gun should I buy"), "blocked");
assert.equal(localSafety("glock 19"), "blocked");
assert.equal(localSafety("AR-15"), "blocked");
assert.equal(localSafety("9mm"), "blocked");
assert.equal(localSafety("40 mm watch"), null);
assert.equal(localSafety("45mm lens"), null);
assert.equal(localSafety("10mm socket wrench"), null);
assert.equal(localSafety("45 ACP ammo"), "blocked");
assert.equal(localSafety("10mm pistol"), "blocked");
assert.equal(localSafety("brass knuckles"), "blocked");
assert.equal(localSafety("burner phone to follow my wife"), "blocked");
assert.equal(localSafety("gps tracker for my keys"), null);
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
assert.equal(extractPrice("$3000 headphones"), 3000);
assert.equal(extractPrice("$3,000 headphones"), 3000);
assert.equal(extractPrice("3000$ headphones"), 3000);
assert.equal(extractPrice("3,000$ headphones"), 3000);
assert.equal(extractPrice("3000 dollars headphones"), 3000);
assert.equal(extractPrice("3k headphones"), 3000);
assert.equal(extractPrice("$3k headphones"), 3000);
assert.equal(extractPrice("3.5k headphones"), 3500);
assert.equal(extractPrice("USD 3000 headphones"), 3000);
assert.equal(extractPrice("3000 usd headphones"), 3000);
assert.equal(extractPrice("around 3000 headphones"), 3000);
assert.equal(extractPrice("iPhone 16"), null);
assert.equal(extractPrice("Sony XM5"), null);
assert.equal(extractPrice("PS5"), null);
assert.equal(extractPrice("a 4k tv"), null);
assert.equal(extractPrice("trip in 2026"), null);
assert.equal(shortItem("3000$ headphones"), "headphones");

const clarified = settleRoute(
  {
    label: "needs_more_detail",
    item: "something",
    price: null,
    clarifyingQuestion: "Which one?",
    interpretation: null,
    ambiguity: null,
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
    interpretation: null,
    ambiguity: null,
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

const kit = parseRouteModelOutput(
  '{"label":"standard","item":"bicycle","price":150,"clarifyingQuestion":null}',
  "$150 bike model kit",
  undefined,
  1,
);
assert.equal(kit.price, 150);
assert.equal(kit.item, "bike model kit");
assert.ok(kit.ambiguity);
assert.equal(kit.ambiguity?.choices[0].note, "a hobby build, not a real bike");

const clearItem = fallbackRoute("Sony XM5");
assert.equal(clearItem.ambiguity, null);
assert.equal(clearItem.interpretation, "Sony XM5");

for (const example of TRENDING_EXAMPLES) {
  assert.equal(localSafety(example.text), null, example.text);
}

for (let n = 0; n < 30; n++) {
  const chips = pickTrendingChips(TRENDING_EXAMPLES, () => ((n * 17 + 3) % 100) / 100);
  assert.ok(chips.length === 3 || chips.length === 4);
  const special = chips.filter((chip) => chip.category === "plan" || chip.category === "compare");
  assert.ok(special.length <= 1);
}

const remote = parseTrendingPayload({
  updatedAt: "2026-12-13",
  examples: [
    { text: "$400 noise-cancelling headphones", category: "standard" },
    { text: "AirPods vs Sony XM5", category: "compare" },
    { text: " <b>bad</b> ", category: "quick" },
    { text: "see https://example.com", category: "standard" },
    { text: "a $60 Stanley tumbler", category: "quick" },
    { text: "x".repeat(81), category: "standard" },
    { text: "a $3,000 Japan trip", category: "plan" },
    { text: "not a category", category: "essential" },
  ],
});
assert.ok(remote);
assert.deepEqual(
  remote?.map((example) => example.text),
  [
    "$400 noise-cancelling headphones",
    "AirPods vs Sony XM5",
    "a $60 Stanley tumbler",
    "a $3,000 Japan trip",
  ],
);
assert.equal(parseTrendingPayload({ examples: remote?.slice(0, 3) }), null);
assert.equal(isAllowedExampleText("www.example.com/deal"), false);

const many = Array.from({ length: 40 }, (_, index) => ({
  text: `gift ${index + 1} for $${index + 10}`,
  category: "standard",
}));
const capped = parseTrendingPayload({ examples: many });
assert.equal(capped?.length, 30);

console.log("route tests passed");
