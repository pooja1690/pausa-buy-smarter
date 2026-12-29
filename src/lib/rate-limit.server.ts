import "@tanstack/react-start/server-only";

import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import {
  ADMIN_ISOLATE_RULES,
  ADMIN_RULES,
  AI_ISOLATE_RULES,
  AI_RULES,
  ANALYTICS_ISOLATE_RULES,
  ANALYTICS_RULES,
  DECISION_ISOLATE_RULES,
  DECISION_RULES,
  FEEDBACK_ISOLATE_RULES,
  FEEDBACK_RULES,
  chargeLimit,
  isBucket,
  type Bucket,
  type LimitDecision,
  type LimitRule,
} from "./rate-limit";

// Workers do not share memory between isolates, so a Map only limits whichever
// isolate happens to handle the request. When caches.default exists (Cloudflare
// production), the same counters are also kept in that data center's cache,
// which every isolate there can see.
// That is still not a global lock: another data center has its own cache,
// entries can be evicted early, and two requests at the same moment can race.
// A hard global limit needs a Cloudflare rate-limiting binding, KV, or a Durable Object.

const memory = new Map<string, Bucket>();

type CacheLike = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
};

function cloudflareCache(): CacheLike | null {
  const storage = (globalThis as { caches?: { default?: CacheLike } }).caches;
  return storage?.default ?? null;
}

function cacheRequest(key: string): Request {
  return new Request(`https://rate-limit.askpausa.internal/${encodeURIComponent(key)}`);
}

function remember(key: string, bucket: Bucket) {
  memory.delete(key);
  memory.set(key, bucket);
  if (memory.size <= 5000) return;
  const now = Date.now();
  for (const [storedKey, value] of memory) {
    const live = Object.values(value).some((state) => state && state.resetAt > now);
    if (!live) memory.delete(storedKey);
  }
  while (memory.size > 4000) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}

async function chargeMemory(
  key: string,
  rules: readonly LimitRule[],
  now: number,
): Promise<LimitDecision> {
  return chargeLimit({
    key,
    rules,
    now,
    load: async (storedKey) => memory.get(storedKey) ?? null,
    save: async (storedKey, bucket) => {
      remember(storedKey, bucket);
    },
  });
}

async function chargeSharedCache(
  key: string,
  rules: readonly LimitRule[],
  now: number,
): Promise<LimitDecision | null> {
  const cache = cloudflareCache();
  if (!cache) return null;
  try {
    return await chargeLimit({
      key,
      rules,
      now,
      load: async (storedKey) => {
        const hit = await cache.match(cacheRequest(storedKey));
        if (!hit) return null;
        const data: unknown = await hit.json();
        return isBucket(data) ? data : null;
      },
      save: async (storedKey, bucket, ttlSeconds) => {
        await cache.put(
          cacheRequest(storedKey),
          new Response(JSON.stringify(bucket), {
            headers: {
              "content-type": "application/json",
              "cache-control": `public, max-age=${ttlSeconds}`,
            },
          }),
        );
      },
    });
  } catch {
    console.error(JSON.stringify({ source: "pausa.rate-limit", error: "cache_unavailable" }));
    return null;
  }
}

function normalizeIp(raw: string | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim() ?? "";
  if (!first || first.length > 64) return null;
  if (!/^[0-9a-fA-F:.]+$/.test(first)) return null;
  return first;
}

function requestIdentity(): string | null {
  const fromCloudflare = normalizeIp(getRequestHeader("cf-connecting-ip"));
  if (fromCloudflare) return `cf:${fromCloudflare}`;
  const fromSocket = normalizeIp(getRequestIP() ?? undefined);
  if (fromSocket) return `ip:${fromSocket}`;
  return null;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function clientKey(scope: string): Promise<string | null> {
  try {
    const identity = requestIdentity();
    if (!identity) return null;
    return `${scope}:${await sha256(identity)}`;
  } catch {
    console.error(JSON.stringify({ source: "pausa.rate-limit", error: "identity_unavailable" }));
    return null;
  }
}

function worst(decisions: LimitDecision[]): LimitDecision {
  const blocked = decisions.filter((decision) => !decision.ok);
  if (blocked.length === 0) return { ok: true };
  return {
    ok: false,
    retryAfterSeconds: Math.max(...blocked.map((decision) => decision.retryAfterSeconds)),
  };
}

export async function enforceLimit(
  scope: "ai" | "analytics" | "decision" | "feedback" | "admin",
): Promise<LimitDecision> {
  const now = Date.now();
  const rules =
    scope === "ai"
      ? AI_RULES
      : scope === "analytics"
        ? ANALYTICS_RULES
        : scope === "admin"
          ? ADMIN_RULES
          : scope === "feedback"
            ? FEEDBACK_RULES
            : DECISION_RULES;
  const isolateRules =
    scope === "ai"
      ? AI_ISOLATE_RULES
      : scope === "analytics"
        ? ANALYTICS_ISOLATE_RULES
        : scope === "admin"
          ? ADMIN_ISOLATE_RULES
          : scope === "feedback"
            ? FEEDBACK_ISOLATE_RULES
            : DECISION_ISOLATE_RULES;
  const decisions: LimitDecision[] = [];

  const key = await clientKey(scope);
  if (key) {
    decisions.push(await chargeMemory(key, rules, now));
    const shared = await chargeSharedCache(key, rules, now);
    if (shared) decisions.push(shared);
  } else {
    console.error(JSON.stringify({ source: "pausa.rate-limit", error: "no_client_address" }));
  }

  decisions.push(await chargeMemory(`isolate:${scope}`, isolateRules, now));
  return worst(decisions);
}
