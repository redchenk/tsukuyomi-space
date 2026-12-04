#!/usr/bin/env bash
set -euo pipefail
cd /srv/tsukuyomi-pg-pilot
docker run --rm --pull never -v "$PWD/acme-webroot:/acme" \
    -v "$PWD/certificates:/etc/letsencrypt" certbot/certbot@sha256:c5698da859429ccee0fcc299a8000368198222d1f9e789ab6e388b491e8ce06d renew --quiet
docker exec tsu-pg-pilot-edge nginx -t
docker exec tsu-pg-pilot-edge nginx -s reload
