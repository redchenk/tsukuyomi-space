"""Open the private write journal and sqlite-vec rollback index."""
import sqlite3
import sqlite_vec


def open_index(path):
    conn = sqlite3.connect(path, check_same_thread=False, timeout=1)
    conn.enable_load_extension(True)
    sqlite_vec.load(conn)
    conn.enable_load_extension(False)
    conn.executescript("""
PRAGMA journal_mode=WAL;
PRAGMA cache_size=-4096;
PRAGMA mmap_size=0;
CREATE TABLE IF NOT EXISTS points(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,source_id TEXT NOT NULL,source_hash TEXT NOT NULL,chunk_id INTEGER NOT NULL,payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS points_owner ON points(user_id,source_id);
CREATE VIRTUAL TABLE IF NOT EXISTS embeddings USING vec0(user_id TEXT PARTITION KEY,embedding FLOAT[512] distance_metric=cosine,chunk_size=64);
    """)
    return conn
