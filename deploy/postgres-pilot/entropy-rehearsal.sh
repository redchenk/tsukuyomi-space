#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /srv/tsukuyomi-pg-pilot
db=tsukuyomi-pg-pilot-db
trial="site_entropy_${BASHPID}_${RANDOM}"
folder=$(mktemp -d ops/entropy-XXXXXX)
envfile=$(mktemp secrets/entropy-env-XXXXXX)
trap 'rm -f "$envfile"' EXIT
cp --reflink=auto fixtures/volume.sqlite "$folder/source.sqlite"
python3 - "$folder/source.sqlite" <<'PY'
import base64,hashlib,sqlite3,sys,os
path=sys.argv[1]
c=sqlite3.connect(path)
c.execute('pragma journal_mode=DELETE')
ids=c.execute('SELECT id FROM room_chat_messages').fetchall()
def content(row):
    key=row[0].encode()
    size=7900+(int.from_bytes(hashlib.sha256(key).digest()[:2],'big')%2000)
    return ('仅供离线迁移校验。'+base64.b64encode(hashlib.shake_256(key).digest(size)).decode(),row[0])
with c: c.executemany('UPDATE room_chat_messages SET content=? WHERE id=?',map(content,ids))
c.execute('VACUUM');c.close()
print('High-entropy UTF-8 synthetic SQLite bytes',os.path.getsize(path),flush=True)
PY
chown -R 1000:1000 "$folder"
docker exec "$db" createdb -U postgres -O site_app "$trial"
sed "s|/site_trial$|/$trial|" secrets/site.env | grep -E '^(DATABASE_URL|SITE_DB_ENGINE)=' > "$envfile"
grep -q "/$trial$" "$envfile"
started=$(date +%s)
docker run --rm --network tsukuyomi-pg-pilot-qa --user 1000:1000 --memory 830m --read-only --tmpfs /tmp \
    --env-file "$envfile" -e DATA_DIR=/tmp/site-data -v "$PWD/site:/app:ro" -v "$PWD/$folder:/fixture:ro" \
    -w /app node:24-bookworm node scripts/import-postgres.cjs /fixture/source.sqlite
echo "Verified import seconds $(( $(date +%s) - started )); target DB $trial"
docker exec "$db" psql -XqAtU postgres -d "$trial" -c 'SELECT pg_database_size(current_database()) AS postgres_bytes'
