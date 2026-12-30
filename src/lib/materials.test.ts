import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  extractMaterialLine,
  marketingNote,
  materialsExplanation,
  nudgeForMaterials,
  parseComposition,
  weaveQuestions,
} from "./materials.ts";

const butterflyHtml = readFileSync(new URL("./fixtures/kith-butterfly.html", import.meta.url), "utf8");
const checkHtml = readFileSync(new URL("./fixtures/kith-check.html", import.meta.url), "utf8");

const butterflyLine = extractMaterialLine(butterflyHtml);
assert.equal(
  butterflyLine,
  "38% Nylon / 25% Polyester / 20% Wool / 15% Mohair / 2% Spandex",
);
const butterfly = parseComposition(butterflyLine ?? "");
assert.ok(butterfly);
assert.equal(butterfly?.synthetic, 65);
assert.equal(butterfly?.natural, 35);
assert.equal(butterfly?.semi, 0);
assert.equal(
  marketingNote("Kith for Needles Butterfly Lewis Sweater. Brushed mohair knit", butterfly!),
  "Marketed as mohair, but only 15% mohair and 65% synthetic.",
);
assert.equal(nudgeForMaterials("BUY", butterfly, 295), "WAIT");

const checkLine = extractMaterialLine(checkHtml);
const check = parseComposition(checkLine ?? "");
assert.equal(check?.synthetic, 88);
assert.equal(check?.natural, 12);

const cotton = parseComposition("Material: 100% Cotton");
assert.equal(cotton?.natural, 100);
assert.equal(cotton?.synthetic, 0);
assert.equal(nudgeForMaterials("WAIT", cotton, 28), "BUY");
assert.equal(nudgeForMaterials("BUY", cotton, 28), "BUY");

const viscose = parseComposition("70% Viscose / 30% Cotton");
assert.equal(viscose?.semi, 70);
assert.equal(viscose?.natural, 30);
assert.equal(viscose?.synthetic, 0);
assert.match(viscose?.summary ?? "", /semi-synthetic/);
assert.equal(nudgeForMaterials("BUY", viscose, 295), "BUY");

assert.equal(nudgeForMaterials("BUY", null, 295), "BUY");
assert.equal(parseComposition("Sony XM5"), null);

const woven = weaveQuestions(
  ["Will you use this often?", "Do you already have something similar?", "Would you still want this tomorrow?", "Is the price comfortable right now?"],
  "Kith for Needles Butterfly Lewis Sweater",
  butterfly,
  295,
);
assert.equal(woven[0], "This sweater is 65% synthetic. Would you still pay $295?");
assert.equal(woven[1], "Would you pay $295 if it had no logo?");
assert.equal(woven.length, 4);

const lvHtml = readFileSync(
  new URL("./fixtures/lv-monogram-surplus-pullover.html", import.meta.url),
  "utf8",
);
const lvLine = extractMaterialLine(lvHtml);
assert.equal(lvLine, "90% wool / 10% cashmere");
const lv = parseComposition(lvLine ?? "");
assert.equal(lv?.natural, 100);
assert.equal(lv?.synthetic, 0);
assert.equal(lv?.semi, 0);
assert.equal(materialsExplanation(lv!, null), "90% wool, 10% cashmere. 100% natural.");
assert.equal(
  marketingNote(
    "Monogram Surplus Pullover. This soft wool-cashmere blend pullover",
    lv!,
  ),
  null,
);
assert.equal(extractMaterialLine("<details><summary>Product details</summary><p>Composition: 90% wool 10% cashmere</p></details>"), "90% wool / 10% cashmere");
assert.equal(extractMaterialLine("100% wool"), "100% wool");
assert.equal(extractMaterialLine("Save 20% off today"), null);

console.log("materials tests passed");
