# Копилка — контекст для разработки

Личное приложение для планирования бюджета и учёта денег. Пользуется в основном владелец, возможно ещё несколько человек.
Интерфейс на русском, валюта по умолчанию — гривна.

**Перед работой прочитай:** `docs/ARCHITECTURE.md` (модель данных и расчёты), `docs/DECISIONS.md` (почему так), `docs/ROADMAP.md` (что дальше).
**После работы обнови:** `docs/CHANGELOG.md` (что сделано), `docs/ROADMAP.md` (отметь выполненное), `docs/DECISIONS.md` (если принято новое решение).

## Стек
- Vite + React 19 + TypeScript (strict), без UI-фреймворка — свои компоненты в `src/components/ui.tsx`, стили в `src/styles/`.
- Хранилище: IndexedDB через Dexie (`src/db/db.ts`). Всё локально, офлайн.
- Синхронизация: `src/sync/` (E2E-шифрование, код вместо аккаунта) + функция `api/sync.ts` на Upstash Redis — см. ARCHITECTURE «Синхронизация».
- PWA: `vite-plugin-pwa` — устанавливается на iPhone/Android/компьютер.
- Иконки: lucide-react. Шрифт: Onest (кириллица).

## Деплой
- Прод: https://expense-tracking-rust.vercel.app (Vercel, проект `expense-tracking`). Push в `main` = автодеплой.
- Для синхронизации в проекте Vercel нужен Upstash Redis (Storage → Upstash → Connect): переменные `KV_REST_API_URL` / `KV_REST_API_TOKEN` (или `UPSTASH_REDIS_REST_*`). Без них `/api/sync` отвечает 503. База и функция — во Франкфурте (`vercel.json → regions: fra1`), тариф Free, Eviction выключен (иначе Redis может стереть данные синхронизации).
- GitHub: `yankevych0210/expense-tracking` (приватный).
- Код на хостинге публичен по ссылке — поэтому никаких личных данных в репозитории.

## Команды
- `npm run dev` — разработка (доступно по сети — можно открыть с телефона в той же Wi-Fi).
- `npm run build` — проверка типов + сборка в `dist/`.
- `npm run test:smoke` — сквозная проверка логики (нужен запущенный dev-сервер на :5173, `URL=...` чтобы сменить).
- `npm run test:sync` — синхронизация на двух профилях браузера (тот же dev-сервер; `/api/sync` в dev — в памяти).
- `npm run shots` — скриншоты экранов в `screenshots/` (нужен `vite preview` на :4173 или `URL=`).
- `npm run icons` — пересобрать PNG-иконки из `public/favicon.svg`.
- `npm run test:offline` — проверка офлайн-режима PWA (`URL=` прода или `vite preview`).
Скрипты Playwright ищут Chromium в `~/Library/Caches/ms-playwright` (см. `scripts/browser.mjs`).
- `npm run build:native` — веб-часть для iOS/Android (без service worker) + `cap sync`; затем `npm run ios` / `npm run android` открывает Xcode / Android Studio. APK без Android Studio: `cd android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew assembleDebug` (SDK в `~/Library/Android/sdk`, путь — в `android/local.properties`).

## Правила
- **Никаких реальных финансовых данных в коде и документации.** Личное — только в `private/` (в .gitignore): резервные копии JSON и исходный HTML-прототип. Для примеров — `seedDemo` с выдуманными суммами.
- Все изменения данных — только через `src/db/ops.ts` (там пересчитываются статусы статей и счётчики рассрочек).
- Транзакции Dexie, которые вызывают `recomputePlanStatus`, должны включать `db.settings` в scope.
- Схема БД меняется только добавлением `this.version(n+1)` в `db.ts`, старые версии не трогать; поднять `SCHEMA_VERSION`.
- Новая таблица с данными пользователя → добавить в `DATA_TABLES` (иначе не синхронизируется и не очищается). Массовое удаление — `deleteAllData()`, не `clear()` (хуки синхронизации не видят `clear`).
- Сервер синхронизации видит только шифротекст. Не отправлять на сервер ничего в открытом виде.
- Цвета — только через токены `src/styles/tokens.css`; тёмная тема — отдельные значения.
- Напоминания работают без сервера (календарь .ics, значок, уведомление при открытии) — см. DECISIONS; не добавлять сервер, знающий данные пользователя, без явного решения.
- После визуальных правок: собрать, снять скриншоты (мобильный 390px + десктоп 1440px, светлая и тёмная тема) и посмотреть на них — проверять красоту, поломанные стили и уникальность дизайна.
- Тексты интерфейса — по-русски, суммы через `fmt()` из `src/lib/money.ts`.
