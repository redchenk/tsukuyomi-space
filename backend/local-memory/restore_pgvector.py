"""Rebuild local sidecar files from one restored PostgreSQL snapshot, without inference."""
import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import subprocess
import tempfile

import numpy as np
import sqlite_vec

from knowledge_store import KnowledgeStore
from pgvector_store import MODEL, PgVectors, initialize_journal
from private_index import open_index


def float_bytes(binary):
    return np.frombuffer(binary, dtype='>f4', offset=4).astype(np.float32).tobytes()


def identify(db, collection, state):
    initialize_journal(db, collection)
    with db:
        db.execute('UPDATE pgvector_origin SET uuid=?', (state[collection],))
    db.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
        raise RuntimeError('SQLITE_CHECK_FAILED')


def restore(directory):
    pg = PgVectors(os.environ['ROOM_VECTOR_DSN'])
    with pg.transaction() as conn:
        conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
        snapshot = conn.execute('SELECT pg_export_snapshot()').fetchone()[0]
        state = dict(conn.execute('SELECT collection,source_uuid FROM room_search.index_state WHERE model=%s', (MODEL,)))
        if set(state) != {'memory', 'knowledge'}:
            raise ValueError('MODEL_OR_INDEX_STATE_MISMATCH')
        points = 0
        with closing(open_index(directory / 'vectors.db')) as private:
            owners = conn.execute('SELECT DISTINCT user_id FROM public.room_memories').fetchall()
            for (owner,) in owners:
                pg.scope(conn, owner)
                with conn.cursor(name='owned_chunks') as cur, private:
                    cur.execute("""SELECT position,id,owner_id,source_id,source_hash,chunk_id,payload,public.vector_send(embedding)
                        FROM room_search.memory_chunks WHERE owner_id=%s ORDER BY position""", (owner,))
                    for pos, key, user, src, ver, chunk, payload, blob in cur:
                        private.execute('INSERT INTO points(rowid,id,user_id,source_id,source_hash,chunk_id,payload) VALUES(?,?,?,?,?,?,?)',
                                        (pos, key, user, src, ver, chunk, json.dumps(payload, ensure_ascii=False)))
                        private.execute('INSERT INTO embeddings(rowid,user_id,embedding) VALUES(?,?,?)', (pos, user, float_bytes(blob)))
                        points += 1
            identify(private, 'memory', state)

        public = KnowledgeStore(str(directory / 'knowledge.db'), None, sqlite_vec.load)
        with closing(public.connection()) as knowledge:
            exporter = Path(__file__).resolve().parents[2] / 'scripts/export-room-public-index.cjs'
            with subprocess.Popen(['node', str(exporter), snapshot], stdout=subprocess.PIPE) as proc:
                for line in proc.stdout:
                    public.put(json.loads(line))
                if proc.wait():
                    raise RuntimeError('PUBLIC_EXPORT_FAILED')
            count = 0
            with conn.cursor(name='public_vectors') as cur, knowledge:
                cur.execute('SELECT id,revision,public.vector_send(embedding) FROM room_search.public_chunks')
                for key, revision, blob in cur:
                    row = knowledge.execute('SELECT rowid FROM chunks WHERE id=? AND revision=?', (key, revision)).fetchone()
                    if row:
                        knowledge.execute('INSERT INTO vectors(rowid,embedding) VALUES(?,?)', (row[0], float_bytes(blob)))
                        knowledge.execute('UPDATE chunks SET embedded=1 WHERE rowid=?', (row[0],))
                        count += 1
            pending = knowledge.execute('SELECT count(*) FROM chunks WHERE embedded=0').fetchone()[0]
            identify(knowledge, 'knowledge', state)
    return {'privateChunks': points, 'publicEmbeddings': count, 'publicChunksToIndex': pending}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path, help='New output directory in an existing private parent')
    target = parser.parse_args().directory.resolve()
    os.umask(0o077)
    if target.exists():
        raise SystemExit('Choose a new directory')
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        output = Path(temp) / 'restored'
        output.mkdir()
        result = restore(output)
        output.rename(target)
    print(json.dumps(result))

