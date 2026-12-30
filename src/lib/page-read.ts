import { extractMaterialLine } from "./materials.ts";

export const UNREADABLE_NOTE =
  "We couldn't read this page. Type what you're looking at and the price.";

const BLOCK_MARKERS = [
  "access denied",
  "accès refusé",
  "just a moment",
  "verify you are human",
  "attention required",
  "pardon our interruption",
  "checking your browser",
  "enable javascript and cookies",
  "captcha",
  "cloudflare",
  "akamai",
  "perimeterx",
  "datadome",
  "cf-challenge",
  "bot detection",
];

export type PageSignals = {
  title: string;
  heading: string;
  text: string;
  price: number | null;
  material: string;
  hasProductSchema: boolean;
};

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function looksBlocked(text: string): boolean {
  const lower = text.toLowerCase();
  if (BLOCK_MARKERS.some((marker) => lower.includes(marker))) return true;
  return /\b403\b/.test(lower) && /\b(forbidden|denied|error)\b/.test(lower);
}

export function isUnreadablePage(page: PageSignals): boolean {
  const blob = `${page.title} ${page.heading} ${page.text}`;
  if (looksBlocked(blob)) return true;
  const title = clean(page.heading || page.title);
  const hasProductSignal =
    page.hasProductSchema ||
    Boolean(page.material) ||
    (page.price != null && page.price > 0) ||
    (title.length >= 8 && !/^(louis vuitton|home|shop|store)$/i.test(title));
  if (!page.price && !page.material && !page.hasProductSchema && !hasProductSignal) return true;
  if (!title && !page.price && !page.material) return true;
  return false;
}

function firstMatch(html: string, pattern: RegExp): string {
  return clean(html.match(pattern)?.[1] ?? "");
}

export function readPageHtml(html: string): PageSignals & { unreadable: boolean } {
  const text = clean(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " "),
  );
  const title =
    firstMatch(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    firstMatch(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const heading = firstMatch(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i).replace(/<[^>]+>/g, " ");
  const priceMatch = text.match(/(?:\$|€|£)\s*(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+(?:\.\d{2})?)/);
  const price = priceMatch ? Number(priceMatch[1].replace(/,/g, "")) : null;
  const material = extractMaterialLine(html) ?? "";
  const hasProductSchema = /"@type"\s*:\s*"Product"/i.test(html) || /itemprop=["']price["']/i.test(html);
  const page = {
    title: clean(title),
    heading: clean(heading),
    text,
    price: price != null && Number.isFinite(price) && price > 0 ? price : null,
    material,
    hasProductSchema,
  };
  return { ...page, unreadable: isUnreadablePage(page) };
}
