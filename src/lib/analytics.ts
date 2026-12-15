import { trackAnalytics } from "./analytics.functions";
import type { AnalyticsEvent } from "./analytics-events";

const SOURCE_KEY = "pausa.source";

export function rememberAnalyticsSource(source: "web" | "extension") {
  try {
    sessionStorage.setItem(SOURCE_KEY, source);
  } catch {
    /* private mode */
  }
}

export function analyticsSource(): "web" | "extension" {
  try {
    return sessionStorage.getItem(SOURCE_KEY) === "extension" ? "extension" : "web";
  } catch {
    return "web";
  }
}

export function track(event: AnalyticsEvent): void {
  const source = event.source ?? analyticsSource();
  void trackAnalytics({ data: { ...event, source } }).catch(() => {});
}

/**
 * Call this when someone taps the share card.
 * Nothing in the app calls it yet — the share card is a later step.
 *
 * import { trackShare } from "@/lib/analytics"
 */
export function trackShare(): void {
  track({ name: "share" });
}
