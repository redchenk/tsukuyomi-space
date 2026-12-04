const config = require('../config');

let db;

function getDb() {
    if (!db) {
        if (process.env.DATABASE_URL) {
            const { PostgresConnection } = require('./postgres/connection');
            db = new PostgresConnection(process.env.DATABASE_URL);
            return db;
        }
        if (process.env.SITE_DB_ENGINE === 'postgres') throw new Error('DATABASE_URL is required for PostgreSQL');
        const Database = require('better-sqlite3');
        db = new Database(config.dbPath);
        db.pragma('journal_mode = WAL');
        db.pragma('synchronous = NORMAL');
        db.pragma('busy_timeout = 5000');
        db.pragma('foreign_keys = ON');
    }
    return db;
}

module.exports = getDb();
module.exports.getDb = getDb;
