import { createServerFn } from "@tanstack/react-start";
import { analyticsEventSchema, type AnalyticsEvent } from "./analytics-events";
import { UMAMI_SCRIPT_SRC, shouldReportToUmami, umamiWebsiteId } from "./umami";

const SITE_HOSTNAME = "askpausa.com";
const UMAMI_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function eventFields(event: AnalyticsEvent): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(event)) {
    if (key === "name" || value == null) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      fields[key] = String(value);
    }
  }
  return fields;
}

function logEvent(event: AnalyticsEvent) {
  console.info(
    JSON.stringify({
      source: "pausa.analytics",
      event: event.name,
      at: new Date().toISOString(),
      ...eventFields(event),
    }),
  );
}

async function requestHostname(): Promise<string> {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  const forwarded = getRequestHeader("x-forwarded-host");
  const host = getRequestHeader("host");
  return (forwarded || host || "").split(",")[0].trim();
}

function umamiEndpoint(): { url: string; websiteId: string } {
  const websiteId = umamiWebsiteId(process.env.UMAMI_WEBSITE_ID);
  const host = (process.env.UMAMI_HOST?.trim() || "https://gateway.umami.is").replace(/\/+$/, "");
  return { url: `${host}/api/send`, websiteId };
}

async function umamiAllowed(): Promise<boolean> {
  try {
    return shouldReportToUmami(await requestHostname(), process.env.ANALYTICS_IN_PREVIEW);
  } catch {
    return false;
  }
}

async function sendUmami(event: AnalyticsEvent) {
  if (!(await umamiAllowed())) return;
  const endpoint = umamiEndpoint();

  const fields = eventFields(event);
  const data = Object.keys(fields).length > 0 ? fields : undefined;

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

export async function emitAnalytics(event: AnalyticsEvent): Promise<void> {
  try {
    const { enforceLimit } = await import("./rate-limit.server");
    const limit = await enforceLimit("analytics");
    if (!limit.ok) return;
    logEvent(event);
    await sendUmami(event);
  } catch {
    console.error(JSON.stringify({ source: "pausa.analytics", error: "track_failed" }));
  }
}

export const umamiClientConfig = createServerFn({ method: "GET" }).handler(async () => {
  const load = await umamiAllowed();
  return {
    load,
    websiteId: umamiWebsiteId(process.env.UMAMI_WEBSITE_ID),
    scriptSrc: UMAMI_SCRIPT_SRC,
  };
});

export const trackAnalytics = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => analyticsEventSchema.parse(data))
  .handler(async ({ data }) => {
    await emitAnalytics(data);
    return { ok: true as const };
  });
