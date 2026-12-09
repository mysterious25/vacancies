import assert from "node:assert/strict";
import { test } from "node:test";
import { UA_MONTHS, fetchVacancies, isToday, parseRssXml, parseSearches } from "../src/parser";

function kyivDayMonth(offsetDays: number): { day: number; monthIndex: number } {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [year, month, day] = formatted.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day));
  shifted.setUTCDate(shifted.getUTCDate() + offsetDays);
  return { day: shifted.getUTCDate(), monthIndex: shifted.getUTCMonth() };
}

test("isToday matches сьогодні, a Kyiv calendar day, and an RFC timestamp", () => {
  const today = kyivDayMonth(0);
  const yesterday = kyivDayMonth(-1);

  assert.equal(isToday("сьогодні"), true);
  assert.equal(isToday("Today"), true);
  assert.equal(isToday(`${today.day} ${UA_MONTHS[today.monthIndex]}`), true);
  assert.equal(isToday(`${yesterday.day} ${UA_MONTHS[yesterday.monthIndex]}`), false);
  assert.equal(isToday(new Date().toISOString()), true);
  assert.equal(isToday(new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()), false);
  assert.equal(isToday(undefined), false);
});

test("parseRssXml reads title, company, location, and vacancy id", () => {
  const xml = `<?xml version="1.0"?>
<rss><channel>
  <item>
    <title>React Developer в Acme, Київ</title>
    <link>https://jobs.dou.ua/vacancies/12345/?utm_source=rss</link>
    <pubDate>Thu, 24 Sep 2026 12:00:00 +0300</pubDate>
  </item>
</channel></rss>`;

  const [vacancy] = parseRssXml(xml);
  assert.equal(vacancy.id, "12345");
  assert.equal(vacancy.title, "React Developer");
  assert.equal(vacancy.company, "Acme");
  assert.equal(vacancy.location, "Київ");
  assert.equal(vacancy.link, "https://jobs.dou.ua/vacancies/12345/");
});

test("fetchVacancies falls back to Jina when DOU returns 403, and drops a key with no balance", async () => {
  const rss = `<?xml version="1.0"?><rss><channel><item><title>React Developer в Acme</title><link>https://jobs.dou.ua/companies/acme/vacancies/123/</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
  const calls: { url: string; auth?: string; cache?: string }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = init?.headers as Record<string, string> | undefined;
    calls.push({ url, auth: headers?.Authorization, cache: headers?.["X-Cache-Tolerance"] });
    if (url.startsWith("https://jobs.dou.ua")) return new Response("blocked", { status: 403, statusText: "Forbidden" });
    if (headers?.Authorization) return new Response("no balance", { status: 402 });
    return new Response(rss, { status: 200 });
  };

  const previous = process.env.JINA_API_KEY;
  process.env.JINA_API_KEY = "test-key";
  try {
    const vacancies = await fetchVacancies("React", fetcher);
    assert.equal(vacancies.length, 1);
  } finally {
    if (previous === undefined) delete process.env.JINA_API_KEY;
    else process.env.JINA_API_KEY = previous;
  }

  assert.equal(calls.length, 3);
  assert.ok(calls[1].url.startsWith("https://r.jina.ai/https://jobs.dou.ua/"));
  assert.equal(calls[1].auth, "Bearer test-key");
  assert.equal(calls[2].auth, undefined);
  assert.equal(calls[2].cache, "0");
});

test("parseRssXml decodes DOU's double-encoded titles", () => {
  const xml = `<?xml version="1.0"?><rss><channel><item><title>Senior Azure DevOps &amp;amp; AI Engineer в AppRecode, віддалено</title><link>https://jobs.dou.ua/companies/apprecode/vacancies/379132/</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
  const [vacancy] = parseRssXml(xml);
  assert.equal(vacancy.title, "Senior Azure DevOps & AI Engineer");
  assert.equal(vacancy.company, "AppRecode");
});

test("parseSearches splits DOU_SEARCH by comma, trims, and drops blanks and duplicates", () => {
  assert.deepEqual(parseSearches("React, graphic designer ,, React"), ["React", "graphic designer"]);
  assert.deepEqual(parseSearches("React"), ["React"]);
});
