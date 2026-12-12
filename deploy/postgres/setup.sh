#!/usr/bin/env bash
# One-time setup on the server: superuser password, container, one database + role per environment.
# Passwords are generated here and written to files readable by root only.
set -euo pipefail

cd "$(dirname "$0")"
umask 077

if [ ! -f .env ]; then
  printf 'POSTGRES_USER=postgres\nPOSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env
fi

mkdir -p data backups secrets
docker compose up -d

for _ in $(seq 1 30); do
  if docker exec utility_postgres pg_isready -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

for env in prod dev; do
  name="utility_$env"
  file="secrets/$name.env"
  if [ -f "$file" ]; then
    echo "$name already exists, skipping"
    continue
  fi
  password=$(openssl rand -hex 32)
  docker exec -i utility_postgres psql -v ON_ERROR_STOP=1 -U postgres <<SQL
CREATE ROLE $name LOGIN PASSWORD '$password';
CREATE DATABASE $name OWNER $name;
REVOKE ALL ON DATABASE $name FROM PUBLIC;
SQL
  printf 'DATABASE_URL=postgres://%s:%s@postgres:5432/%s\n' "$name" "$password" "$name" > "$file"
  echo "$name created"
done
