"""Online initial load from the local ONNX index. Emits aggregate counts only."""
import hashlib
import json
import os
import sqlite3
from pathlib import Path

import numpy as np
import sqlite_vec

from pgvector_store import MODEL, PRIVATE, PUBLIC, PRIVATE_ROWS, PUBLIC_ROWS, PgVectors, initialize_journal


def fingerprint(digests, row, private):
    owner = row[0] if private else ''
    digest = digests.setdefault(owner, hashlib.sha256())
    fields = list(row[:-1])
    if private:
        if isinstance(fields[5], str):
            fields[5] = json.loads(fields[5])
    else:
        fields[4] = bool(fields[4])
    digest.update(json.dumps(fields, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode())
    digest.update(b'\x00')
    digest.update(row[-1])


def import_collection(pg, path, collection):
    db = sqlite3.connect(Path(path).resolve().as_uri() + '?mode=rw', uri=True, timeout=15)
    db.enable_load_extension(True)
    sqlite_vec.load(db)
    db.enable_load_extension(False)
    initialize_journal(db, collection)
    origin = db.execute('SELECT uuid FROM pgvector_origin').fetchone()[0]
    private = collection == PRIVATE
    with pg.transaction() as guard:
        if not guard.execute("SELECT pg_try_advisory_xact_lock(hashtext('room_pgvector_import'),hashtext(%s))", (collection,)).fetchone()[0]:
            raise RuntimeError('IMPORT_IN_PROGRESS')
        with pg.transaction() as conn:
            state = conn.execute('SELECT model,source_uuid FROM room_search.index_state WHERE collection=%s', (collection,)).fetchone()
            if state and state[1] != origin:
                raise RuntimeError('DIFFERENT_INDEX_ORIGIN')
            if state and state[0] == MODEL:
                db.close()
                print(collection, 'already verified', flush=True)
                return
            conn.execute("""INSERT INTO room_search.index_state VALUES(%s,'loading',%s)
                ON CONFLICT(collection) DO NOTHING""", (collection, origin))
        pg.flush(db, collection)
        db.execute('BEGIN')
        expected, actual, copied = {}, {}, 0
        query = PRIVATE_ROWS + ' ORDER BY p.user_id,p.id' if private else PUBLIC_ROWS + ' ORDER BY c.id'
        total = db.execute('SELECT count(*) FROM points' if private else 'SELECT count(*) FROM chunks WHERE embedded=1').fetchone()[0]
        cursor = db.execute(query)
        while batch := cursor.fetchmany(512):
            with pg.transaction() as conn:
                pg.write(conn, collection, batch)
            for row in batch:
                fingerprint(expected, row, private)
            copied += len(batch)
        if copied != total:
            raise RuntimeError('SOURCE_EMBEDDING_COUNT_MISMATCH')
        # Verify the vector bytes fetched back from PostgreSQL, as well as all source identities and payloads.
        with pg.transaction() as conn:
            for owner in expected:
                if private:
                    pg.scope(conn, owner)
                    result = conn.execute("""SELECT owner_id,id,source_id,source_hash,chunk_id,payload,position,
                        public.vector_send(embedding) FROM room_search.memory_chunks WHERE owner_id=%s ORDER BY id COLLATE "C" """, (owner,))
                else:
                    result = conn.execute("""SELECT id,document_id,revision,kind,spoiler,public.vector_send(embedding)
                        FROM room_search.public_chunks ORDER BY id COLLATE "C" """)
                for row in result:
                    values = np.frombuffer(row[-1], dtype='>f4', offset=4).astype(np.float32)
                    fingerprint(actual, (*row[:-1], values.tobytes()), private)
        if {k: v.digest() for k, v in expected.items()} != {k: v.digest() for k, v in actual.items()}:
            raise RuntimeError('PGVECTOR_FINGERPRINT_MISMATCH')
        db.commit()
        pg.flush(db, collection)
        with pg.transaction() as conn:
            conn.execute('UPDATE room_search.index_state SET model=%s WHERE collection=%s', (MODEL, collection))
    db.close()
    print(collection, 'verified chunks', copied, 'owners' if private else 'collections', len(expected), flush=True)


if __name__ == '__main__':
    store = PgVectors(os.environ['ROOM_VECTOR_DSN'])
    private_db = os.environ.get('ROOM_LOCAL_VECTOR_DB', '/var/lib/tsukuyomi-space/local-memory/vectors.db')
    import_collection(store, private_db, PRIVATE)
    import_collection(store, os.environ.get('SITE_KNOWLEDGE_DB', str(Path(private_db).with_name('knowledge.db'))), PUBLIC)
