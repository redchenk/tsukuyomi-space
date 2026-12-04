#!/usr/bin/env bash
# Run on the pilot host. Every file gets a separate database cloned from the verified synthetic template.
set -eu
cd /srv/tsukuyomi-pg-pilot
mkdir -p site/assets/uploads
umask 077
results_dir=${PILOT_TEST_RESULTS:-ops/test-results}
mkdir -p "$results_dir"
db_container=tsukuyomi-pg-pilot-db
qa=tsukuyomi-pg-pilot-qa
if ! docker network inspect "$qa" >/dev/null 2>&1; then docker network create --internal "$qa" >/dev/null; fi
[[ $(docker network inspect -f '{{.Internal}}' "$qa") == true ]]
if ! docker container inspect -f '{{json .NetworkSettings.Networks}}' "$db_container" | grep -q '"tsukuyomi-pg-pilot-qa"'; then
    docker network connect --alias database "$qa" "$db_container"
fi
result=0
for path in "$@"; do
    case "$path" in tests/*.test.js|tests/*.test.cjs|tests/*.test.mjs) ;; *) echo 'Invalid test path' >&2; exit 2;; esac
    base=$(basename "$path")
    test_db="site_verify_${BASHPID}_${RANDOM}"
    env_file=$(mktemp secrets/test-env-XXXXXX)
    cleanup() {
        rm -f "$env_file"
        docker exec "$db_container" dropdb --if-exists --force -U postgres "$test_db" >/dev/null
    }
    trap cleanup EXIT
    docker exec "$db_container" createdb -U postgres -T site_test_template -O site_app "$test_db"
    {
        echo SITE_DB_ENGINE=postgres
        echo NODE_ENV=test
        echo "DATABASE_URL=postgresql://site_app:$(cat secrets/pg-app)@database:5432/$test_db"
    } > "$env_file"
    started=$(date +%s)
    if timeout 240 docker run --rm --init --network "$qa" --user 1000:1000 --env-file "$env_file" \
        --read-only --tmpfs /tmp:rw,mode=1777 --tmpfs /app/assets/uploads:rw,uid=1000,gid=1000,mode=0700 --cap-drop ALL --security-opt no-new-privileges \
        -e DATA_DIR=/tmp/site-data -v "$PWD/site:/app:ro" -w /app node:24-bookworm \
        node --test "$path" > "$results_dir/$base.log" 2>&1; then
        status=PASS
    else
        status=FAIL
        result=1
    fi
    echo "$status $base $(( $(date +%s) - started ))s"
    cleanup
    trap - EXIT
done
exit "$result"
