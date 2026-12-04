#!/usr/bin/env bash
# Bootstrap the DML-only role for the published pilot. Migration and test-clone roles stay separate.
set -euo pipefail
umask 077
cd /srv/tsukuyomi-pg-pilot
pg=(docker exec -i tsukuyomi-pg-pilot-db psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d site_trial)
if [[ ! -f secrets/pg-runtime ]]; then
    test -z "$(echo "SELECT 1 FROM pg_roles WHERE rolname='site_runtime'" | "${pg[@]}")"
    openssl rand -hex 32 >secrets/pg-runtime
fi
pass=$(cat secrets/pg-runtime)
[[ $pass =~ ^[a-f0-9]{64}$ ]]
{
    printf "SELECT 'CREATE ROLE site_runtime LOGIN' WHERE NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='site_runtime')\n"
    echo '\gexec'
    printf "ALTER ROLE site_runtime WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '%s';\n" "$pass"
    cat <<'SQL'
GRANT CONNECT ON DATABASE site_trial TO site_runtime;
GRANT USAGE ON SCHEMA public TO site_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO site_runtime;
GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO site_runtime;
REVOKE INSERT,UPDATE,DELETE ON site_pg_baseline,schema_migrations FROM site_runtime;
SQL
} | "${pg[@]}"
temp=$(mktemp secrets/runtime-XXXXXX)
trap 'rm -f "$temp"' EXIT
{
    grep -v '^DATABASE_URL=' secrets/site.env
    printf 'DATABASE_URL=postgresql://site_runtime:%s@database:5432/site_trial?connect_timeout=3&application_name=tsukuyomi_site\n' "$pass"
} >"$temp"
mv "$temp" secrets/runtime.env
