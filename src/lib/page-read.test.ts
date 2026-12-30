import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isUnreadablePage, readPageHtml, UNREADABLE_NOTE } from "./page-read.ts";

const denied = readPageHtml(
  readFileSync(new URL("./fixtures/lv-access-denied.html", import.meta.url), "utf8"),
);
assert.equal(denied.unreadable, true);
assert.match(denied.heading, /Access denied/);

const challenge = readPageHtml(
  readFileSync(new URL("./fixtures/cloudflare-challenge.html", import.meta.url), "utf8"),
);
assert.equal(challenge.unreadable, true);

const product = readPageHtml(
  readFileSync(new URL("./fixtures/normal-product.html", import.meta.url), "utf8"),
);
assert.equal(product.unreadable, false);
assert.equal(product.title, "Kith for Needles Butterfly Lewis Sweater");
assert.equal(product.price, 295);
assert.equal(product.material, "38% Nylon / 25% Polyester / 20% Wool / 15% Mohair / 2% Spandex");

assert.equal(
  isUnreadablePage({
    title: "",
    heading: "",
    text: "",
    price: null,
    material: "",
    hasProductSchema: false,
  }),
  true,
);
assert.match(UNREADABLE_NOTE, /couldn't read this page/);

const extension = readFileSync(new URL("../../extension/popup.js", import.meta.url), "utf8");
assert.match(extension, /access denied/);
assert.match(extension, /just a moment/);
assert.match(extension, /verify you are human/);
assert.match(extension, /unreadable/);

console.log("page read tests passed");
