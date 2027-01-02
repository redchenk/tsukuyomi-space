-- Run with psql -X -v app_role=... only as the database owner, after a
-- successful independent backup restore. This file is never run at startup.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = public;
SELECT set_config('tsukuyomi.release_role', :'app_role', true) IS NOT NULL AS role_set \gset
DO $guard$
DECLARE
    app text := current_setting('tsukuyomi.release_role');
BEGIN
    IF NOT pg_try_advisory_xact_lock(621711, 65) THEN
        RAISE EXCEPTION 'Another database release is in progress';
    END IF;
    IF (SELECT count(*) FROM site_pg_baseline) <> 1 OR
       (SELECT version FROM site_pg_baseline) IS DISTINCT FROM '061-pg-1' OR
       (SELECT max(version) FROM schema_migrations) IS DISTINCT FROM '064' OR
       (SELECT count(*) FROM schema_migrations) <> 64 THEN
        RAISE EXCEPTION 'Expected unmodified 001 through 064 migration history';
    END IF;
    IF current_user = app OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app
            AND rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb) OR
       has_schema_privilege(app, 'public', 'CREATE') THEN
        RAISE EXCEPTION 'Invalid application role for the database release';
    END IF;
END
$guard$;

\ir ../backend/db/postgres/065_user_passkeys.sql
REVOKE ALL ON user_passkeys FROM PUBLIC, :"app_role";
GRANT SELECT, INSERT, DELETE, UPDATE (sign_count, used_ms) ON user_passkeys TO :"app_role";
INSERT INTO schema_migrations(version, name) VALUES ('065', 'user_passkeys');
COMMIT;
