# Utility Hub

**Utility Hub** — вебзастосунок для обліку комунальних послуг (світло, вода, газ, фіксовані платежі), тарифів і витрат по об'єктах нерухомості.

**Utility Hub** — a web app for tracking utility meter readings, tariffs and monthly costs per property.

- Запуск локально і на сервері, змінні середовища, бекапи: [deploy/SETUP.md](deploy/SETUP.md)
- Відновлення бази з бекапу: [deploy/postgres/RESTORE.md](deploy/postgres/RESTORE.md)
- Карта коду і домовленості для розробки: [CLAUDE.md](CLAUDE.md)

---

## Функціонал / Features

| Модуль | Опис |
|--------|------|
| **Авторизація** | Реєстрація і вхід (email + пароль, Google), відновлення пароля, підтвердження email (листи через Resend). |
| **Dashboard** | Витрати за місяць, тренд за 6 місяців, розбивка за категоріями, витрати по об'єктах. |
| **Об'єкти** | Створення й редагування об'єктів, показники лічильників (одно- і двозонне світло, вода, газ), заміна лічильника, історія. |
| **Тарифи** | Ціни на послуги з датою початку; суми рахуються за тарифом, що діяв на дату показника. |
| **Учасники** | Власник запрошує учасників за email і керує ролями: **owner**, **admin** (редагування), **viewer** (перегляд). |
| **Журнал аудиту** | Хто і коли змінив об'єкт, показники чи учасників. |
| **Мови і теми** | Українська та англійська, світла й темна тема. |

---

## Технологічний стек / Tech Stack

| Категорія | Технологія |
|-----------|------------|
| **Monorepo** | pnpm workspaces, Turborepo |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, shadcn/ui |
| **Стан і форми** | TanStack Query, Zustand, React Hook Form, Zod |
| **Backend** | Express 5, Node.js 22, TypeScript |
| **База даних** | PostgreSQL 17, Drizzle ORM |
| **Авторизація** | Better Auth (email + пароль, Google OAuth) |
| **Листи** | Resend |
| **Тести** | Vitest (`apps/server`) |
| **Лінтер / форматер** | Biome |
| **Графіки** | Recharts |

---

## Структура проєкту / Project Structure

```
utility_hub/
├── apps/
│   ├── server/                 # Express API
│   │   ├── src/
│   │   │   ├── app.ts, main.ts # Express app, CORS, routes, HTTP server
│   │   │   ├── auth.ts         # Better Auth config; email.ts — листи (Resend)
│   │   │   ├── calculations/   # розрахунок сум за показниками і тарифом + тести
│   │   │   ├── controllers/    # dashboard, property, user
│   │   │   ├── db/             # schema.ts (Drizzle), migrate
│   │   │   ├── mappers/        # DB → API
│   │   │   ├── middlewares/    # auth
│   │   │   ├── routes/         # /v1/users, /v1/properties, /v1/dashboard
│   │   │   ├── services/       # property, reading, tariff, dashboard, audit, доступ
│   │   │   └── utils/
│   │   ├── drizzle/            # SQL-міграції
│   │   └── Dockerfile
│   │
│   └── web/                    # Next.js
│       ├── app/                # (protected)/dashboard, (protected)/property, auth/*
│       ├── src/
│       │   ├── components/     # forms, layout, modals, tables
│       │   ├── hooks/          # react-query хуки
│       │   ├── lib/            # auth-client (Better Auth), axios
│       │   ├── modules/        # dashboard, property
│       │   ├── services/       # виклики API
│       │   └── stores/         # Zustand (модалки)
│       ├── middleware.ts       # редіректи для неавторизованих
│       └── Dockerfile
│
├── packages/
│   ├── i18n/                   # тексти інтерфейсу (uk, en)
│   ├── types/                  # типи API
│   ├── typescript-config/
│   ├── ui/                     # shadcn/ui компоненти
│   └── utils/                  # zod-схеми, форматування чисел і дат
│
├── deploy/                     # SETUP.md, deploy.sh, staging, postgres (бекапи, відновлення)
└── .github/workflows/          # CI і Deploy
```

---

## Швидкий старт / Quick Start

Потрібні Node.js ≥ 22, pnpm 10 і PostgreSQL 17 (локально найпростіше в Docker). Повна інструкція зі змінними середовища — у [deploy/SETUP.md](deploy/SETUP.md), розділ 4.

```bash
pnpm install
docker compose -f deploy/local/docker-compose.yml up -d --wait   # локальна база на 127.0.0.1:5433
# apps/server/.env.local і apps/web/.env.development.local — за шаблонами .env.example
pnpm --filter server db:migrate   # з DATABASE_URL у середовищі, або: cd apps/server; pnpm exec ts-node src/db/migrate.ts
pnpm dev                  # API :8080 + сайт :3000
```

Локальні значення: `DATABASE_URL=postgres://utility:local@127.0.0.1:5433/utility_local`, `BETTER_AUTH_URL=http://localhost:8080`, `ALLOWED_ORIGINS=http://localhost:3000`, `AUTH_COOKIE_PREFIX=utility-hub-local`, `AUTH_COOKIE_DOMAIN=` (порожньо), у сайті `NEXT_PUBLIC_APP_ENV=local`. `BETTER_AUTH_SECRET` — будь-який випадковий рядок, свій для кожного комп'ютера. Google і Resend локально не потрібні: вхід за email і паролем працює без них.

**На базі staging замість локальної:** `.\deploy\dev-api-staging-db.ps1` запускає API через SSH-тунель до `utility_dev` (пароль читається з сервера і ніде не зберігається), сайт окремо — `cd apps/web; pnpm dev`. Усе, що ви робите локально, змінює дані staging.

Зупинити базу: `docker compose -f deploy/local/docker-compose.yml down` (дані лишаються; `down -v` — видалити й дані).

---

## Скрипти / Scripts

| Скрипт | Дія |
|--------|-----|
| `pnpm dev` | API і сайт разом (Turborepo) |
| `pnpm dev:web` | Тільки сайт |
| `pnpm build` | Збірка всіх пакетів |
| `pnpm check` | Biome: форматування і лінт з виправленнями |
| `pnpm --filter server test` | Тести сервера (Vitest) |
| `pnpm --filter server build` | Збірка і перевірка типів сервера |
| `pnpm --filter web typecheck` | Перевірка типів сайту |
| `pnpm --filter server db:generate` | Нова міграція після змін у `schema.ts` |
| `pnpm --filter server db:migrate` | Застосувати міграції (потрібен `DATABASE_URL`) |

---

## API

Базовий префікс: **`/v1`**. Авторизація — сесійна cookie Better Auth (`/api/auth/*`).

| Префікс | Опис |
|---------|------|
| `/v1/users` | Профіль користувача |
| `/v1/properties` | Об'єкти, показники, тарифи |
| `/v1/properties/:id/members` | Учасники об'єкта (лише власник) |
| `/v1/properties/:id/audit-log` | Журнал аудиту (лише власник) |
| `/v1/dashboard` | Дані для головної сторінки |

Доступ до об'єкта — за роллю (власник або учасник); керування учасниками і журнал — лише власник.

---

## CI/CD

- **CI** (`.github/workflows/ci.yml`): Biome, перевірка типів, тести сервера і Docker-збірка на кожен push у `dev` і на PR у `main`.
- **Deploy** (`.github/workflows/deploy.yml`): push у `dev` розгортає staging, merge у `main` — production. Деталі в [deploy/SETUP.md](deploy/SETUP.md).

---

## Додавання UI-компонентів / Adding UI Components

Компоненти shadcn/ui живуть у `packages/ui`. Додавати з кореня монорепо:

```bash
pnpm dlx shadcn@latest add button -c apps/web
```

Вони потрапляють у `packages/ui/src/components/` і імпортуються так:

```tsx
import { Button } from '@workspace/ui/components/button';
```

---

## Ліцензія / License

Проєкт приватний (private).
