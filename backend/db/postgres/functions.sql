-- Preserve the site's UTC text timestamps and SQLite date modifier semantics.
CREATE FUNCTION site_datetime(value text, VARIADIC modifiers text[] DEFAULT '{}')
RETURNS text LANGUAGE plpgsql STABLE STRICT AS $$
DECLARE instant timestamp; modifier text;
BEGIN
    IF 'unixepoch' = ANY(modifiers) THEN
        instant := to_timestamp(value::double precision) AT TIME ZONE 'UTC';
    ELSIF value = 'now' THEN
        instant := statement_timestamp() AT TIME ZONE 'UTC';
    ELSE
        instant := value::timestamptz AT TIME ZONE 'UTC';
    END IF;
    FOREACH modifier IN ARRAY modifiers LOOP
        IF modifier = 'unixepoch' THEN CONTINUE;
        ELSIF modifier = 'start of day' THEN instant := date_trunc('day', instant);
        ELSIF modifier = 'start of month' THEN instant := date_trunc('month', instant);
        ELSE instant := instant + modifier::interval;
        END IF;
    END LOOP;
    RETURN to_char(instant, 'YYYY-MM-DD HH24:MI:SS');
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN NULL;
END; $$;

CREATE FUNCTION site_date(value text, VARIADIC modifiers text[] DEFAULT '{}') RETURNS text
LANGUAGE sql STABLE STRICT AS $$ SELECT left(site_datetime(value, VARIADIC modifiers),10) $$;
CREATE FUNCTION site_date(value bigint, VARIADIC modifiers text[] DEFAULT '{}') RETURNS text
LANGUAGE sql STABLE STRICT AS $$ SELECT site_date(value::text, VARIADIC modifiers) $$;
CREATE FUNCTION site_unixepoch(value text) RETURNS bigint LANGUAGE sql STABLE STRICT AS $$
    SELECT floor(extract(epoch FROM site_datetime(value)::timestamp))::bigint
$$;
CREATE FUNCTION site_julianday(value text) RETURNS double precision LANGUAGE sql STABLE STRICT AS $$
    SELECT extract(epoch FROM value::timestamptz)::double precision/86400 + 2440587.5
$$;
CREATE FUNCTION site_json_valid(value text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF value IS NULL THEN RETURN false; END IF;
    PERFORM value::jsonb; RETURN true;
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END; $$;

ALTER TABLE articles
    ADD COLUMN site_routine smallint NOT NULL DEFAULT 0,
    ADD COLUMN site_quality double precision NOT NULL DEFAULT 0,
    ADD COLUMN site_excerpt text NOT NULL DEFAULT '',
    ADD COLUMN site_noindex smallint NOT NULL DEFAULT 0;
