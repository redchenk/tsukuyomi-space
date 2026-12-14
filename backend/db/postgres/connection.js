'use strict';

const NativeClient = require('pg-native');
const {compile} = require('./statements');
const { createRequire } = require('node:module');
const defaultTypes = createRequire(require.resolve('pg-native'))('pg-types');

// libpq owns an embedded uv_poll_t. Its finish() starts uv_close(), whose
// close callbacks run after Node's check phase. Retain the native wrapper
// through that phase, including in short, synchronous import / check scripts.
const closing = new Set();
function endClient(client) {
    if (!client || closing.has(client)) return;
    closing.add(client);
    client.end(() => setImmediate(() => closing.delete(client)));
}

class PostgresConnection {
    constructor(url) {
        this.dialect = 'postgres';
        this.depth = 0;
        this.url = url;
        this.connect();
    }

    connect() {
        const client = new NativeClient({types: {
            getTypeParser(oid) {
                if (oid === 20 || oid === 1700) return value => value;
                if (oid === 16) return value => value === 't' ? 1 : 0;
                return defaultTypes.getTypeParser(oid);
            }
        }});
        try {
            client.connectSync(this.url);
            client.querySync("SET TIME ZONE 'UTC'; SET statement_timeout='20s'; SET lock_timeout='5s'; SET idle_in_transaction_session_timeout='30s'; SET synchronous_commit=on;");
        } catch (error) {
            this.reconnect = true;
            endClient(client);
            throw error;
        }
        endClient(this.client);
        this.client = client;
        this.reconnect = false;
    }

    get inTransaction() {
        return Boolean(this.client) && !this.reconnect && ['T', 'E'].includes(this.client.getTransactionStatus());
    }

    query(sql, values = [], exact = false) {
        if (this.reconnect) {
            // A lost COMMIT can have an unknown outcome. Reconnect only for the next operation.
            if (this.depth && !sql.startsWith('BEGIN ')) throw new Error('Database transaction lost its connection');
            this.connect();
        }
        const params = values.map(value => {
            if (value === null || value === undefined) return null;
            if (Buffer.isBuffer(value)) return '\\x' + value.toString('hex');
            return String(value);
        });
        let rows;
        try {
            rows = this.client.querySync(sql, params.length ? params : undefined);
        } catch (cause) {
            const fields = this.client.pq.resultErrorFields() || {};
            if (!this.client.getTransactionStatus() || fields.sqlState?.startsWith('08') || ['57P01','57P02','57P03'].includes(fields.sqlState)) this.reconnect = true;
            const error = new Error(fields.messagePrimary || 'PostgreSQL query failed');
            error.sqlState = fields.sqlState;
            error.code = fields.sqlState;
            if (fields.sqlState === '23505') {
                error.code = 'SQLITE_CONSTRAINT_UNIQUE';
                error.message = 'UNIQUE constraint failed: ' + (fields.constraintName || 'unique key');
            }
            if (process.env.NODE_ENV === 'test' && fields.sqlState && !['23505','23514','23503'].includes(fields.sqlState)) {
                console.error('PostgreSQL statement', fields.sqlState, sql.replace(/'(?:''|[^'])*'/g,"'…'").slice(0,650));
            }
            throw error;
        }
        const changes = Number(this.client.pq.cmdTuples() || 0);
        const integral = [];
        for (let i = 0; i < this.client.pq.nfields(); i++) {
            const oid = this.client.pq.ftype(i);
            if (oid === 20 || oid === 1700) integral.push(this.client.pq.fname(i));
        }
        for (const row of rows) {
            for (const field of integral) {
                const value = row[field];
                if (value == null) continue;
                if (exact && /^-?\d+$/.test(value)) row[field] = BigInt(value);
                else {
                    const number = Number(value);
                    if (/^-?\d+$/.test(value) && !Number.isSafeInteger(number)) throw new RangeError('PostgreSQL integer exceeds JavaScript safe range');
                    row[field] = number;
                }
            }
            for (const name of ['site_row_order','site_quality','site_routine','site_noindex','site_excerpt']) delete row[name];
        }
        return {rows, changes};
    }

    prepare(source) {
        const read = compile(source, false);

        const db = this;
        let exact = false;
        const bind = args => {
            const values = args.flat(1);
            if (!read.bindings.some(Boolean)) return values;
            const named = values.find(v => v && typeof v === 'object' && !Buffer.isBuffer(v)) || {};
            const positional = values.filter(v => v !== named);
            let position = 0;
            return read.bindings.map(name => {
                if (!name) return positional[position++];
                if (!Object.hasOwn(named, name)) throw new RangeError('Missing query parameter ' + name);
                return named[name];
            });
        };
        const fetch = args => db.query(read.sql, bind(args), exact).rows;
        return {
            safeIntegers(enabled = true) { exact = enabled; return this; },
            get(...args) { return fetch(args)[0]; },
            all(...args) { return fetch(args); },
            iterate(...args) { return fetch(args)[Symbol.iterator](); },
            run(...args) {
                const write = compile(source, true);
                const sql = write.sql;
                const touchesArticle = /^INSERT\s+INTO\s+articles\b/i.test(sql) ||
                    /^UPDATE\s+articles\s+SET\b/i.test(sql) && /\b(?:title|category|content|excerpt|content_format|cover_image|cover_image_asset_id)\s*=/i.test(sql.split(/\bWHERE\b/i)[0]);
                const perform = () => {
                    const result = db.query(touchesArticle && !write.key ? sql + ' RETURNING id' : sql, bind(args), exact);
                    if (touchesArticle) for (const row of result.rows) db.refreshArticle(row.id);
                    return {changes: result.changes, lastInsertRowid: write.key ? result.rows[0]?.[write.key] : undefined};
                };
                return touchesArticle && !db.inTransaction ? db.transaction(perform)() : perform();
            }
        };
    }

    refreshArticle(id) {
        const row = this.query('SELECT title,category,content,excerpt,content_format,cover_image,cover_image_asset_id FROM articles WHERE id=$1', [id]).rows[0];
        if (!row) return;
        const {routineReason} = require('../../services/article-content-policy');
        const {contentQuality} = require('../../services/article-ranking');
        const {summarizeArticle} = require('../../services/article-summary');
        const {articleNoindex} = require('../../seo/article-search');
        this.query('UPDATE articles SET site_routine=$1,site_quality=$2,site_excerpt=$3,site_noindex=$4 WHERE id=$5',
            [Number(Boolean(routineReason(row))),contentQuality(row.content,row.content_format),summarizeArticle(row.content,row.content_format),Number(articleNoindex(row)),id]);
    }

    transaction(action) {
        const db = this;
        function run(...args) {
            const outer = !db.inTransaction;
            const savepoint = 'site_nested_' + (++db.depth);
            try {
                for (let attempt = 0; ; attempt++) {
                    db.query(outer ? 'BEGIN ISOLATION LEVEL SERIALIZABLE' : 'SAVEPOINT ' + savepoint);
                    try {
                        const value = action(...args);
                        if (value && typeof value.then === 'function') throw new TypeError('Database transaction callback must be synchronous');
                        db.query(outer ? 'COMMIT' : 'RELEASE SAVEPOINT ' + savepoint);
                        return value;
                    } catch (error) {
                        if (db.inTransaction) {
                            if (outer) db.query('ROLLBACK');
                            else {
                                db.query('ROLLBACK TO SAVEPOINT ' + savepoint);
                                db.query('RELEASE SAVEPOINT ' + savepoint);
                            }
                        }
                        if (!outer || attempt >= 2 || !['40001','40P01'].includes(error.sqlState)) throw error;
                    }
                }
            } finally { db.depth--; }
        }
        run.immediate = run;
        run.deferred = run;
        run.exclusive = run;
        return run;
    }

    exec(source) { return this.query(compile(source, false).sql); }

    pragma(name) {
        if (name === 'synchronous = FULL') return this.query('SET synchronous_commit=on');
        if (/^busy_timeout\s*=\s*\d+$/i.test(name)) return this.query("SET lock_timeout='" + Number(name.split('=')[1]) + "ms'");
        if (/^cache_size\s*=\s*-\d+$/i.test(name)) return;
        throw new Error('Unsupported database setting: ' + name);
    }

    close() {
        endClient(this.client);
        this.client = null;
    }
}

module.exports = {PostgresConnection};
