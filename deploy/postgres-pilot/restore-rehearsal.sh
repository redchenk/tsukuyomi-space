#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /srv/tsukuyomi-pg-pilot
source_db=site_rehearsal
target_db="site_restore_$(date -u +%Y%m%d_%H%M%S)_$$"
db=tsukuyomi-pg-pilot-db
folder="ops/$target_db"
mkdir "$folder"
fingerprint() {
    docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d "$1" <<'SQL'
SELECT format('SELECT %L, count(*), encode(sha256(convert_to(COALESCE(string_agg(h, '''' ORDER BY h),''''),''UTF8'')),''hex'') FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex'') h FROM %I t) d', tablename, tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\gexec
SELECT format('SELECT %L,last_value,is_called FROM %I', sequencename,sequencename) FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename
\gexec
SQL
}
schema() {
    docker exec "$db" pg_dump --schema-only -U postgres "$1" | sed -E '/^\\(un)?restrict /d'
}
start=$(date +%s)
docker exec "$db" pg_dump --format=custom -U postgres "$source_db" > "$folder/rehearsal.dump"
echo "Backup seconds $(( $(date +%s) - start ))"
docker exec "$db" createdb -U postgres -O site_app "$target_db"
start=$(date +%s)
docker exec -i "$db" pg_restore --single-transaction --exit-on-error -U postgres -d "$target_db" < "$folder/rehearsal.dump"
echo "Restore seconds $(( $(date +%s) - start ))"
fingerprint "$source_db" > "$folder/original.rows"
fingerprint "$target_db" > "$folder/restored.rows"
cmp "$folder/original.rows" "$folder/restored.rows"
schema "$source_db" > "$folder/original.sql"
schema "$target_db" > "$folder/restored.sql"
cmp "$folder/original.sql" "$folder/restored.sql"
sha256sum "$folder/rehearsal.dump"
echo "PASS schema, ownership, keys, triggers, all rows including derived columns, and identity sequences. Restored database $target_db."
