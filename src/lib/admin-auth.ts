import { createHash, timingSafeEqual } from "node:crypto";

export function adminPasswordGate(
  given: string,
  expected: string | undefined,
): "ok" | "unset" | "wrong" {
  if (!expected?.trim()) return "unset";
  const actual = createHash("sha256").update(given, "utf8").digest();
  const wanted = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(actual, wanted) ? "ok" : "wrong";
}
