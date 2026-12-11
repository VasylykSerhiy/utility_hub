#!/usr/bin/env bash
# Daily backup: one custom-format dump per database, kept for KEEP_DAYS days.
# Every dump is restored into a scratch database to prove it is usable.
set -euo pipefail

cd "$(dirname "$0")"
umask 077

KEEP_DAYS=14
STAMP=$(date -u +%Y%m%d-%H%M)

for db in utility_prod utility_dev; do
  file="backups/$db-$STAMP.dump"
  docker exec utility_postgres pg_dump -U postgres -Fc "$db" > "$file.tmp"
  mv "$file.tmp" "$file"

  docker exec utility_postgres dropdb -U postgres --if-exists restore_check 2>/dev/null
  docker exec utility_postgres createdb -U postgres restore_check
  docker exec -i utility_postgres pg_restore -U postgres --no-owner -d restore_check < "$file"
  tables=$(docker exec utility_postgres psql -U postgres -d restore_check -tAc \
    "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')")
  docker exec utility_postgres dropdb -U postgres restore_check

  echo "$(date -u +%FT%TZ) $file OK ($(du -h "$file" | cut -f1), $tables tables restored)"
done

find backups -name '*.dump' -mtime +"$KEEP_DAYS" -delete
