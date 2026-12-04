"""Exercise RLS and journal replay with synthetic vectors in an initialized test DB."""
import os
import sqlite3
import sys
import uuid
from contextlib import contextmanager
from pathlib import Path

import numpy as np
import psycopg
import sqlite_vec

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend/local-memory'))
from pgvector_store import PgVectors, PRIVATE, initialize_journal


def verify():
    pg = PgVectors(os.environ['ROOM_VECTOR_DSN'])
    db = sqlite3.connect(':memory:')
    db.enable_load_extension(True)
    sqlite_vec.load(db)
    db.enable_load_extension(False)
    db.executescript("""
        CREATE TABLE points(id TEXT PRIMARY KEY,user_id TEXT,source_id TEXT,source_hash TEXT,chunk_id INTEGER,payload TEXT);
        CREATE VIRTUAL TABLE embeddings USING vec0(user_id TEXT PARTITION KEY,embedding FLOAT[512] distance_metric=cosine);
    """)
    initialize_journal(db, PRIVATE)
    # The acceptance harness creates its own business account and source.
    owner = os.environ['ROOM_TEST_VECTOR_OWNER']
    source = os.environ['ROOM_TEST_VECTOR_SOURCE']
    key = str(uuid.uuid4())
    blob = np.ones(512, dtype=np.float32).tobytes()
    import json
    payload = {'user_id': owner, 'sourceId': source, 'sourceHash': 'v1', 'chunkId': 0}
    with db:
        cur = db.execute('INSERT INTO points VALUES(?,?,?,?,?,?)', (key, owner, source, 'v1', 0, json.dumps(payload)))
        db.execute('INSERT INTO embeddings(rowid,user_id,embedding) VALUES(?,?,?)', (cur.lastrowid, owner, blob))
    try:
        @contextmanager
        def outage():
            raise psycopg.OperationalError('synthetic outage')
            yield

        from unittest.mock import patch
        with patch.object(pg, 'transaction', outage):
            try:
                pg.flush(db, PRIVATE)
            except psycopg.OperationalError:
                pass
            else:
                raise AssertionError('write should fail')
        assert db.execute('SELECT count(*) FROM pgvector_pending').fetchone()[0] == 1
        pg.flush(db, PRIVATE)
        pg.flush(db, PRIVATE)
        assert any(r['id'] == key for r in pg.search_private(owner, blob, 4))
        with pg.transaction() as conn:
            assert conn.execute('SELECT count(*) FROM room_search.memory_chunks').fetchone()[0] == 0
            pg.scope(conn, str(uuid.uuid4()))
            assert conn.execute('SELECT count(*) FROM room_search.memory_chunks WHERE id=%s', (key,)).fetchone()[0] == 0
            assert conn.execute('DELETE FROM room_search.memory_chunks WHERE id=%s', (key,)).rowcount == 0
        with db:
            db.execute('DELETE FROM embeddings')
            db.execute('DELETE FROM points')
        pg.flush(db, PRIVATE)
        assert all(r['id'] != key for r in pg.list_private(owner, 100))
    finally:
        with pg.transaction() as conn:
            pg.scope(conn, owner)
            conn.execute('DELETE FROM room_search.memory_chunks WHERE owner_id=%s AND id=%s', (owner,key))
        db.close()
    print('Passed owner isolation, unavailable database, idempotent replay and deletion.')


if __name__ == '__main__':
    verify()

