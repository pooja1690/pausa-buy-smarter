// Pure rate-limit math. Safe to import from client or server.
// The server wires this to memory and, when available, Cloudflare's cache.

export type LimitRule = {
  id: string;
  limit: number;
  windowMs: number;
};

export type WindowState = {
  count: number;
  resetAt: number;
};

export type Bucket = Record<string, WindowState | undefined>;

export type LimitDecision = { ok: true } | { ok: false; retryAfterSeconds: number };

export type RateLimited = {
  rateLimited: true;
  message: string;
};

/**
 * A full deep check from the website is 5 AI calls:
 * classify, questions, explanation, deep questions, deep explanation.
 * validateItem is also limited, but the site and the extension do not call it.
 * The extension only opens the site.
 *
 * Headroom: 8 deep checks per minute (above 5) and 50 per day (above 40),
 * so a few retries still fit. The 10-minute window stops a script that
 * keeps going after a couple of those bursts.
 */
export const DEEP_CHECK_AI_CALLS = 5;

export const AI_RULES: readonly LimitRule[] = [
  { id: "minute", limit: DEEP_CHECK_AI_CALLS * 8, windowMs: 60_000 },
  { id: "tenMinutes", limit: DEEP_CHECK_AI_CALLS * 24, windowMs: 10 * 60_000 },
  { id: "day", limit: DEEP_CHECK_AI_CALLS * 50, windowMs: 24 * 60 * 60_000 },
];

/** Last-resort cap for one server instance when addresses cannot be told apart. */
export const AI_ISOLATE_RULES: readonly LimitRule[] = [
  { id: "minute", limit: 400, windowMs: 60_000 },
];

export const ANALYTICS_RULES: readonly LimitRule[] = [
  { id: "minute", limit: 60, windowMs: 60_000 },
];

export const ANALYTICS_ISOLATE_RULES: readonly LimitRule[] = [
  { id: "minute", limit: 300, windowMs: 60_000 },
];

export const DECISION_RULES: readonly LimitRule[] = [{ id: "minute", limit: 20, windowMs: 60_000 }];

export const DECISION_ISOLATE_RULES: readonly LimitRule[] = [
  { id: "minute", limit: 200, windowMs: 60_000 },
];

export const FEEDBACK_RULES: readonly LimitRule[] = [{ id: "minute", limit: 20, windowMs: 60_000 }];

export const FEEDBACK_ISOLATE_RULES: readonly LimitRule[] = [
  { id: "minute", limit: 200, windowMs: 60_000 },
];

export const ADMIN_RULES: readonly LimitRule[] = [{ id: "minute", limit: 5, windowMs: 60_000 }];

export const ADMIN_ISOLATE_RULES: readonly LimitRule[] = [
  { id: "minute", limit: 30, windowMs: 60_000 },
];

export function isRateLimited(value: unknown): value is RateLimited {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    record.rateLimited === true &&
    typeof record.message === "string" &&
    record.message.length > 0 &&
    record.message.length < 400
  );
}

export function rateLimitMessage(retryAfterSeconds: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    const unit = minutes === 1 ? "minute" : "minutes";
    return `You've reached the pause limit for now. Please try again in about ${minutes} ${unit}.`;
  }
  const hours = Math.max(1, Math.ceil(seconds / 3600));
  const unit = hours === 1 ? "hour" : "hours";
  return `You've reached the pause limit for now. Please try again in about ${hours} ${unit}.`;
}

export function isBucket(value: unknown): value is Bucket {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  for (const state of Object.values(value as Record<string, unknown>)) {
    if (!state || typeof state !== "object") return false;
    const windowState = state as Record<string, unknown>;
    if (typeof windowState.count !== "number" || typeof windowState.resetAt !== "number") {
      return false;
    }
    if (!Number.isFinite(windowState.count) || !Number.isFinite(windowState.resetAt)) return false;
    if (windowState.count < 0 || windowState.count > 1_000_000) return false;
  }
  return true;
}

/**
 * Adds one hit to every window and reports whether any window is now over its limit.
 * The updated bucket is saved even when the request is rejected, so retries stay limited.
 */
export async function chargeLimit(opts: {
  key: string;
  rules: readonly LimitRule[];
  now: number;
  load: (key: string) => Promise<Bucket | null>;
  save: (key: string, bucket: Bucket, ttlSeconds: number) => Promise<void>;
}): Promise<LimitDecision> {
  const current = (await opts.load(opts.key)) ?? {};
  const next: Bucket = {};
  let limited = false;
  let retryAfterSeconds = 0;

  for (const rule of opts.rules) {
    const prev = current[rule.id];
    const fresh = !prev || prev.resetAt <= opts.now;
    const count = fresh ? 1 : prev.count + 1;
    const resetAt = fresh ? opts.now + rule.windowMs : prev.resetAt;
    next[rule.id] = { count, resetAt };
    if (count > rule.limit) {
      limited = true;
      retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((resetAt - opts.now) / 1000));
    }
  }

  const ttlSeconds = Math.max(
    1,
    ...opts.rules.map((rule) => {
      const state = next[rule.id];
      return state ? Math.ceil((state.resetAt - opts.now) / 1000) : 1;
    }),
  );

  await opts.save(opts.key, next, ttlSeconds);
  if (!limited) return { ok: true };
  return { ok: false, retryAfterSeconds: Math.max(1, retryAfterSeconds) };
}
