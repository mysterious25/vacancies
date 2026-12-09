import assert from "node:assert/strict";
import { test } from "node:test";
import { searchEnvKey } from "../src/loadEnv";
import { escapeHtml, formatVacancyMessage, sendTelegramNotification } from "../src/telegram";
import type { Env, Vacancy } from "../src/types";

const vacancy: Vacancy = {
  id: "1",
  title: "Dev <React> & Node",
  link: 'https://jobs.dou.ua/vacancies/1/?q="a"',
  company: "A & B",
  location: "Київ",
  date: "24 вересня",
};

const env: Env = {
  TELEGRAM_BOT_TOKEN: "token",
  TELEGRAM_CHAT_ID: "42",
  MANUAL_TRIGGER_SECRET: "secret",
  SEEN_FILE: "./seen.json",
  DOU_SEARCH: "React",
  ONLY_TODAY: true,
  CHECK_INTERVAL_MINUTES: 10,
  MAX_SEEN: 100,
};

test("searchEnvKey matches the Telegram env suffix", () => {
  assert.equal(searchEnvKey("graphic designer"), "GRAPHIC_DESIGNER");
  assert.equal(searchEnvKey("React"), "REACT");
});

test("escapeHtml escapes characters that break Telegram HTML", () => {
  assert.equal(escapeHtml(`A & B <C>`), "A &amp; B &lt;C&gt;");
});

test("formatVacancyMessage keeps the link clickable and escapes text", () => {
  const message = formatVacancyMessage(vacancy);
  assert.match(message, /Dev &lt;React&gt; &amp; Node/);
  assert.match(message, /A &amp; B/);
  assert.match(message, /<a href="https:\/\/jobs\.dou\.ua\/vacancies\/1\/\?q=&quot;a&quot;">/);
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("sendTelegramNotification retries a 429 once", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls += 1;
    if (calls === 1) return jsonResponse(429, { parameters: { retry_after: 0 } });
    return jsonResponse(200, {});
  };

  await sendTelegramNotification(env, vacancy, fetcher);
  assert.equal(calls, 2);
});

test("sendTelegramNotification throws when the 429 retry also fails", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls += 1;
    return jsonResponse(429, { parameters: { retry_after: 0 } });
  };

  await assert.rejects(() => sendTelegramNotification(env, vacancy, fetcher), /Telegram sendMessage failed: 429/);
  assert.equal(calls, 2);
});

test("formatVacancyMessage shows the search the vacancy was found by", () => {
  assert.match(formatVacancyMessage({ ...vacancy, search: "graphic designer" }), /🔎 graphic designer/);
  assert.doesNotMatch(formatVacancyMessage(vacancy), /🔎/);
});

test("design vacancies go to their own bot and React stays on the default bot", async () => {
  const routed: Env = {
    ...env,
    telegramBySearch: {
      GRAPHIC_DESIGNER: { botToken: "design-token", chatId: "99" },
    },
  };
  const seen: { url: string; chatId: string }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body)) as { chat_id: string };
    seen.push({ url: String(input), chatId: body.chat_id });
    return jsonResponse(200, {});
  };

  await sendTelegramNotification(routed, { ...vacancy, search: "graphic designer" }, fetcher);
  await sendTelegramNotification(routed, { ...vacancy, search: "React" }, fetcher);

  assert.equal(seen[0].url, "https://api.telegram.org/botdesign-token/sendMessage");
  assert.equal(seen[0].chatId, "99");
  assert.equal(seen[1].url, "https://api.telegram.org/bottoken/sendMessage");
  assert.equal(seen[1].chatId, "42");
});
