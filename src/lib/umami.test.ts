import assert from "node:assert/strict";
import { UMAMI_WEBSITE_ID_DEFAULT, shouldReportToUmami, umamiWebsiteId } from "./umami.ts";

assert.equal(umamiWebsiteId(undefined), UMAMI_WEBSITE_ID_DEFAULT);
assert.equal(umamiWebsiteId("  "), UMAMI_WEBSITE_ID_DEFAULT);
assert.equal(umamiWebsiteId("override-id"), "override-id");

assert.equal(shouldReportToUmami("askpausa.com"), true);
assert.equal(shouldReportToUmami("www.askpausa.com"), true);
assert.equal(shouldReportToUmami("AskPausa.com:443"), true);
assert.equal(shouldReportToUmami("localhost"), false);
assert.equal(shouldReportToUmami("127.0.0.1:8080"), false);
assert.equal(shouldReportToUmami("preview.lovable.app"), false);
assert.equal(shouldReportToUmami("id-preview.lovable.app"), false);
assert.equal(shouldReportToUmami(""), false);
assert.equal(shouldReportToUmami("localhost", "true"), true);
assert.equal(shouldReportToUmami("preview.lovable.app", " true "), true);
assert.equal(shouldReportToUmami("localhost", "false"), false);

console.log("umami tests passed");
