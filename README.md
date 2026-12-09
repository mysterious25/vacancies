# DOU Вакансії Tracker

Node-сервіс на [Railway](https://railway.app): за розкладом качає RSS вакансій з [DOU](https://jobs.dou.ua) (за замовчуванням пошук React, кожні 5 хвилин), пам’ятає вже бачені id у файлі на Volume і шле нові в Telegram.

Без Cloudflare Workers / GitHub Actions — DOU не блокує звичайні IP Railway.

## Як це працює

1. Процес стартує, слухає `PORT` (health + ручний `/run`).
2. Одразу робить першу перевірку, далі `setInterval` кожні `CHECK_INTERVAL_MINUTES` (за замовчуванням 5).
3. Для кожного запиту з `DOU_SEARCH` тягне `https://jobs.dou.ua/vacancies/feeds/?search=<запит>&descr=1`. Якщо DOU блокує IP сервера (403), фід береться через Jina Reader без кешу (`X-Cache-Tolerance: 0`), інакше свіжа вакансія може не потрапити у відповідь.
4. Якщо `ONLY_TODAY=true` (за замовчуванням), лишає вакансії за сьогодні (`Europe/Kyiv`).
5. Нова = id ще немає в `SEEN_FILE`.
6. Запис спочатку має стан `pending`. Після успішного Telegram він стає `sent`. Якщо відправка впала, запис лишається `pending` і повторюється на наступному тіку, максимум 5 спроб. `MAX_SEEN` витісняє лише `sent`.
7. React іде в бот із `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`. Пошук `graphic designer` іде в `TELEGRAM_BOT_TOKEN_GRAPHIC_DESIGNER` / `TELEGRAM_CHAT_ID_GRAPHIC_DESIGNER`, якщо вони задані. Інакше цей пошук теж іде в бот за замовчуванням.

```mermaid
flowchart LR
  RailwayProc["Railway Node"] -->|"кожні 5 хв"| DouRss["DOU RSS"]
  RailwayProc --> SeenFile["SEEN_FILE на Volume"]
  RailwayProc -->|"React"| ReactBot["Telegram React"]
  RailwayProc -->|"graphic designer"| DesignBot["Telegram design"]
```

## Структура

```
src/
  server.ts      # HTTP + setInterval
  check.ts       # оркестрація
  parser.ts      # DOU RSS + cheerio
  telegram.ts    # Telegram Bot API
  storage.ts     # seen_vacancies.json
  loadEnv.ts     # process.env
scripts/
  check-once.ts  # npm run check / check:dry
```

## Локально

```bash
npm install
cp .env.example .env
```

Заповніть `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `MANUAL_TRIGGER_SECRET`. За потреби змініть `DOU_SEARCH`, `ONLY_TODAY`, `CHECK_INTERVAL_MINUTES`, `MAX_SEEN` (див. `.env.example`).

```bash
npm test              # парсер, HTML і повтор відправки
npm run get-chat-id   # після /start боту в Telegram
npm run check:dry     # DOU → parser → console; без Telegram і без запису seen
npm run check         # повний flow
npm start             # сервер + інтервал
```

Ручний запуск при працюючому сервері:

```bash
curl "http://localhost:3000/run?secret=YOUR_MANUAL_TRIGGER_SECRET"
curl "http://localhost:3000/run?secret=YOUR_MANUAL_TRIGGER_SECRET&dry=1"
```

## Деплой на Railway

1. [railway.app](https://railway.app) → New Project → Deploy from GitHub → репо `vacancies`.
2. Variables:

   - `TELEGRAM_BOT_TOKEN` і `TELEGRAM_CHAT_ID` — бот для React
   - `TELEGRAM_BOT_TOKEN_GRAPHIC_DESIGNER` і `TELEGRAM_CHAT_ID_GRAPHIC_DESIGNER` — бот для дизайну
   - `MANUAL_TRIGGER_SECRET`
   - `SEEN_FILE=/data/seen_vacancies.json`
   - за потреби: `DOU_SEARCH`, `ONLY_TODAY`, `CHECK_INTERVAL_MINUTES`, `MAX_SEEN`

3. Volume: mount path `/data` (щоб seen не губився після редеплою).
4. Settings → Start Command: `npm start` (або залиште дефолт з `package.json`).
5. Deploy → у логах має бути перша перевірка і `Listening on :$PORT`.

Ручний прод-чек:

```bash
curl "https://YOUR-RAILWAY-DOMAIN/run?secret=YOUR_MANUAL_TRIGGER_SECRET&dry=1"
```

## Вимкнути старий Cloudflare Worker

Щоб не було дублів у Telegram:

1. Cloudflare Dashboard → Workers → `dou-vacancy-tracker` → Triggers → видаліть Cron `*/10 * * * *` **або** видаліть Worker.
2. GitHub → Actions: workflow `Fetch DOU RSS` уже прибрано з репо.

## Налаштування

Усе керується змінними середовища (значення за замовчуванням у дужках):

- `DOU_SEARCH` (`React`) — пошукові запити RSS через кому, напр. `React, graphic designer`. У повідомленні видно, за яким запитом знайдено вакансію.
- `TELEGRAM_BOT_TOKEN` і `TELEGRAM_CHAT_ID` — бот для React і для будь-якого пошуку без окремого бота.
- Окремий бот для пошуку: `TELEGRAM_BOT_TOKEN_<КЛЮЧ>` і `TELEGRAM_CHAT_ID_<КЛЮЧ>`. Ключ — це запит великими літерами, пробіли стають `_`. Для `graphic designer` це `TELEGRAM_BOT_TOKEN_GRAPHIC_DESIGNER` і `TELEGRAM_CHAT_ID_GRAPHIC_DESIGNER`. Повтор невдалої відправки йде в той самий бот, бо пошук зберігається разом із вакансією.
- `ONLY_TODAY` (`true`) — слати лише вакансії за сьогодні в `Europe/Kyiv`. `false` шле будь-яку ще не бачену вакансію з фіду, тож після простою через північ нічого не губиться.
- `CHECK_INTERVAL_MINUTES` (`5`) — пауза між перевірками.
- `MAX_SEEN` (`100`) — скільки успішно відправлених вакансій пам’ятати. Записи `pending` цей ліміт не витісняє.
- `SEEN_FILE` (`./seen_vacancies.json`) — шлях до стану. Запис іде у тимчасовий файл і потім `rename`, щоб обрив не залишив битий JSON. Якщо файл не читається, тік пропускається і файл не затирається.

`GET /` показує `lastSuccessAt`, `lastError`, `seenCount`, `pendingCount`. Секретів у відповіді немає.

## Ліцензія

MIT
