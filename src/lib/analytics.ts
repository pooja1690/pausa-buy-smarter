import { trackAnalytics } from "./analytics.functions";

/**
 * Call this when someone taps the share card.
 * Nothing in the app calls it yet — the share card is a later step.
 *
 * import { trackShare } from "@/lib/analytics"
 */
export function trackShare(): void {
  void trackAnalytics({ data: { name: "share" } }).catch(() => {});
}
