#!/usr/bin/env bash
set -euo pipefail
cd /srv/tsukuyomi-pg-pilot
mkdir -p site/assets/uploads
if [[ ! -e secrets/bridge ]]; then
    (umask 077 && openssl rand 32 >secrets/bridge && chown 1000:1000 secrets/bridge)
fi
docker run --pull never --init -d --name tsukuyomi-pg-pilot-web --restart unless-stopped \
    --network container:tsukuyomi-pg-pilot-net --user 1000:1000 --cap-drop ALL \
    --security-opt no-new-privileges --read-only --tmpfs /tmp --memory 830m \
    --mount type=bind,src="$PWD/site",dst=/app,readonly \
    --mount type=bind,src="$PWD/data",dst=/site-data \
    --mount type=bind,src="$PWD/uploads",dst=/app/assets/uploads \
    --mount type=bind,src="$PWD/secrets/bridge",dst=/bridge,readonly \
    -e OFFICIAL_WALLET_KEY_PATH=/bridge -e SITE_KNOWLEDGE_ENABLED=true -e ROOM_LOCAL_INTELLIGENCE=true \
    -e ROOM_LOCAL_SOCKET=/site-data/room-vector/vector.sock --env-file secrets/runtime.env -w /app \
    node@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f node backend/server.js
