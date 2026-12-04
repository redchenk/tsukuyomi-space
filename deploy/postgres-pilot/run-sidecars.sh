#!/usr/bin/env bash
set -euo pipefail
cd /srv/tsukuyomi-pg-pilot
node_image=node@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f
name=tsukuyomi-pg-pilot
opts=(--restart unless-stopped --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp)
install -d -m 0700 -o 1000 -g 1000 gateway-data data/room-vector
if [[ ! -e secrets/bridge ]]; then
    (umask 077 && openssl rand 32 >secrets/bridge && chown 1000:1000 secrets/bridge)
fi
umask 077
grep -E '^(DATABASE_URL|SITE_DB_ENGINE)=' secrets/runtime.env > secrets/worker.env
start_vector() {
docker run -d --name "$name-vector" "${opts[@]}" --user 1000:1000 --network none --memory 512m \
    -v "$PWD/site/backend/local-memory:/src:ro" -v "$PWD/vector/models:/models:ro" -v "$PWD/data/room-vector:/vector" \
    -e PYTHONDONTWRITEBYTECODE=1 -e ROOM_LOCAL_MODEL_DIR=/models -e ROOM_LOCAL_SOCKET=/vector/vector.sock \
    -e ROOM_LOCAL_VECTOR_DB=/vector/vectors.db -e SITE_KNOWLEDGE_ENABLED=true \
    tsukuyomi-pg-pilot-vector:local python /src/vector_service.py
}
start_worker() {
docker run -d --name "$name-worker" "${opts[@]}" --user 1000:1000 --network "$name" --memory 180m \
    -e DATA_DIR=/tmp/site-data --cpu-shares 128 --env-file secrets/worker.env -v "$PWD/site:/app:ro" -v "$PWD/data/room-vector:/vector" -w /app \
    -e ROOM_LOCAL_SOCKET=/vector/vector.sock -e ROOM_LOCAL_INTELLIGENCE=true -e SITE_KNOWLEDGE_ENABLED=true \
    "$node_image" node --max-old-space-size=96 backend/workers/room-memory-worker.js
}
start_gateway() {
docker run -d --init --name "$name-gateway" "${opts[@]}" --network "container:$name-net" --user 1000:1000 --memory 230m \
    -e OFFICIAL_API_MODE=production -e PUBLIC_ORIGIN=https://192.3.99.214 -e SITE_AUTH_ORIGIN=http://127.0.0.1:3000 \
    -e DATA_DIR=/gateway-data -e WALLET_BACKEND=site -e SITE_WALLET_KEY_PATH=/bridge \
    -v "$PWD/secrets/bridge:/bridge:ro" -v "$PWD/gateway-data:/gateway-data" -v "$PWD/gateway:/gateway:ro" \
    -w /gateway "$node_image" node server/main.mjs
}
start_relay() {
docker run -d --name "$name-relay" "${opts[@]}" --network "container:$name-net" --user 101:101 --memory 40m \
    -v "$PWD/site/deploy/postgres-pilot/gateway-relay.conf:/etc/nginx/nginx.conf:ro" \
    --entrypoint nginx nginx@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3 -g 'daemon off;'

}
case "${1:-all}" in
    all) start_vector; start_worker; start_gateway; start_relay ;;
    worker) start_worker ;;
    gateway) start_gateway ;;
    relay) start_relay ;;
    *) echo 'Unknown sidecar selection' >&2; exit 2 ;;
esac
