# Як запустити Utility Hub

Інструкція для будь-кого, хто хоче запустити проєкт у себе: локально для розробки або на власному сервері.
У прикладах домен `example.com`. Замініть його на свій.

---

## 1. З чого складається проєкт

| Частина | Технології | Порт у контейнері |
|---|---|---|
| `apps/server` — API | Node.js 22+, Express 5, Drizzle ORM, Better Auth | 8080 |
| `apps/web` — сайт | Next.js 15 | 3000 |
| База даних | PostgreSQL 17 | 5432 |

Сайт звертається до API з браузера. Вхід працює через cookie, спільні для обох піддоменів.
Тому API і сайт мають жити **на одному батьківському домені**, наприклад `app.example.com` і `api.app.example.com`.

---

## 2. Що потрібно

### Обов'язково
- **Сервер** з Linux, Docker і Docker Compose. Достатньо 2 CPU і 4 GB RAM.
- **Домен**, у якому ви можете змінювати DNS-записи.
- **Реверс-проксі з HTTPS** перед контейнерами. Підійде будь-який: Nginx Proxy Manager, Caddy, Traefik або звичайний Nginx з Let's Encrypt.

### За бажанням
| Що | Навіщо | Без цього |
|---|---|---|
| **Google OAuth-клієнт** (Google Cloud Console) | Кнопка «Увійти через Google» | Працює лише вхід email + пароль |
| **Обліковий запис [Resend](https://resend.com)** з підтвердженим доменом | Листи: скидання пароля, підтвердження email | Листи не надсилаються, у лог пишеться попередження |
| **S3-сумісне сховище** (Cloudflare R2, AWS S3, Backblaze B2, MinIO…) | Копії бекапів поза сервером | Бекапи лишаються тільки на тому ж сервері |
| **Сервіс перевірок cron** (наприклад Healthchecks.io) | Сповіщення, якщо бекап не пройшов або закінчується диск | Про проблему ви не дізнаєтесь |
| **Монітор доступності** (UptimeRobot, Better Stack…) | Сповіщення, якщо сайт або API впали | — |
| **Менеджер паролів** | Місце, де зберігати всі ключі з розділу 3 | Ризик втратити ключі разом із сервером |

---

## 3. Налаштування (змінні середовища)

### 3.1. API — `apps/server`

Шаблон: [`apps/server/.env.example`](../apps/server/.env.example). Для кожного середовища (prod, staging…) потрібен окремий набір значень.

| Змінна | Обов'язкова | Що це | Приклад / як отримати |
|---|---|---|---|
| `NODE_ENV` | так | Режим. `production` вмикає ліміти спроб входу | `production` |
| `PORT` | так | Порт API | `8080` |
| `DATABASE_URL` | так | Підключення до PostgreSQL | `postgres://user:password@host:5432/dbname` |
| `BETTER_AUTH_SECRET` | так | Секрет підпису сесій, ≥ 32 символи. **Свій для кожного середовища.** Якщо змінити, усіх розлогінить | `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | так | Публічна адреса API | `https://api.app.example.com` |
| `ALLOWED_ORIGINS` | так | Адреси сайту, яким дозволено звертатися до API (через кому) | `https://app.example.com` |
| `AUTH_COOKIE_PREFIX` | так | Назва cookie. Має збігатися з сайтом (див. 3.2) | `utility-hub` для prod, `utility-hub-<env>` для інших |
| `AUTH_COOKIE_DOMAIN` | на сервері | Спільний домен для cookie API і сайту. Локально лишити порожнім | `app.example.com` |
| `GOOGLE_CLIENT_ID` | ні | Вхід через Google | Google Cloud Console → APIs & Services → Credentials |
| `GOOGLE_CLIENT_SECRET` | ні | те саме | те саме |
| `RESEND_API_KEY` | ні | Відправка листів | Resend → API Keys |
| `EMAIL_FROM` | якщо є `RESEND_API_KEY` | Відправник з підтвердженого в Resend домену | `Utility Hub <noreply@app.example.com>` |

`SUPABASE_*` застарілі. Вони потрібні лише для одноразового перенесення старих даних, для нового запуску їх не задавайте.

### 3.2. Сайт — `apps/web`

Шаблон: [`apps/web/.env.example`](../apps/web/.env.example).
Це змінні `NEXT_PUBLIC_*`: вони **вшиваються під час збірки**, тож після зміни сайт треба зібрати заново.

| Змінна | Що це | Приклад |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | Адреса API, без `/` у кінці | `https://api.app.example.com` |
| `NEXT_PUBLIC_APP_ENV` | `prod` (за замовчуванням), `dev`, `local`… Будь-що, крім `prod`, показує мітку середовища і змінює назву cookie на `utility-hub-<env>` | `prod` |

### 3.3. Google OAuth (якщо використовуєте)

У налаштуваннях OAuth-клієнта в Google Cloud:
- **Authorized redirect URI:** `https://api.app.example.com/api/auth/callback/google`
- **Authorized JavaScript origin:** `https://app.example.com`

Поки застосунок у статусі **Testing**, увійти через Google можуть лише адреси зі списку Test users.

### 3.4. Resend (якщо використовуєте)

Додайте в Resend свій домен і внесіть у DNS записи, які він покаже (DKIM і SPF). Відправка почнеться, коли домен стане **Verified**.

---

## 4. Локальний запуск для розробки

Потрібні Node.js 22+, pnpm 10 і Docker (для бази).

```powershell
# 1. Залежності
pnpm install

# 2. База в Docker (тільки на localhost)
docker run -d --name utility-db -e POSTGRES_PASSWORD=devpass -p 127.0.0.1:5432:5432 postgres:17-alpine

# 3. Налаштування: скопіювати шаблони і заповнити (див. розділ 3)
Copy-Item apps/server/.env.example apps/server/.env.local
Copy-Item apps/web/.env.example apps/web/.env.development.local
#   server: DATABASE_URL=postgres://postgres:devpass@localhost:5432/postgres
#           BETTER_AUTH_URL=http://localhost:8080  ALLOWED_ORIGINS=http://localhost:3000
#           AUTH_COOKIE_PREFIX=utility-hub-local   AUTH_COOKIE_DOMAIN= (порожньо)
#   web:    NEXT_PUBLIC_API_BASE_URL=http://localhost:8080  NEXT_PUBLIC_APP_ENV=local

# 4. Створити таблиці (drizzle-kit не читає .env.local сам, тож передаємо адресу бази)
$env:DATABASE_URL = 'postgres://postgres:devpass@localhost:5432/postgres'
pnpm --filter server exec drizzle-kit migrate

# 5. Запустити API і сайт
pnpm dev
```

Сайт відкриється на http://localhost:3000, API — на http://localhost:8080.

---

## 5. Запуск на сервері

### 5.1. Образи

Docker-образи збирає GitHub Actions ([`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)) і кладе їх у GitHub Container Registry.
**У своєму форку замініть `ghcr.io/vasylykserhiy/utility_hub` на свій шлях** у цих файлах:
- `.github/workflows/deploy.yml`
- `deploy/deploy.sh`
- `docker-compose.yml`
- `deploy/staging/docker-compose.yml`

Образи можна зібрати й вручну: `docker build -f apps/server/Dockerfile .` і `docker build -f apps/web/Dockerfile .`.
Для сайту під час збірки потрібен файл `apps/web/.env.production.local` зі змінними з розділу 3.2 (Dockerfile копіює його в образ).

### 5.2. Кроки

1. **Сервер.**
   - Встановити Docker.
   - Вхід лише по SSH-ключу.
   - Назовні відкрити тільки 80 і 443. Docker обходить файрвол, тому в compose-файлах публікуйте порти як `127.0.0.1:PORT:PORT`.
2. **Спільна мережа Docker** для проксі, застосунку й бази: `docker network create utility-network`.
3. **База.**
   - Скопіювати `deploy/postgres/` на сервер.
   - Запустити `setup.sh`. Він згенерує пароль суперкористувача, підніме PostgreSQL на `127.0.0.1:5432` і створить бази `utility_prod` / `utility_dev`.
   - Для кожної бази створиться файл `secrets/<db>.env` з готовим `DATABASE_URL`.
   - Усередині мережі Docker хост бази називається `postgres`.
4. **Застосунок.**
   - Покласти поруч compose-файл з сервісами `server` і `web`. Приклад: [`deploy/staging/docker-compose.yml`](staging/docker-compose.yml) — мережа `utility-network`, `restart: unless-stopped`, порти лише всередині мережі.
   - Покласти поруч `.env`-файл API з розділу 3.1.
5. **Міграції.** Запускати один раз і після кожного оновлення: `docker compose run --rm server node dist/db/migrate.js`. Скрипт `deploy/deploy.sh` робить це сам.
6. **Запуск:** `docker compose up -d`.
7. **Реверс-проксі.**
   - `app.example.com` → `web:3000`, `api.app.example.com` → `server:8080`, обидва з HTTPS.
   - Передавайте справжній IP клієнта в заголовку `X-Real-IP`. За ним API рахує ліміт спроб входу: `proxy_set_header X-Real-IP $remote_addr;`
   - Для сайту збільште буфери заголовків: `proxy_buffer_size 128k; proxy_buffers 4 256k; proxy_busy_buffers_size 256k;`
8. **DNS:** A-записи `app` і `*.app` (або окремо `api.app`) → IP сервера. Див. розділ 7.
9. **Перевірка.**
   - `https://api.app.example.com/health` → 200.
   - Реєстрація і вхід працюють.
   - Якщо налаштовано Google, вхід через Google працює.
   - Якщо налаштовано Resend, лист «забули пароль» приходить.

### 5.3. Автодеплой (за бажанням)

[`deploy/deploy.sh`](deploy.sh) запускається на сервері через SSH з GitHub Actions. Він:
- тягне нові образи;
- запускає міграції;
- перезапускає контейнери;
- перевіряє `/health`;
- відкочується на попередню версію, якщо перевірка не пройшла.

Шляхи `APP_DIR` у ньому розраховані на `/opt/...`, тож змініть їх під себе.

**Секрети GitHub Actions:**

| Секрет | Що це |
|---|---|
| `DEPLOY_HOST` | Адреса сервера |
| `DEPLOY_KNOWN_HOSTS` | Відбиток сервера, вивід `ssh-keyscan <host>` |
| `DEPLOY_SSH_KEY` | Окремий приватний ключ лише для деплою |
| `NEXT_PUBLIC_API_BASE_URL` | Адреса API для prod-збірки сайту |
| `DEV_NEXT_PUBLIC_API_BASE_URL` | Те саме для dev/staging |

GitHub Actions входить як окремий користувач `deploy`. Він не має пароля, не входить у групу `docker` і через sudo може запускати лише `deploy.sh prod` або `deploy.sh dev`. Навіть якщо ключ деплою вкрадуть, отримати root або керувати Docker напряму з ним не вийде.

```bash
useradd --create-home --shell /bin/bash deploy
usermod -p '*' deploy            # без пароля, але вхід за ключем працює
echo 'deploy ALL=(root) NOPASSWD: /шлях/до/deploy.sh prod, /шлях/до/deploy.sh dev' > /tmp/deploy.sudoers
visudo -cf /tmp/deploy.sudoers && install -m 0440 /tmp/deploy.sudoers /etc/sudoers.d/deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
```

`deploy.sh` має належати root і бути доступним лише йому (`chmod 700`), щоб `deploy` не міг його змінити.

Публічну частину ключа деплою додайте в `/home/deploy/.ssh/authorized_keys` (власник `deploy`, права 600) з обмеженням, щоб він міг запускати лише цей скрипт:
```
restrict,command="sudo -n /шлях/до/deploy.sh \"$SSH_ORIGINAL_COMMAND\"" ssh-ed25519 AAAA... github-deploy
```

---

## 6. Бекапи

Скрипти лежать у [`deploy/postgres/`](postgres/):

| Скрипт | Що робить |
|---|---|
| `backup.sh` | Дамп кожної бази. Кожен дамп перевіряється пробним відновленням. Локальні копії зберігаються 14 днів |
| `offsite.sh` | Шифрує дампи ключем [age](https://github.com/FiloSottile/age) і копіює їх через [rclone](https://rclone.org) у S3-сумісне сховище. Старі копії видаляє правило життєвого циклу бакета (lifecycle rule «видаляти через 30 днів»), тому ключу сховища достатньо права на запис |
| `disk-check.sh` | Сповіщає, якщо диск заповнений на ≥ 85% |
| `restore.sh` | Відновлює дамп у нову базу або замінює існуючу (спершу зберігає її копію). Покрокові сценарії — у [`RESTORE.md`](postgres/RESTORE.md) |

**Що покласти в `deploy/postgres/secrets/` на сервері:**

| Файл | Вміст |
|---|---|
| `r2.env` | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET`. Підходить будь-яке S3-сумісне сховище |
| `age.pub` | **Публічний** ключ age. Приватний (`age-keygen`) зберігайте **поза сервером**, інакше бекап безсенсовний |
| `healthchecks.env` | `HC_BACKUP_URL`, `HC_DISK_URL` — адреси для пінгів (необов'язково) |

**Cron, приклад:**
```
30 3 * * * root /opt/postgres/backup.sh
7 * * * *  root /opt/postgres/disk-check.sh
```

На сервері потрібні `age` і `rclone`. Якщо версія rclone видає 501 на R2, задайте `RCLONE_CONFIG_R2_NO_HEAD=true` (скрипт уже так робить).

> Без приватного ключа age бекапи зі сховища не розшифрувати. Перевірте відновлення хоча б раз до того, як воно знадобиться ([`RESTORE.md`](postgres/RESTORE.md), «Навчальне відновлення»).

---

## 7. Часті пастки

- **Wildcard у DNS.** Якщо у вас є запис `*` і ви додаєте будь-який запис під іменем `app` (наприклад `send.app` для пошти), wildcard для `app` перестає діяти. Тоді потрібні явні A-записи для `app` і `*.app`.
- **Cookie не зберігаються або вхід «злітає».** Перевірте, що `AUTH_COOKIE_DOMAIN` — спільний батьківський домен API і сайту, а `AUTH_COOKIE_PREFIX` відповідає `NEXT_PUBLIC_APP_ENV` сайту.
- **CORS-помилки.** Адреси сайту в `ALLOWED_ORIGINS` мають збігатися точно: схема, домен, без `/` в кінці.
- **Ліміт входу спрацьовує для всіх одразу.** Проксі не передає `X-Real-IP`, і всі запити виглядають як з одного IP.
- **Змінили `NEXT_PUBLIC_*`, а нічого не змінилося.** Ці змінні вшиваються під час збірки, тож перезберіть образ сайту.
- **Порт бази відкритий в інтернет.** Публікуйте лише `127.0.0.1:5432:5432` або не публікуйте зовсім.
