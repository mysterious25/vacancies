import * as cheerio from "cheerio";
import type { Vacancy } from "./types";

/** Splits DOU_SEARCH ("React, graphic designer") into individual queries. */
export function parseSearches(value: string): string[] {
  const searches = value.split(",").map((item) => item.trim()).filter(Boolean);
  return [...new Set(searches)];
}

export function douFeedUrl(search: string): string {
  const url = new URL("https://jobs.dou.ua/vacancies/feeds/");
  url.searchParams.set("search", search);
  url.searchParams.set("descr", "1");
  return url.toString();
}

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

export const UA_MONTHS = [
  "січня",
  "лютого",
  "березня",
  "квітня",
  "травня",
  "червня",
  "липня",
  "серпня",
  "вересня",
  "жовтня",
  "листопада",
  "грудня",
] as const;

function kyivNowParts(): { day: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    day: "numeric",
    month: "numeric",
  }).formatToParts(new Date());

  const day = Number(parts.find((p) => p.type === "day")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value) - 1;
  return { day, month };
}

function kyivPartsFromDate(date: Date): { day: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    day: "numeric",
    month: "numeric",
  }).formatToParts(date);

  const day = Number(parts.find((p) => p.type === "day")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value) - 1;
  return { day, month };
}

function formatUaDate(date: Date): string {
  const { day, month } = kyivPartsFromDate(date);
  return `${day} ${UA_MONTHS[month]}`;
}

export function isToday(dateString: string | undefined): boolean {
  if (!dateString) return false;

  const dateLower = dateString.toLowerCase().trim();

  if (dateLower.includes("сьогодні") || dateLower.includes("today")) {
    return true;
  }

  const parsed = Date.parse(dateString);
  if (!Number.isNaN(parsed)) {
    const pub = kyivPartsFromDate(new Date(parsed));
    const today = kyivNowParts();
    return pub.day === today.day && pub.month === today.month;
  }

  const months: Record<string, number> = Object.fromEntries(
    UA_MONTHS.map((name, index) => [name, index]),
  );

  const { day: todayDay, month: todayMonth } = kyivNowParts();

  for (const [monthName, monthIndex] of Object.entries(months)) {
    if (dateLower.includes(monthName)) {
      const dayMatch = dateString.match(/^(\d+)/);
      if (dayMatch) {
        const day = parseInt(dayMatch[1], 10);
        if (day === todayDay && monthIndex === todayMonth) {
          return true;
        }
      }
    }
  }

  return false;
}

/** RSS title: "{title} в {company}, {location}" */
function parseRssTitle(rawTitle: string): {
  title: string;
  company: string;
  location: string;
} {
  const match = rawTitle.match(/^(.+?) в (.+?), (.+)$/);
  if (!match) {
    return { title: rawTitle.trim(), company: "", location: "" };
  }

  return {
    title: match[1].trim(),
    company: match[2].trim(),
    location: match[3].trim(),
  };
}

function vacancyIdFromLink(link: string): string {
  const match = link.match(/\/vacancies\/(\d+)/);
  return match?.[1] || link;
}

function cleanLink(link: string): string {
  try {
    const url = new URL(link);
    url.searchParams.delete("utm_source");
    return url.toString();
  } catch {
    return link.split("?")[0];
  }
}

function vacancyFromFeedItem(rawTitle: string, link: string, pubDate: string): Vacancy | null {
  if (!rawTitle || !link || !link.includes("/vacancies/")) {
    return null;
  }

  const { title, company, location } = parseRssTitle(rawTitle);
  const published = pubDate ? new Date(pubDate) : null;
  const date =
    published && !Number.isNaN(published.getTime()) ? formatUaDate(published) : pubDate;

  return {
    id: vacancyIdFromLink(link),
    title,
    link: cleanLink(link),
    company,
    location,
    date,
  };
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// DOU double-encodes titles ("&amp;amp;"), so the XML parser leaves "&amp;" behind; decode one more level.
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? entity;
  });
}

export function parseRssXml(xml: string): Vacancy[] {
  const $ = cheerio.load(xml, { xml: true });
  const vacancies: Vacancy[] = [];

  $("item").each((_index, element) => {
    const $item = $(element);
    const vacancy = vacancyFromFeedItem(
      decodeHtmlEntities($item.find("title").first().text().trim()),
      $item.find("link").first().text().trim(),
      $item.find("pubDate").first().text().trim(),
    );
    if (vacancy) vacancies.push(vacancy);
  });

  return vacancies;
}

const DOU_HEADERS = {
  "User-Agent": USER_AGENT,
  Accept: "application/rss+xml, application/xml, text/xml, */*",
  "Accept-Language": "uk-UA,uk;q=0.9,en;q=0.8",
};

// DOU blocks many datacenter IPs (e.g. Railway) with 403; Jina Reader fetches from its own IPs.
const BLOCKED_STATUSES = new Set([403, 429, 503]);

async function fetchViaJina(url: string, fetcher: typeof fetch): Promise<Response> {
  const jinaUrl = `https://r.jina.ai/${url}`;
  // Default Jina cache is about an hour, so a vacancy published minutes ago is missing.
  const headers: Record<string, string> = {
    "X-Return-Format": "html",
    "X-Cache-Tolerance": "0",
  };
  const apiKey = process.env.JINA_API_KEY?.trim();
  if (apiKey) {
    const response = await fetcher(jinaUrl, { headers: { ...headers, Authorization: `Bearer ${apiKey}` } });
    // 401/402: bad key or empty balance — fall back to Jina's keyless free tier.
    if (response.status !== 401 && response.status !== 402) return response;
  }
  return fetcher(jinaUrl, { headers });
}

export async function fetchVacancies(search: string, fetcher: typeof fetch = fetch): Promise<Vacancy[]> {
  const url = douFeedUrl(search);
  let response = await fetcher(url, { headers: DOU_HEADERS });

  if (BLOCKED_STATUSES.has(response.status)) {
    const directStatus = `${response.status} ${response.statusText}`;
    console.warn(`⚠️  DOU відповів ${directStatus}, пробую через Jina Reader`);
    response = await fetchViaJina(url, fetcher);
    if (!response.ok) {
      throw new Error(`DOU request failed: ${directStatus}; via Jina: ${response.status} ${response.statusText}`);
    }
  } else if (!response.ok) {
    throw new Error(`DOU request failed: ${response.status} ${response.statusText}`);
  }

  const xml = await response.text();
  if (!xml.includes("<item>")) {
    throw new Error("DOU response is not an RSS feed with items");
  }

  return parseRssXml(xml);
}
