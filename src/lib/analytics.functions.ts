import { createServerFn } from "@tanstack/react-start";
import { analyticsEventSchema } from "./analytics-events";

export const umamiClientConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { readUmamiClientConfig } = await import("./analytics.server");
  return readUmamiClientConfig();
});

export const trackAnalytics = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => analyticsEventSchema.parse(data))
  .handler(async ({ data }) => {
    const { emitAnalytics } = await import("./analytics.server");
    await emitAnalytics(data);
    return { ok: true as const };
  });
