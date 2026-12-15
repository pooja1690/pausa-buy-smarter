import assert from "node:assert/strict";
import {
  detectAmbiguity,
  interpretationLine,
  questionsForReading,
  tailoredQuestions,
} from "./interpret.ts";

const kit = detectAmbiguity("$150 bike model kit");
assert.ok(kit);
assert.equal(kit.choices[0].label, "A hobby model kit");
assert.equal(kit.choices[0].kind, "kit");
assert.equal(kit.choices[0].note, "a hobby build, not a real bike");
assert.equal(kit.choices[1].label, "A real bike");
assert.equal(
  interpretationLine(kit.choices[0].item, 150, kit.choices[0].note),
  "a $150 bike model kit (a hobby build, not a real bike)",
);

const phoneCase = detectAmbiguity("iPhone case");
assert.ok(phoneCase);
assert.equal(phoneCase.choices[0].kind, "accessory");
assert.equal(phoneCase.choices[0].label, "A case or accessory");
assert.equal(phoneCase.choices[0].note, "a case, not the iPhone");
assert.equal(phoneCase.choices[1].label, "The iPhone itself");

const toy = detectAmbiguity("toy car");
assert.ok(toy);
assert.equal(toy.choices[0].kind, "toy");
assert.equal(toy.choices[0].note, "a toy, not a real car");
assert.equal(toy.choices[1].label, "A real car");

const lego = detectAmbiguity("Lego Ferrari");
assert.ok(lego);
assert.equal(lego.choices[0].kind, "lego");
assert.equal(lego.choices[0].note, "a Lego set, not a real Ferrari");
assert.equal(lego.choices[1].label, "A real Ferrari");

assert.equal(detectAmbiguity("Sony XM5"), null);
assert.equal(detectAmbiguity("iPhone 16"), null);
assert.equal(detectAmbiguity("PS5"), null);
assert.equal(detectAmbiguity("headphones"), null);
assert.equal(detectAmbiguity("a bike for commuting"), null);
assert.equal(detectAmbiguity("first aid kit"), null);

const hobby = tailoredQuestions("kit");
assert.ok(hobby);
assert.equal(hobby.length, 4);
assert.equal(
  hobby.some((question) => /commut|bicycle|ride to work/i.test(question)),
  false,
);

const misread = questionsForReading("kit", [
  "Will you use this bicycle to commute?",
  "Do you already own a bike?",
  "Is the price comfortable?",
  "Would you still want this tomorrow?",
]);
assert.deepEqual(misread, hobby);

assert.deepEqual(questionsForReading("plain", ["Will you use this often?"]), [
  "Will you use this often?",
]);

console.log("interpret tests passed");
