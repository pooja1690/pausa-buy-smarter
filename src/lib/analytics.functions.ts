import { createServerFn } from "@tanstack/react-start";
import { analyticsEventSchema, type AnalyticsEvent } from "./analytics-events";

const SITE_HOSTNAME = "askpausa.com";
const UMAMI_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function logEvent(event: AnalyticsEvent) {
  const line: Record<string, string> = {
    source: "pausa.analytics",
    event: event.name,
    at: new Date().toISOString(),
  };
  if (event.name === "verdict_started" && event.label) line.label = event.label;
  if (event.name === "example_chip_tap") line.text = event.text;
  if (event.name === "verdict_completed") {
    line.outcome = event.outcome;
    line.kind = event.kind;
    if (event.label) line.label = event.label;
  }
  console.info(JSON.stringify(line));
}

function umamiEndpoint(): { url: string; websiteId: string } | null {
  const websiteId = process.env.UMAMI_WEBSITE_ID?.trim();
  if (!websiteId) return null;
  const host = (process.env.UMAMI_HOST?.trim() || "https://gateway.umami.is").replace(/\/+$/, "");
  return { url: `${host}/api/send`, websiteId };
}

async function sendUmami(event: AnalyticsEvent) {
  const endpoint = umamiEndpoint();
  if (!endpoint) return;

  const data =
    event.name === "verdict_completed"
      ? { outcome: event.outcome, kind: event.kind, ...(event.label ? { label: event.label } : {}) }
      : event.name === "verdict_started" && event.label
        ? { label: event.label }
        : event.name === "example_chip_tap"
          ? { text: event.text }
          : undefined;

  try {
    const res = await fetch(endpoint.url, {
      method: "POST",
      signal: AbortSignal.timeout(2000),
      headers: {
        "content-type": "application/json",
        "user-agent": UMAMI_USER_AGENT,
      },
      body: JSON.stringify({
        type: "event",
        payload: {
          website: endpoint.websiteId,
          hostname: SITE_HOSTNAME,
          url: `/${event.name}`,
          title: event.name,
          name: event.name,
          language: "en-US",
          referrer: "",
          ...(data ? { data } : {}),
        },
      }),
    });
    if (!res.ok) {
      console.error(
        JSON.stringify({ source: "pausa.analytics", provider: "umami", status: res.status }),
      );
    }
  } catch {
    console.error(
      JSON.stringify({ source: "pausa.analytics", provider: "umami", error: "send_failed" }),
    );
  }
}

export const trackAnalytics = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => analyticsEventSchema.parse(data))
  .handler(async ({ data }) => {
    try {
      const { enforceLimit } = await import("./rate-limit.server");
      const limit = await enforceLimit("analytics");
      if (!limit.ok) return { ok: true as const };
      logEvent(data);
      await sendUmami(data);
    } catch {
      console.error(JSON.stringify({ source: "pausa.analytics", error: "track_failed" }));
    }
    return { ok: true as const };
  });
