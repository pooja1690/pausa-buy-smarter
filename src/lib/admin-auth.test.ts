import assert from "node:assert/strict";
import { adminPasswordGate } from "./admin-auth.ts";

assert.equal(adminPasswordGate("secret", undefined), "unset");
assert.equal(adminPasswordGate("secret", ""), "unset");
assert.equal(adminPasswordGate("secret", "   "), "unset");
assert.equal(adminPasswordGate("secret", "secret"), "ok");
assert.equal(adminPasswordGate("nope", "secret"), "wrong");
assert.equal(adminPasswordGate("secret", "secret-longer"), "wrong");
assert.equal(adminPasswordGate("Secret", "secret"), "wrong");

console.log("admin auth tests passed");
