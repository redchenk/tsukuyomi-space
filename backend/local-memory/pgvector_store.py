"""Account-scoped exact cosine searches and a retryable SQLite change journal."""
from collections import defaultdict
from contextlib import contextmanager
import struct
import uuid

import numpy as np
import psycopg
from psycopg.adapt import Dumper
from psycopg.pq import Format

MODEL = 'bge-small-zh-v1.5-onnx:46fbe35:512'
PRIVATE = 'memory'
PUBLIC = 'knowledge'


class Vector(bytes):
    """Native-endian 512 float32 values from the ONNX model or sqlite-vec."""


class VectorDumper(Dumper):
    format = Format.BINARY

    def dump(self, obj):
        values = np.frombuffer(obj, dtype=np.float32)
        if values.size != 512 or not np.isfinite(values).all() or not values.any():
            raise ValueError('INVALID_VECTOR')
        return struct.pack('!HH', 512, 0) + values.astype('>f4').tobytes()


def initialize_journal(db, collection):
    # Triggers also capture writes from the old service during an online import.
    db.executescript("""
        CREATE TABLE IF NOT EXISTS pgvector_origin(uuid TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS pgvector_pending(
            owner TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(owner,id)
        );
    """)
    if not db.execute('SELECT 1 FROM pgvector_origin').fetchone():
        db.execute('INSERT INTO pgvector_origin VALUES(?)', (str(uuid.uuid4()),))
        db.commit()
    if collection == PRIVATE:
        db.executescript("""
            CREATE TRIGGER IF NOT EXISTS pgvector_insert AFTER INSERT ON points BEGIN
                INSERT OR IGNORE INTO pgvector_pending VALUES(new.user_id,new.id); END;
            CREATE TRIGGER IF NOT EXISTS pgvector_delete AFTER DELETE ON points BEGIN
                INSERT OR IGNORE INTO pgvector_pending VALUES(old.user_id,old.id); END;
        """)
    else:
        db.executescript("""
            CREATE TRIGGER IF NOT EXISTS pgvector_embed AFTER UPDATE OF embedded ON chunks BEGIN
                INSERT OR IGNORE INTO pgvector_pending VALUES('',new.id); END;
            CREATE TRIGGER IF NOT EXISTS pgvector_delete AFTER DELETE ON chunks BEGIN
                INSERT OR IGNORE INTO pgvector_pending VALUES('',old.id); END;
        """)


PRIVATE_ROWS = """SELECT p.user_id,p.id,p.source_id,p.source_hash,p.chunk_id,p.payload,p.rowid,v.embedding
    FROM points p JOIN embeddings v ON v.rowid=p.rowid"""
PUBLIC_ROWS = """SELECT c.id,c.document_id,c.revision,d.kind,c.spoiler,v.embedding
    FROM chunks c JOIN documents d ON d.id=c.document_id AND d.ready=1 AND d.revision=c.revision
    JOIN vectors v ON v.rowid=c.rowid WHERE c.embedded=1"""

PRIVATE_PUT = """INSERT INTO room_search.memory_chunks
    SELECT %s,%s,%s,%s,%s,%s::jsonb,%s,%b FROM public.room_memories WHERE user_id=%s AND id=%s
    ON CONFLICT(owner_id,id) DO UPDATE SET source_id=excluded.source_id,source_hash=excluded.source_hash,
    chunk_id=excluded.chunk_id,payload=excluded.payload,position=excluded.position,embedding=excluded.embedding"""
PUBLIC_PUT = """INSERT INTO room_search.public_chunks VALUES (%s,%s,%s,%s,%s,%b)
    ON CONFLICT(id) DO UPDATE SET document_id=excluded.document_id,revision=excluded.revision,
    kind=excluded.kind,spoiler=excluded.spoiler,embedding=excluded.embedding"""


class PgVectors:
    database_error = psycopg.Error

    def __init__(self, dsn):
        self.dsn = dsn
        with psycopg.connect(dsn, connect_timeout=4) as conn:
            oid = conn.execute("SELECT 'public.vector'::regtype::oid").fetchone()[0]
        self.dumper = type('BoundVectorDumper', (VectorDumper,), {'oid': oid})

    @contextmanager
    def transaction(self):
        with psycopg.connect(self.dsn, connect_timeout=3, application_name='room_vector') as conn:
            conn.adapters.register_dumper(Vector, self.dumper)
            yield conn

    @staticmethod
    def scope(conn, owner):
        conn.execute("SELECT set_config('room_search.owner_id', %s, true)", (owner,))

    def write(self, conn, collection, rows):
        with conn.cursor() as cur:
            if collection == PRIVATE:
                groups = defaultdict(list)
                for row in rows:
                    groups[row[0]].append((*row[:-1], Vector(row[-1]), row[0], row[2]))
                for owner, group in groups.items():
                    self.scope(conn, owner)
                    cur.executemany(PRIVATE_PUT, group)
            else:
                cur.executemany(PUBLIC_PUT, [(*row[:4], bool(row[4]), Vector(row[5])) for row in rows])

    def check_ready(self, db, collection):
        origin = db.execute('SELECT uuid FROM pgvector_origin').fetchone()
        with self.transaction() as pg:
            state = pg.execute('SELECT model,source_uuid FROM room_search.index_state WHERE collection=%s',
                               (collection,)).fetchone()
        if not origin or state != (MODEL, origin[0]):
            raise RuntimeError('PGVECTOR_IMPORT_REQUIRED')

    def flush(self, db, collection):
        # Holding SQLite's writer reservation until acknowledgement prevents a
        # concurrent mutation from losing its journal entry. PG replay is idempotent.
        while True:
            if not db.execute('SELECT 1 FROM pgvector_pending LIMIT 1').fetchone():
                return
            db.execute('BEGIN IMMEDIATE')
            try:
                keys = db.execute('SELECT owner,id FROM pgvector_pending ORDER BY owner,id LIMIT 128').fetchall()
                with self.transaction() as pg:
                    rows = []
                    for owner, key in keys:
                        if collection == PRIVATE:
                            row = db.execute(PRIVATE_ROWS + ' WHERE p.user_id=? AND p.id=?', (owner, key)).fetchone()
                            if not row:
                                self.scope(pg, owner)
                                pg.execute('DELETE FROM room_search.memory_chunks WHERE owner_id=%s AND id=%s', (owner, key))
                        else:
                            row = db.execute(PUBLIC_ROWS + ' AND c.id=?', (key,)).fetchone()
                            if not row:
                                pg.execute('DELETE FROM room_search.public_chunks WHERE id=%s', (key,))
                        if row:
                            rows.append(tuple(row))
                    self.write(pg, collection, rows)
                db.executemany('DELETE FROM pgvector_pending WHERE owner=? AND id=?', keys)
                db.commit()
            except BaseException:
                db.rollback()
                raise

    def retire_sources(self, db):
        # Account deletion may cascade away the original worker job. The durable
        # database trigger retains just the source keys until the mirror is clean.
        with self.transaction() as pg:
            retired = pg.execute("""SELECT owner_id,source_id FROM room_search.retired_sources
                ORDER BY owner_id,source_id LIMIT 100 FOR UPDATE SKIP LOCKED""").fetchall()
            for owner, source in retired:
                if not pg.execute('SELECT 1 FROM public.room_memories WHERE id=%s AND user_id=%s', (source, owner)).fetchone():
                    with db:
                        db.execute("""DELETE FROM embeddings WHERE rowid IN
                            (SELECT rowid FROM points WHERE user_id=? AND source_id=?)""", (owner, source))
                        db.execute('DELETE FROM points WHERE user_id=? AND source_id=?', (owner, source))
                pg.execute('DELETE FROM room_search.retired_sources WHERE owner_id=%s AND source_id=%s', (owner, source))

    def search_private(self, owner, blob, limit):
        with self.transaction() as pg:
            self.scope(pg, owner)
            rows = pg.execute("""SELECT id,payload,embedding <=> %b AS distance FROM room_search.memory_chunks
                WHERE owner_id=%s ORDER BY distance,id LIMIT %s""", (Vector(blob), owner, limit)).fetchall()
        results = []
        for pid, payload, distance in rows:
            if payload.get('user_id') != owner:
                raise ValueError('OWNER_MISMATCH')
            score = max(0, min(1, 1 - distance))
            results.append({'id': pid, 'payload': {**payload, 'similarity': score}, 'score': score})
        return results

    def list_private(self, owner, limit):
        with self.transaction() as pg:
            self.scope(pg, owner)
            rows = pg.execute("""SELECT id,payload FROM room_search.memory_chunks
                WHERE owner_id=%s ORDER BY position DESC,id LIMIT %s""", (owner, limit)).fetchall()
        return [{'id': key, 'payload': payload} for key, payload in rows]

    def search_public(self, db, vector, spoilers, scope):
        with self.transaction() as pg:
            hits = pg.execute("""SELECT id,revision,embedding <=> %b AS distance FROM room_search.public_chunks
                WHERE (%s OR NOT spoiler) AND (%s <> 'guide' OR kind <> 'wiki')
                AND (%s <> 'character' OR starts_with(document_id,'wiki:character/')) ORDER BY distance,id LIMIT 40""",
                (Vector(np.asarray(vector, dtype=np.float32).tobytes()), spoilers, scope, scope)).fetchall()
        found = []
        for key, revision, distance in hits:
            row = db.execute("""SELECT c.rowid,c.*,d.title,d.url,d.kind,d.updated_at FROM chunks c
                JOIN documents d ON d.id=c.document_id AND d.revision=c.revision
                WHERE c.id=? AND c.revision=? AND d.ready=1 AND (? OR c.spoiler=0) AND (? <> 'guide' OR d.kind<>'wiki') AND (? <> 'character' OR substr(d.id,1,15)='wiki:character/')""",
                (key, revision, int(spoilers), scope, scope)).fetchone()
            if row:
                found.append({**dict(row), 'distance': distance})
        return found

