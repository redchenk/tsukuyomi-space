'use strict';

// Run beside a consistent SQLite backup, with an empty PostgreSQL database as the target.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');
const {PostgresConnection} = require('../backend/db/postgres/connection');
const identities = require('../backend/db/postgres/identity-columns.json');
const root = path.join(__dirname, '../backend/db/postgres');
const orderTables = new Set(['room_chat_messages','room_memories','room_turn_analysis','room_relationship_events','room_memory_jobs','account_deletion_requests']);
const identifier = value => '"' + value.replace(/"/g, '""') + '"';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

function importDatabase(file, url) {
    if (!file || !url) throw new Error('Expected SQLite snapshot path and DATABASE_URL');
    const source = new Database(file, {readonly:true, fileMustExist:true});
    const target = new PostgresConnection(url);
    const client = target.client;
    const run = (sql, args) => client.querySync(sql, args);
    const asParam = value => value == null ? null : String(value);
    try {
        source.exec('BEGIN');
        const versions = source.prepare('SELECT version FROM schema_migrations ORDER BY version').pluck().all();
        const withPasskeys = versions.length === 65;
        const withAfdian = versions.length === 64 || withPasskeys;
        const withFactors = versions.length === 63 || withAfdian;
        const withDiscussion = versions.length === 62 || withFactors;
        if ((!withDiscussion && versions.length !== 61) || versions.some((v,i) => v !== String(i+1).padStart(3,'0'))) throw new Error('Source migrations differ from domestic baseline 001–061, 001–062, 001–063, 001–064 or 001–065');
        if (source.pragma('foreign_key_check').length || source.pragma('integrity_check',{simple:true}) !== 'ok') throw new Error('Source integrity check failed');
        run('BEGIN');
        run("SET LOCAL statement_timeout=0; SET LOCAL lock_timeout='5s'");
        run("SELECT pg_advisory_xact_lock(hashtext('tsukuyomi-pg-import'))");
        if (run("SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1").length) throw new Error('Target must be an empty database');
        const [tables, finish] = fs.readFileSync(path.join(root,'schema.sql'),'utf8').split('-- Add foreign keys after snapshot data is loaded.');
        if (!finish) throw new Error('Incomplete schema definition');
        const [discussion, relations] = fs.readFileSync(path.join(root,'062_gallery_discussion.sql'),'utf8')
            .split('-- Apply relations after the snapshot rows are loaded.');
        if (!relations) throw new Error('Incomplete gallery schema');
        run(tables);
        if (withDiscussion) run(discussion);
        const [factors, factorRelations] = fs.readFileSync(path.join(root, '063_user_two_factor.sql'), 'utf8')
            .split('-- Apply relations after the snapshot rows are loaded.');
        if (!factorRelations) throw new Error('Incomplete two-factor schema');
        if (withFactors) run(factors);
        const [afdian, afdianRelations] = fs.readFileSync(path.join(root, '064_afdian_orders.sql'), 'utf8')
            .split('-- Apply relations after the snapshot rows are loaded.');
        if (!afdianRelations) throw new Error('Incomplete Afdian schema');
        if (withAfdian) run(afdian);
        const [keys, keyRelations] = fs.readFileSync(path.join(root, '065_user_passkeys.sql'), 'utf8')
            .split('-- Apply relations after the snapshot rows are loaded.');
        if (!keyRelations) throw new Error('Incomplete passkey schema');
        if (withPasskeys) run(keys);
        run(fs.readFileSync(path.join(root,'functions.sql'),'utf8'));
        const tableNames = source.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all();
        const targetNames = run("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").map(r=>r.tablename);
        if (JSON.stringify(tableNames) !== JSON.stringify(targetNames)) throw new Error('Source and target table inventories differ');
        let total = 0;
        for (const name of tableNames) {
            const meta = source.prepare('SELECT name,type FROM pragma_table_xinfo(?) ORDER BY cid').all(name);
            const cols = meta.map(c=>c.name);
            const select = cols.map(identifier);
            if (orderTables.has(name)) {
                cols.push('site_row_order');
                select.push('rowid AS site_row_order');
            }
            const names = cols.map(identifier).join(',');
            const canonical = row => hash(JSON.stringify(cols.map(k=>asParam(row[k]))));
            const expected = [], actual = [], batch = [];
            function flush() {
                if (!batch.length) return;
                let idx=0;
                const cells = batch.map(()=>'('+cols.map(()=>'$'+(++idx)).join(',')+')');
                run('INSERT INTO '+identifier(name)+' ('+names+') VALUES '+cells.join(','),batch.flatMap(row=>cols.map(k=>asParam(row[k]))));
                batch.length=0;
            }
            let bytes = 0;
            for (const row of source.prepare('SELECT '+select.join(',')+' FROM '+identifier(name)).safeIntegers(true).iterate()) {
                if (Object.values(row).some(value => Buffer.isBuffer(value))) throw new Error('Unexpected binary value in '+name+'; explicit mapping required');
                expected.push(canonical(row));
                batch.push(row);
                bytes += cols.reduce((n,k)=>n + (typeof row[k] === 'string' ? Buffer.byteLength(row[k]) : 16),0);
                if (batch.length>=100 || bytes>=1024*1024) {flush();bytes=0;}
            }
            flush();
            run('DECLARE verify_rows NO SCROLL CURSOR FOR SELECT '+names+' FROM '+identifier(name));
            for (;;) {
                const rows=run('FETCH 100 FROM verify_rows');
                if (!rows.length) break;
                actual.push(...rows.map(canonical));
            }
            run('CLOSE verify_rows');
            if (expected.length !== actual.length || hash(expected.sort().join('')) !== hash(actual.sort().join(''))) {
                throw new Error('Content verification failed for '+name);
            }
            for (const col of [identities[name],orderTables.has(name)?'site_row_order':null].filter(Boolean)) {
                const seq = run('SELECT pg_get_serial_sequence($1,$2) AS seq',[name,col])[0].seq;
                const last = source.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').safeIntegers(true).get(name)?.seq || 0n;
                const max = BigInt(run('SELECT coalesce(max('+identifier(col)+'),0)::text AS n FROM '+identifier(name))[0].n);
                const next = col===identities[name] && last>max ? last : max;
                run('SELECT setval($1::regclass,$2::bigint,$3::boolean)',[seq,String(next>0n?next:1n),next>0n?'true':'false']);
            }
            total+=actual.length;
        }
        // Build derived search values before installing article change triggers.
        for (const row of run('SELECT id FROM articles')) target.refreshArticle(row.id);
        run(finish);
        if (!withDiscussion) {
            run(discussion);
            run("INSERT INTO schema_migrations(version, name) VALUES ('062','gallery_discussion')");
        }
        run(relations);
        if (!withFactors) {
            run(factors);
            run("INSERT INTO schema_migrations(version, name) VALUES ('063','user_two_factor')");
        }
        run(factorRelations);
        if (!withAfdian) {
            run(afdian);
            run("INSERT INTO schema_migrations(version, name) VALUES ('064','afdian_orders')");
        }
        run(afdianRelations);
        if (!withPasskeys) {
            run(keys);
            run("INSERT INTO schema_migrations(version, name) VALUES ('065','user_passkeys')");
        }
        run(keyRelations);
        run("CREATE TABLE site_pg_baseline (version text PRIMARY KEY, installed_at timestamptz NOT NULL DEFAULT now()); INSERT INTO site_pg_baseline(version) VALUES ('061-pg-1')");
        run('COMMIT');
        console.log('Imported and verified '+tableNames.length+' tables, '+total+' rows and all foreign keys.');
    } catch (error) {
        if (target.inTransaction) run('ROLLBACK');
        throw error;
    } finally {
        source.close();
        target.close();
    }
}
if (require.main===module) importDatabase(process.argv[2],process.env.DATABASE_URL);
module.exports={importDatabase};
