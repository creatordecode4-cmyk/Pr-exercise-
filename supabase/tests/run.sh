#!/usr/bin/env bash
# Applies supabase/migrations to a throwaway local Postgres and runs the SQL tests.
# Needs Postgres binaries (initdb, pg_ctl, psql) and Node. No Docker or Supabase CLI.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# The paste-in setup chunks (docs/db-setup) must match the migrations.
node --experimental-strip-types --no-warnings "$here/../build-setup.ts" --check
bin="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}"
dir="$(mktemp -d)"; chmod 777 "$dir"
as=(); [ "$(id -u)" = 0 ] && as=(runuser -u postgres --) # initdb refuses to run as root
cleanup() { "${as[@]}" "$bin/pg_ctl" -D "$dir/db" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
"${as[@]}" "$bin/initdb" -D "$dir/db" -U postgres -A trust >/dev/null
"${as[@]}" "$bin/pg_ctl" -D "$dir/db" -o "-p 54329 -k $dir -c listen_addresses=''" -l "$dir/log" -w start >/dev/null
psql=(psql -h "$dir" -p 54329 -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A)
run() { "${psql[@]}" -f "$1" 2>&1 | sed -n -E "s/^psql:[^ ]* (NOTICE|ERROR):  //p"; }

"${psql[@]}" -f "$here/auth_stub.sql"
for f in "$here"/../migrations/*.sql; do "${psql[@]}" -f "$f"; done
run "$here/helpers.sql"
for f in "$here"/*_test.sql; do run "$f"; done

# SQL tier_for_xp must match packages/core/rank.ts exactly, at every boundary.
node --experimental-strip-types --no-warnings "$here/tier_parity.ts" > "$dir/parity.sql"
run "$dir/parity.sql"
echo "SQL tests passed"
