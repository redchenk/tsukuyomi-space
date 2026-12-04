#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /srv/tsukuyomi-pg-pilot
db=tsukuyomi-pg-pilot-db
trial="site_import_retry_${BASHPID}_${RANDOM}"
folder=$(mktemp -d ops/import-retry-XXXXXX)
envfile=$(mktemp secrets/import-env-XXXXXX)
trap 'rm -f "$envfile"' EXIT
docker exec "$db" createdb -U postgres -O site_app "$trial"
sed "s|/site_trial$|/$trial|" secrets/site.env | grep -E '^(DATABASE_URL|SITE_DB_ENGINE)=' > "$envfile"
grep -q "/$trial$" "$envfile"
cp fixtures/bootstrap.sqlite "$folder/invalid.sqlite"
python3 - "$folder/invalid.sqlite" <<'PY'
import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as c:
    c.execute("INSERT INTO users(username,email,password_hash) VALUES('fixture','fixture@example.invalid','disabled')")
PY
chown -R 1000:1000 "$folder"
runner=(docker run --rm --network tsukuyomi-pg-pilot-qa --env-file "$envfile" --user 1000:1000 --read-only --tmpfs /tmp -e DATA_DIR=/tmp/site-data -v "$PWD/site:/app:ro" -v "$PWD/fixtures:/clean:ro" -v "$PWD/$folder:/retry" -w /app node:24-bookworm node scripts/import-postgres.cjs)
if "${runner[@]}" /retry/invalid.sqlite >"$folder/rejected.log" 2>&1; then echo 'Invalid snapshot was accepted'; exit 1; fi
grep -Eqi 'not-null|null value|row.*null' "$folder/rejected.log"
count=$(docker exec "$db" psql -XAtU postgres -d "$trial" -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")
test "$count" = 0
echo 'PASS mid-import constraint failure rolled back all target tables.'
"${runner[@]}" /clean/bootstrap.sqlite
if "${runner[@]}" /clean/bootstrap.sqlite >"$folder/nonempty.log" 2>&1; then echo 'Nonempty target was accepted'; exit 1; fi
grep -qi 'Target must be an empty database' "$folder/nonempty.log"
echo 'PASS clean retry succeeded and subsequent destructive overwrite was refused.'
