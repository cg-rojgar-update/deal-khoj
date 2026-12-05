#!/usr/bin/env bash
# Starts a throwaway PostgreSQL, applies shim + migrations. Usage: source tests/db.sh
set -e
export PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin} PGDATA=${PGDATA:-/tmp/dk-pg} PGPORT=${PGPORT:-54329} PGHOST=/tmp PGUSER=postgres PGDATABASE=dealkhoj
RUN=""; if [ "$(id -u)" = 0 ]; then RUN="runuser -u postgres --"; fi
$RUN $PGBIN/pg_ctl -D $PGDATA stop -m immediate >/dev/null 2>&1 || true
rm -rf $PGDATA; mkdir -p $PGDATA; [ -n "$RUN" ] && chown postgres $PGDATA
$RUN $PGBIN/initdb -D $PGDATA -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
$RUN $PGBIN/pg_ctl -D $PGDATA -o "-p $PGPORT -k /tmp" -l /tmp/dk-pg.log -w start >/dev/null
psql -q -d postgres -c "create database dealkhoj"
for f in tests/supabase_shim.sql supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
set +e
