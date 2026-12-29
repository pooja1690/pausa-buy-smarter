export const UMAMI_WEBSITE_ID_DEFAULT = "8b024d7a-f02c-4fee-b57e-b20b9f362312";
export const UMAMI_SCRIPT_SRC = "https://cloud.umami.is/script.js";

const LIVE_HOSTS = new Set(["askpausa.com", "www.askpausa.com"]);

export function umamiWebsiteId(override?: string | null): string {
  const custom = override?.trim();
  return custom || UMAMI_WEBSITE_ID_DEFAULT;
}

export function shouldReportToUmami(hostname: string, previewFlag?: string | null): boolean {
  if (previewFlag?.trim() === "true") return true;
  const host = hostname.trim().toLowerCase().split(",")[0].trim().split(":")[0];
  return LIVE_HOSTS.has(host);
}
