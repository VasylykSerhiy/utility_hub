# Utility Hub — project guide

pnpm + Turborepo monorepo. Track utility meter readings and tariffs per property and compute monthly costs.

- `apps/server`: API. Express 5, Drizzle ORM (PostgreSQL 17), Better Auth. Node 22+.
- `apps/web`: Next.js 15 (App Router), react-query, react-hook-form + zod, i18next.
- `packages/*`: shared code, imported as `@workspace/<name>`.

Setup and deployment: [deploy/SETUP.md](deploy/SETUP.md).

## Reuse before you write

**Before creating a component, hook, util, schema, type or service, look for an existing one in the map below.**
If something close exists, extend it (add a prop or a variant) instead of copying it.
If you add something reusable, add a line for it to this map in the same commit.

### Shared packages

| Package | What is there |
|---|---|
| `@workspace/ui` (`packages/ui/src/components`) | shadcn-style primitives: `avatar`, `button` (has `isLoading`), `calendar`, `card`, `chart`, `date-picker`, `dialog`, `dropdown-menu`, `form` (react-hook-form wrappers), `input`, `label`, `number-input` (formatted numbers), `password-input`, `popover`, `select`, `skeleton`, `sonner` (toasts), `switch`, `table` (has `withPagination`, `isLoading` on `TableBody`), `tabs`, `icons/`. Class helper `cn` in `lib/utils`. |
| `@workspace/utils` (`packages/utils/src`) | `formats.ts`: `formatCurrencySymbol`, `formatEnergy`, `formatVolume`, `numericFormatter`. `dateFormat.ts`: `formatDate({ date, variant })`, `DATE_FORMATS`. `checkMonthType.ts`: `isSingleElectricity` / `isDoubleElectricity`. `translations/`: `getElectricityMeterLabel`. `schemas/`: zod schemas **shared by web and server** (`auth`, `electricity`, `month`, `property`, `user`). `configs/queryClient`. |
| `@workspace/types` (`packages/types/src`) | API response and domain types: `property.types`, `tariff.type`, `dashboard.types`, `pagination`, `language.types`, `stores/`. |
| `@workspace/i18n` (`packages/i18n/locales/{uk,en}.ts`) | All UI text as flat keys (`'FORM.PROPERTY.NAME'`). |

### Web (`apps/web/src`)

| Folder | What is there / pattern |
|---|---|
| `app/` | Routes. `(protected)/dashboard`, `(protected)/property`, `(protected)/property/[slug]`, `(protected)/property/create`, `auth/*`. Pages stay thin and render a module. |
| `modules/dashboard`, `modules/property` | Page sections (cards, charts, history, members, audit log). |
| `components/forms` | One file per form: react-hook-form + `zodResolver(<schema from @workspace/utils>)` + `@workspace/ui` `Form*` fields. Errors via `toast.error(getApiErrorMessage(error))`. |
| `components/modals` | Modals open through `useModalStore().openModal('<name>', props)`. Register new ones in `modal-registry.ts`. Use `alertModal` for confirmations. |
| `components/tables` | Tables on `@workspace/ui` `Table` with pagination. |
| `components/layout` | Sidebar, header, mobile menu, theme toggle. |
| `services/*.service.ts` | Thin API calls through `apiAuth` from `lib/axios` (`API.*` paths). |
| `hooks/use-*.ts` | react-query wrappers around services. Keys in `constants/query-key.ts`. Mutations invalidate related queries (see `invalidateReadingQueries` in `use-property.ts`). |
| `lib/auth-client.ts` | Better Auth client. `lib/axios.ts`: axios instances and `getApiErrorMessage`. |
| `constants/` | `router.ts` (`Routes`), `query-key.ts`, `env.ts` (`APP_ENV`, cookie prefix). |
| `stores/` | zustand stores (modals). |
| `providers/` | Query, language, modals, animation providers. |

### Server (`apps/server/src`)

Request flow: `routes/*.routes.ts` → `middlewares` (`authMiddleware.requireAuth`, `validateRequest(zodSchema)`) → `controllers/*.controller.ts` → `services/*.service.ts` → `db` (Drizzle) → `mappers/` (DB row → API shape).

| Where | What is there |
|---|---|
| `db/schema.ts` | All tables. After a change run `pnpm --filter server db:generate` and commit the new file in `drizzle/`. Never edit applied migrations. |
| `services/property-access.service.ts` | Access checks. Use them in every property service: `ensureCanAccessProperty` (any member), `ensureOwner` (owner or admin), `ensureStrictOwner` (owner only). |
| `services/audit.service.ts` | `insertAuditLog`, `AUDIT_ACTIONS`. Log changes to a property. |
| `services/tariff.service.ts` | `findTariffForDate`, `getLatestTariffRow`. |
| `calculations/reading-cost.ts` | **The only place that turns readings + tariff into money**: `meterConsumption`, `readingConsumption`, `readingCosts` (breakdown + total), `tariffForDate`. Used by the property mapper and the dashboard. Change money logic here and in `*.test.ts` next to it. |
| `calculations/service-cost.ts` | New model (meters → services → prices from a date): `propertyServiceCosts` (tiers, day/night, seasonal, per resident/m², discounts), `legacyBreakdown` (old API shape). Replaces `reading-cost.ts` once the server reads the new tables. |
| `calculations/legacy-to-services.ts` | `convertProperty` (old columns + `tariffs` → new tables), `reconcileProperty` / `compareWithLegacy` (to-the-kopeck check). |
| `services/service-model.service.ts` | `loadPropertyServiceModel`; `getCostsByReading(propertyIds)` (money per reading from the new tables, used by the property page, months list, metrics and dashboard); `syncPropertyServiceModel(tx, propertyId)`: **call it in the same transaction after any change to readings, tariffs or electricity type**, until the UI edits services itself. |
| `services/property-services.service.ts` | Meters, services, prices, residents/area of a property: read (any member) and change (owner/admin), with audit log. Routes `/:id/services`, `/:id/meters`, `/:id/prices`, `/:id/units`; schemas in `@workspace/utils/schemas/services`, types in `@workspace/types` (`IPropertyServices`). |
| `integration/*.int.test.ts` | Tests on a real PostgreSQL (`TEST_DATABASE_URL`; skipped without it, CI provides one). Access rights: owner / admin / viewer / stranger. |
| `db/migrate-services.ts` | One-off data move to the new tables: dry run by default, `--apply`, `--rebuild`; rolls back on any difference. |
| `utils/http-errors.ts` | `badRequest`, `unauthorized`, `forbidden`, `notFound`, `conflict`, `serverError`, `assertFound`. Throw these and do not build error responses by hand. |
| `utils/` | `getUserId(req)`, `parsePagination`, `validateRequest`, `getPgErrorCode`. |
| `auth.ts` | Better Auth config (Google, email+password, rate limits, cookies). `email.ts`: `sendEmailInBackground` + email templates (Resend). |

## Conventions

- **Text:** never hard-code UI text. Add the key to **both** `uk.ts` and `en.ts`, then use `t('KEY')`.
- **Money, numbers, dates:** use the helpers from `@workspace/utils`, not ad-hoc `toFixed` or `toLocaleString`.
- **Validation:** one zod schema in `@workspace/utils/schemas`, used by the web form and by `validateRequest` on the server.
- **Types:** API shapes live in `@workspace/types`. Do not redeclare them in apps.
- **DB columns** are snake_case. Mappers convert them to camelCase for the API.
- **Formatting and lint:** Biome (`pnpm check`). Keep imports sorted. Existing comments are often bilingual (`UA: … EN: …`); new comments may be English only.
- **Secrets:** never commit `.env*` files. Only `.env.example` goes to git.

## Commands

```powershell
pnpm dev                                  # API :8080 + web :3000
pnpm check                                # Biome format + lint with fixes
pnpm --filter web typecheck
pnpm --filter server build                # tsc (tsconfig.build.json, without tests)
pnpm --filter server test                 # Vitest: src/**/*.test.ts (integration tests need TEST_DATABASE_URL)
docker compose -f deploy/local/docker-compose.yml up -d --wait   # local PostgreSQL on 127.0.0.1:5433
pnpm --filter server db:generate          # migration from schema.ts changes
pnpm --filter server db:migrate           # needs DATABASE_URL in the environment
```

## Git

- Work on `dev`. Pushing `dev` deploys staging. A PR `dev` → `main` deploys production.
- CI must pass: Biome, typecheck, server tests and build.
