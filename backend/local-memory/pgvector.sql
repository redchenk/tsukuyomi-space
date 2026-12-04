-- Apply as the database administrator. Grant DML to the sidecar role separately.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE SCHEMA IF NOT EXISTS room_search;
REVOKE ALL ON SCHEMA room_search FROM PUBLIC;
CREATE TABLE IF NOT EXISTS room_search.memory_chunks (
    owner_id text NOT NULL,
    id text NOT NULL,
    source_id text NOT NULL,
    source_hash text NOT NULL,
    chunk_id integer NOT NULL,
    payload jsonb NOT NULL,
    position bigint NOT NULL,
    embedding public.vector(512) NOT NULL,
    PRIMARY KEY (owner_id, id),
    CHECK (payload ?& ARRAY['user_id','sourceId','sourceHash','chunkId']
           AND payload->>'user_id' = owner_id AND payload->>'sourceId' = source_id
           AND payload->>'sourceHash' = source_hash AND (payload->>'chunkId')::integer = chunk_id)
);
ALTER TABLE room_search.memory_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_search.memory_chunks FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='room_search' AND tablename='memory_chunks' AND policyname='owner_scope') THEN
        CREATE POLICY owner_scope ON room_search.memory_chunks
            USING (owner_id = nullif(current_setting('room_search.owner_id', true),''))
            WITH CHECK (owner_id = nullif(current_setting('room_search.owner_id', true),''));
    END IF;
END $$;
CREATE TABLE IF NOT EXISTS room_search.public_chunks (
    id text PRIMARY KEY,
    document_id text NOT NULL,
    revision text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('guide','article','wiki')),
    spoiler boolean NOT NULL,
    embedding public.vector(512) NOT NULL
);
CREATE TABLE IF NOT EXISTS room_search.index_state (
    collection text PRIMARY KEY,
    model text NOT NULL,
    source_uuid text NOT NULL
);


-- Source ids are global primary keys. Cascading deletion also works if account
-- removal cancels pending worker jobs. The sidecar may see only the two keys.
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='room_search.memory_chunks'::regclass AND conname='memory_source_fk') THEN
        ALTER TABLE room_search.memory_chunks ADD CONSTRAINT memory_source_fk
            FOREIGN KEY (source_id) REFERENCES public.room_memories(id) ON DELETE CASCADE;
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS memory_chunk_source ON room_search.memory_chunks(source_id);

CREATE TABLE IF NOT EXISTS room_search.retired_sources (
    owner_id text NOT NULL, source_id text NOT NULL, PRIMARY KEY(owner_id,source_id)
);
CREATE OR REPLACE FUNCTION room_search.remember_deleted_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO room_search.retired_sources VALUES(OLD.user_id, OLD.id) ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION room_search.remember_deleted_source() FROM PUBLIC;
CREATE OR REPLACE TRIGGER room_search_retire AFTER DELETE ON public.room_memories
    FOR EACH ROW EXECUTE FUNCTION room_search.remember_deleted_source();
