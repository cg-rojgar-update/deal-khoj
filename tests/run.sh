#!/usr/bin/env bash
# Needs: Node 22+, PostgreSQL 14+ server binaries, and `tsx` + `playwright` (npm install).
cd "$(dirname "$0")/.."
TSX=$(command -v tsx || echo "npx tsx")
echo "== unit tests";  $TSX --test tests/unit.test.mjs || exit 1
echo "== end to end";  source tests/db.sh || exit 1
$TSX tests/e2e.mjs; code=$?
${RUN} $PGBIN/pg_ctl -D $PGDATA stop -m immediate >/dev/null 2>&1
exit $code
