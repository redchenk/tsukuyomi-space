-- Run once as the database owner after 062. The API never installs schema.
-- psql -X -v app_role=... -f deploy/content-analysis.sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL statement_timeout = '20s';
SET LOCAL search_path = pg_catalog;
SELECT set_config('tsukuyomi.content_role', :'app_role', true) IS NOT NULL AS role_ok \gset
DO $guard$
DECLARE app text := current_setting('tsukuyomi.content_role');
BEGIN
    IF NOT pg_try_advisory_xact_lock(621711, 62) OR pg_is_in_recovery() THEN
        RAISE EXCEPTION 'Another release is active or this is a replica';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.schema_migrations WHERE version='062' AND name='gallery_discussion')
       OR to_regnamespace('content_ai') IS NOT NULL THEN
        RAISE EXCEPTION 'Expected 062 with no previous content_ai installation';
    END IF;
    IF current_user = app OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app AND rolcanlogin
       AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb) OR has_schema_privilege(app,'public','CREATE') THEN
        RAISE EXCEPTION 'Expected a limited application account';
    END IF;
END $guard$;

CREATE SCHEMA content_ai;
REVOKE ALL ON SCHEMA content_ai FROM PUBLIC;
CREATE SEQUENCE content_ai.revision;
CREATE TABLE content_ai.jobs (
    kind text NOT NULL CHECK (kind IN ('article','gallery','inline','pixel','message','discussion','chat','link','reference')),
    source_id text NOT NULL,
    generation bigint NOT NULL DEFAULT nextval('content_ai.revision'),
    automatic boolean NOT NULL DEFAULT false,
    source_hash text,
    priority smallint NOT NULL DEFAULT 0,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','running','ready','retry','failed')),
    queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_until timestamptz,
    attempts integer NOT NULL DEFAULT 0,
    method text CHECK (method IN ('semantic','vision')),
    suggested text,
    tags jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(tags)='array'),
    weak boolean NOT NULL DEFAULT false,
    finished_at timestamptz,
    reason text,
    PRIMARY KEY(kind,source_id)
);
CREATE INDEX content_ready ON content_ai.jobs(priority,available_at,queued_at) WHERE state IN ('pending','retry');
CREATE INDEX content_running ON content_ai.jobs(lease_until) WHERE state='running';
-- Keep the author's opt-in while a post is unpublished, without storing
-- or processing any of its content until it is published again.
CREATE TABLE content_ai.article_auto (
    article_id bigint PRIMARY KEY REFERENCES public.articles(id) ON DELETE CASCADE
);
-- Explicit opt-in for rich plaza cards survives pre-publication moderation.
CREATE TABLE content_ai.plaza_auto (
    message_id bigint PRIMARY KEY REFERENCES public.plaza_cards(message_id) ON DELETE CASCADE
);
CREATE TABLE content_ai.worker (
    id smallint PRIMARY KEY CHECK (id=1),
    heartbeat timestamptz NOT NULL,
    model_version text NOT NULL,
    paused boolean NOT NULL
);

-- PostgreSQL JSONB rejects e.g. unpaired surrogates and escaped NUL even
-- in syntactically valid JSON. An old upload with malformed metadata must
-- neither break publishing nor prevent the rest of the backfill.
CREATE FUNCTION content_ai.safe_meta(value text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL RESTRICTED SET search_path=pg_catalog AS $$
DECLARE doc jsonb;
BEGIN
    doc := value::jsonb;
    IF jsonb_typeof(doc)='object' THEN RETURN doc; END IF;
    RETURN NULL;
EXCEPTION WHEN data_exception THEN RETURN NULL;
END $$;

-- Least data possible. No copy of post bodies, authors, files or conversation
-- histories in this schema. Drop malformed metadata and explicitly hidden files.
CREATE VIEW content_ai.visible_images WITH (security_invoker=true) AS
SELECT x.id, x.owner_id, x.article_id, x.asset_type, x.mime_type, x.storage_key, x.url, meta
FROM public.article_assets x
CROSS JOIN LATERAL (SELECT content_ai.safe_meta(x.metadata) AS meta OFFSET 0) t
WHERE x.mime_type LIKE 'image/%' AND meta IS NOT NULL
  AND (meta->>'visibility'='public' OR (meta->>'visibility' IS NULL AND
      (x.owner_id IS NULL OR x.asset_type IN ('body-image','cover-image'))))
  AND COALESCE(meta->>'galleryListing','listed') <> 'hidden';

CREATE VIEW content_ai.gallery WITH (security_invoker=true) AS
SELECT id, meta FROM content_ai.visible_images
WHERE (meta->>'collection'='gallery' OR meta->>'gallery'='true')
  AND (meta->>'visibility'='public' OR owner_id IS NULL);

CREATE VIEW content_ai.inline_images WITH (security_invoker=true) AS
SELECT x.id, x.article_id FROM content_ai.visible_images x
  JOIN public.articles a ON a.id=x.article_id AND a.status='published'
  WHERE x.asset_type IN ('body-image','cover-image')
    AND NOT (COALESCE(x.meta->>'collection','')='gallery' OR COALESCE(x.meta->>'gallery','')='true')
    AND (a.cover_image_asset_id=x.id OR position('/api/assets/proxy/'||x.id in COALESCE(a.content,''))>0
        OR (length(x.url)>10 AND (x.url=a.cover_image OR position(x.url in COALESCE(a.content,''))>0)));

-- Check this view both when taking work and when returning a result. In
-- particular, an upload owned by an author is not a published illustration.
CREATE VIEW content_ai.sources WITH (security_invoker=true) AS
SELECT 'article'::text AS kind, a.id::text AS source_id, COALESCE(btrim(a.category),'')='' AS unselected
  FROM public.articles a WHERE a.status='published'
UNION ALL
SELECT 'gallery', g.id, COALESCE(btrim(g.meta->>'category'),'')='' OR COALESCE(g.meta->>'categorySource','')='auto'
  FROM content_ai.gallery g
UNION ALL
SELECT 'inline', x.id, false FROM content_ai.inline_images x
UNION ALL
SELECT 'pixel', p.id::text, false FROM public.pixel_artworks p
UNION ALL
SELECT 'message', m.id::text, m.article_id IS NULL AND m.parent_id IS NULL AND (pc.message_id IS NULL OR
        EXISTS (SELECT 1 FROM content_ai.plaza_auto pa WHERE pa.message_id=m.id))
  FROM public.messages m LEFT JOIN public.plaza_cards pc ON pc.message_id=m.id
 WHERE m.status='approved'
   AND (m.article_id IS NULL OR EXISTS (SELECT 1 FROM public.articles a WHERE a.id=m.article_id AND a.status='published'))
   AND (m.parent_id IS NULL OR EXISTS (SELECT 1 FROM public.messages parent WHERE parent.id=m.parent_id AND parent.status='approved'))
UNION ALL
SELECT 'discussion', c.id::text, false FROM public.gallery_comments c JOIN content_ai.gallery g ON g.id=c.asset_id
 WHERE c.status='approved'
UNION ALL
SELECT 'chat', c.id::text, false FROM public.community_messages c
 WHERE c.removed=0 AND c.channel IN ('lobby','studio','tech','games','ai')
UNION ALL
SELECT 'link', f.id::text, false FROM public.friend_links f WHERE f.status='active';

-- Only public identifiers enter the queue. Every edit receives a new generation,
-- including delete/recreate with the same identifier. A late worker cannot
-- overwrite a newer edit or a manual selection of the same category.
CREATE FUNCTION content_ai.enqueue(k text, sid text, mode text DEFAULT '', changed boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE missing boolean;
BEGIN
    SELECT s.unselected INTO missing FROM content_ai.sources s WHERE s.kind=k AND s.source_id=sid;
    IF NOT FOUND THEN
        DELETE FROM content_ai.jobs WHERE kind=k AND source_id=sid;
        RETURN;
    END IF;
    INSERT INTO content_ai.jobs AS j(kind,source_id,automatic)
    VALUES(k,sid,CASE mode WHEN 'auto' THEN true WHEN 'manual' THEN false ELSE missing END)
    ON CONFLICT(kind,source_id) DO UPDATE SET generation=excluded.generation,
        automatic=CASE WHEN mode='preserve' THEN j.automatic ELSE excluded.automatic END,
        priority=0, state='pending', queued_at=excluded.queued_at, available_at=excluded.available_at,
        lease_until=NULL, attempts=0, method=NULL, suggested=NULL, tags='[]', weak=false, finished_at=NULL, reason=NULL
    WHERE changed;
END $$;

CREATE FUNCTION content_ai.capture() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
    k text := TG_ARGV[0];
    sid text;
    m text;
    related text;
BEGIN
    IF current_setting('tsukuyomi.classifying',true)='yes' THEN RETURN NULL; END IF;
    sid := CASE WHEN TG_OP='DELETE' THEN OLD.id::text ELSE NEW.id::text END;
    IF k='article' THEN
        m := current_setting('tsukuyomi.article_selection',true);
        IF COALESCE(m,'') NOT IN ('auto','manual') THEN
            m := CASE WHEN TG_OP='UPDATE' AND OLD.category IS NOT DISTINCT FROM NEW.category THEN 'preserve' ELSE '' END;
        END IF;
        IF TG_OP<>'DELETE' THEN
            IF m='auto' OR (m='' AND COALESCE(btrim(NEW.category),'')='') THEN
                INSERT INTO content_ai.article_auto(article_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
            ELSIF m='preserve' THEN
                IF EXISTS (SELECT 1 FROM content_ai.article_auto WHERE article_id=NEW.id) THEN m := 'auto'; END IF;
            ELSE
                DELETE FROM content_ai.article_auto WHERE article_id=NEW.id;
            END IF;
        END IF;
        PERFORM content_ai.enqueue(k,sid,m);
        IF TG_OP<>'UPDATE' OR OLD.status IS DISTINCT FROM NEW.status THEN
            IF TG_OP='DELETE' OR NEW.status IS DISTINCT FROM 'published' THEN
                DELETE FROM content_ai.jobs j USING public.messages msg
                 WHERE j.kind='message' AND j.source_id=msg.id::text AND msg.article_id=sid::bigint;
            ELSE
                INSERT INTO content_ai.jobs(kind,source_id)
                SELECT 'message',s.source_id FROM content_ai.sources s JOIN public.messages msg ON msg.id::text=s.source_id
                 WHERE s.kind='message' AND msg.article_id=sid::bigint ON CONFLICT DO NOTHING;
            END IF;
        END IF;
        -- Avoid a complete visibility lookup per image in a long post. A
        -- title, tag or category change cannot add or remove attachments.
        IF TG_OP<>'UPDATE' OR (OLD.status,OLD.cover_image_asset_id,OLD.cover_image,OLD.content)
            IS DISTINCT FROM (NEW.status,NEW.cover_image_asset_id,NEW.cover_image,NEW.content)
        THEN
            WITH visible AS MATERIALIZED (
                SELECT id FROM content_ai.inline_images WHERE article_id=sid::bigint
            ), revoked AS (
                DELETE FROM content_ai.jobs j USING public.article_assets x
                 WHERE j.kind='inline' AND j.source_id=x.id AND x.article_id=sid::bigint
                   AND NOT EXISTS (SELECT 1 FROM visible WHERE id=x.id)
            )
            INSERT INTO content_ai.jobs(kind,source_id)
                SELECT 'inline',id FROM visible ON CONFLICT DO NOTHING;
        END IF;
    ELSIF k='asset' THEN
        -- The same image and caption retain their topic labels when the
        -- author only changes a category. In particular an active topic
        -- search must not momentarily drop a just-edited card.
        IF TG_OP='UPDATE'
           AND (NEW.owner_id,NEW.article_id,NEW.asset_type,NEW.mime_type,NEW.storage_key,NEW.url)
               IS NOT DISTINCT FROM (OLD.owner_id,OLD.article_id,OLD.asset_type,OLD.mime_type,OLD.storage_key,OLD.url)
           AND (content_ai.safe_meta(NEW.metadata)-'category'-'categorySource')
             = (content_ai.safe_meta(OLD.metadata)-'category'-'categorySource')
           AND EXISTS (SELECT 1 FROM content_ai.sources WHERE kind='gallery' AND source_id=sid AND NOT unselected)
        THEN
            UPDATE content_ai.jobs SET automatic=false WHERE kind='gallery' AND source_id=sid AND state='ready';
            IF FOUND THEN RETURN NULL; END IF;
        END IF;
        PERFORM content_ai.enqueue('gallery',sid);
        PERFORM content_ai.enqueue('inline',sid);
        FOR related IN SELECT id::text FROM public.gallery_comments WHERE asset_id=sid LOOP
            PERFORM content_ai.enqueue('discussion',related,'',false);
        END LOOP;
    ELSE
        PERFORM content_ai.enqueue(k,sid);
        IF k='message' AND TG_OP<>'INSERT' THEN
            FOR related IN SELECT id::text FROM public.messages WHERE parent_id=sid::bigint LOOP
                PERFORM content_ai.enqueue(k,related,'',false);
            END LOOP;
        END IF;
    END IF;
    RETURN NULL;
END $$;

CREATE FUNCTION content_ai.card_selection() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
    IF current_setting('tsukuyomi.classifying',true)='yes' THEN RETURN NULL; END IF;
    IF current_setting('tsukuyomi.plaza_selection',true)='auto' THEN
        INSERT INTO content_ai.plaza_auto(message_id) VALUES(NEW.message_id) ON CONFLICT DO NOTHING;
    ELSE
        DELETE FROM content_ai.plaza_auto WHERE message_id=NEW.message_id;
    END IF;
    PERFORM content_ai.enqueue('message',NEW.message_id::text);
    RETURN NULL;
END $$;
CREATE TRIGGER ai_card_choice AFTER INSERT OR UPDATE OF category
ON public.plaza_cards FOR EACH ROW EXECUTE FUNCTION content_ai.card_selection();
CREATE TRIGGER ai_articles AFTER INSERT OR DELETE OR UPDATE OF title,excerpt,content,content_format,tags,category,status,cover_image,cover_image_asset_id
ON public.articles FOR EACH ROW EXECUTE FUNCTION content_ai.capture('article');
CREATE TRIGGER ai_images AFTER INSERT OR DELETE OR UPDATE OF metadata,owner_id,article_id,asset_type,mime_type,storage_key,url
ON public.article_assets FOR EACH ROW EXECUTE FUNCTION content_ai.capture('asset');
CREATE TRIGGER ai_pixels AFTER INSERT OR DELETE OR UPDATE OF title,description,pixels,palette,background_color,width,height,size
ON public.pixel_artworks FOR EACH ROW EXECUTE FUNCTION content_ai.capture('pixel');
CREATE TRIGGER ai_messages AFTER INSERT OR DELETE OR UPDATE OF status,content,parent_id,article_id
ON public.messages FOR EACH ROW EXECUTE FUNCTION content_ai.capture('message');
CREATE TRIGGER ai_discussion AFTER INSERT OR DELETE OR UPDATE OF status,content,asset_id
ON public.gallery_comments FOR EACH ROW EXECUTE FUNCTION content_ai.capture('discussion');
CREATE TRIGGER ai_public_chat AFTER INSERT OR DELETE OR UPDATE OF content,removed,channel
ON public.community_messages FOR EACH ROW EXECUTE FUNCTION content_ai.capture('chat');
CREATE TRIGGER ai_links AFTER INSERT OR DELETE OR UPDATE OF name,description,status
ON public.friend_links FOR EACH ROW EXECUTE FUNCTION content_ai.capture('link');

-- Seed only public identifiers, without any network or inference.
INSERT INTO content_ai.jobs (kind,source_id,automatic,priority)
SELECT kind,source_id,unselected,CASE kind WHEN 'article' THEN 10 WHEN 'gallery' THEN 11
    WHEN 'pixel' THEN 12 WHEN 'inline' THEN 13 ELSE 15 END
FROM content_ai.sources ON CONFLICT DO NOTHING;
INSERT INTO content_ai.article_auto(article_id)
SELECT source_id::bigint FROM content_ai.jobs WHERE kind='article' AND automatic ON CONFLICT DO NOTHING;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA content_ai FROM PUBLIC;
GRANT USAGE ON SCHEMA content_ai TO :"app_role";
GRANT SELECT ON content_ai.sources,content_ai.visible_images,content_ai.gallery,content_ai.inline_images TO :"app_role";
GRANT SELECT,INSERT,UPDATE,DELETE ON content_ai.jobs TO :"app_role";
GRANT SELECT,INSERT,UPDATE ON content_ai.worker TO :"app_role";
GRANT SELECT,INSERT,DELETE ON content_ai.plaza_auto,content_ai.article_auto TO :"app_role";
GRANT UPDATE(category) ON public.plaza_cards TO :"app_role";
GRANT USAGE ON SEQUENCE content_ai.revision TO :"app_role";
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA content_ai TO :"app_role";
COMMIT;
