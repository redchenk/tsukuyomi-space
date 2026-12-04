#!/usr/bin/env bash
set -eu
umask 077
cd /srv/tsukuyomi-pg-pilot
db=tsukuyomi-pg-pilot-db
trial="site_load_${BASHPID}_${RANDOM}"
folder=$(mktemp -d ops/load-XXXXXX)
envfile=$(mktemp secrets/load-env-XXXXXX)
cleanup() {
    rm -f "$envfile"
}
trap cleanup EXIT
docker exec "$db" createdb -U postgres -O site_app -T site_rehearsal "$trial"
sed "s|/site_trial$|/$trial|" secrets/site.env | grep -E '^(DATABASE_URL|SITE_DB_ENGINE)=' > "$envfile"
grep -q "/$trial$" "$envfile"
cp --reflink=auto fixtures/volume.sqlite "$folder/load.sqlite"
chown -R 1000:1000 "$folder"
node_img=node@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f
opts=(--rm --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp -e DATA_DIR=/tmp/site-data -v "$PWD/site:/app:ro" -w /app)
docker run "${opts[@]}" --network none -v "$PWD/$folder:/load" -e DB_PATH=/load/load.sqlite "$node_img" node deploy/postgres-pilot/stats-load.cjs
docker exec "$db" vacuumdb --analyze-only -U postgres "$trial" >/dev/null
docker run "${opts[@]}" --network tsukuyomi-pg-pilot --env-file "$envfile" "$node_img" node deploy/postgres-pilot/stats-load.cjs
