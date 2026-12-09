import "dotenv/config";
import type { Env } from "./types";

export interface TelegramTarget {
  botToken: string;
  chatId: string;
  /** True when this search has its own token or chat id. */
  ownBot: boolean;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return parsed;
}

/** "graphic designer" -> GRAPHIC_DESIGNER, matching TELEGRAM_BOT_TOKEN_GRAPHIC_DESIGNER. */
export function searchEnvKey(search: string): string {
  return search
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function loadTelegramBySearch(): NonNullable<Env["telegramBySearch"]> {
  const routes: NonNullable<Env["telegramBySearch"]> = {};
  for (const [name, raw] of Object.entries(process.env)) {
    const value = raw?.trim();
    if (!value) continue;

    let key = "";
    let field: "botToken" | "chatId" | null = null;
    if (name.startsWith("TELEGRAM_BOT_TOKEN_")) {
      key = name.slice("TELEGRAM_BOT_TOKEN_".length);
      field = "botToken";
    } else if (name.startsWith("TELEGRAM_CHAT_ID_")) {
      key = name.slice("TELEGRAM_CHAT_ID_".length);
      field = "chatId";
    }
    if (!key || !field) continue;

    routes[key] ??= {};
    routes[key][field] = value;
  }
  return routes;
}

export function loadEnv(): Env {
  const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
  const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || "";
  const MANUAL_TRIGGER_SECRET = process.env.MANUAL_TRIGGER_SECRET || "";
  const SEEN_FILE = process.env.SEEN_FILE || "./seen_vacancies.json";
  const search = process.env.DOU_SEARCH?.trim();
  const DOU_SEARCH = search ? search : "React";
  const ONLY_TODAY = parseBool(process.env.ONLY_TODAY, true);
  const CHECK_INTERVAL_MINUTES = parsePositiveInt(process.env.CHECK_INTERVAL_MINUTES, 5);
  const MAX_SEEN = parsePositiveInt(process.env.MAX_SEEN, 100);

  return {
    TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID,
    MANUAL_TRIGGER_SECRET,
    SEEN_FILE,
    DOU_SEARCH,
    ONLY_TODAY,
    CHECK_INTERVAL_MINUTES,
    MAX_SEEN,
    telegramBySearch: loadTelegramBySearch(),
  };
}

export function telegramTargetFor(env: Env, search: string | undefined): TelegramTarget {
  const key = search ? searchEnvKey(search) : "";
  const override = key ? env.telegramBySearch?.[key] : undefined;
  return {
    botToken: override?.botToken || env.TELEGRAM_BOT_TOKEN,
    chatId: override?.chatId || env.TELEGRAM_CHAT_ID,
    ownBot: Boolean(override?.botToken || override?.chatId),
  };
}
