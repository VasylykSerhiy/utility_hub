#!/usr/bin/env bash
# Restores a dump made by backup.sh into a database. See RESTORE.md.
#
# Usage:
#   restore.sh <file.dump> <database> [--owner ROLE] [--replace]
#
# Without --replace the database must not exist yet: use a new name (for example
# restore_check_prod) to look at old data without touching the live database.
# With --replace an existing database is first saved to
# backups/<database>-before-restore-<time>.dump and then dropped and rebuilt.
# Tables end up owned by ROLE (default: the role with the database's name, as
# setup.sh creates it), so the app can use them.
set -euo pipefail

cd "$(dirname "$0")"
umask 077

CONTAINER=${PG_CONTAINER:-utility_postgres}
dump=""
db=""
owner=""
replace=false

while [ $# -gt 0 ]; do
  case "$1" in
    --owner) owner=${2:?--owner needs a role name}; shift 2 ;;
    --replace) replace=true; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *)
      if [ -z "$dump" ]; then dump=$1
      elif [ -z "$db" ]; then db=$1
      else echo "Unexpected argument: $1" >&2; exit 1
      fi
      shift ;;
  esac
done

if [ -z "$dump" ] || [ -z "$db" ]; then
  echo "Usage: $0 <file.dump> <database> [--owner ROLE] [--replace]" >&2
  exit 1
fi
if [[ ! "$db" =~ ^[a-z_][a-z0-9_]*$ ]]; then
  echo "Database name may contain only a-z, 0-9 and _" >&2
  exit 1
fi
case "$dump" in
  *.age)
    echo "$dump is encrypted. Decrypt it on your own computer first (RESTORE.md, step 2)." >&2
    exit 1 ;;
esac
[ -r "$dump" ] || { echo "Cannot read $dump" >&2; exit 1; }

psql_q() { docker exec "$CONTAINER" psql -U postgres -d postgres -tAc "$1"; }

owner=${owner:-$db}
if [ "$(psql_q "select 1 from pg_roles where rolname = '$owner'")" != "1" ]; then
  echo "Role $owner does not exist. Pass --owner utility_prod (or another existing role)." >&2
  exit 1
fi

# The dump must be readable by pg_restore before anything is dropped.
if ! docker exec -i "$CONTAINER" pg_restore --list < "$dump" > /dev/null; then
  echo "$dump is not a valid pg_dump custom-format file" >&2
  exit 1
fi

stamp=$(date -u +%Y%m%d-%H%M%S)

if [ "$(psql_q "select 1 from pg_database where datname = '$db'")" = "1" ]; then
  if [ "$replace" != true ]; then
    echo "Database $db already exists. Use another name, or --replace to overwrite it." >&2
    exit 1
  fi
  safety="backups/$db-before-restore-$stamp.dump"
  docker exec "$CONTAINER" pg_dump -U postgres -Fc "$db" > "$safety.tmp"
  mv "$safety.tmp" "$safety"
  echo "Current $db saved to $safety"

  psql_q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$db' and pid <> pg_backend_pid()" > /dev/null
  docker exec "$CONTAINER" dropdb -U postgres "$db"
fi

docker exec "$CONTAINER" createdb -U postgres -O "$owner" "$db"
psql_q "REVOKE ALL ON DATABASE $db FROM PUBLIC" > /dev/null

# One transaction: on any error nothing is left half-restored.
docker exec -i "$CONTAINER" pg_restore -U postgres -d "$db" \
  --no-owner --no-acl --role="$owner" --single-transaction --exit-on-error < "$dump"

echo "$dump restored into $db (owner $owner). Rows per table:"
docker exec "$CONTAINER" psql -U postgres -d "$db" -tA -F ' ' -c "
  select table_schema || '.' || table_name,
         (xpath('/row/c/text()', query_to_xml(
           format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables
  where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
  order by 1"
