#!/usr/bin/env bash
# The three processes share loopback for the private wallet bridge. Keep its network namespace independent of API releases.
set -euo pipefail
docker run -d --name tsukuyomi-pg-pilot-net --restart unless-stopped \
    --network tsukuyomi-pg-pilot --network-alias tsu-pilot-app-internal \
    --cap-drop ALL --security-opt no-new-privileges --read-only --memory 16m \
    -p 127.0.0.1:18443:3000 --entrypoint /bin/sleep nginx@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3 infinity
