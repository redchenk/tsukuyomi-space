'use strict';

// Opt-in integration test with a disposable, socket-only PostgreSQL 17 cluster.
// Run as an unprivileged user with pg-native and PostgreSQL tools on PATH.
// Never connect to a URL, data directory or PGSERVICE from the caller.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createJobs } = require('../../backend/content-ai/jobs');
const { selection, rememberSelection } = require('../../backend/content-ai/selection');
const root = path.resolve(__dirname, '../..');

function verify(db) {
    const api = require('../../backend/services/content-analysis');
    const q = (sql, ...values) => db.query(sql, values).rows;
    const one = (...args) => q(...args)[0];
    const jobs = createJobs(db, []);
    const count = kind => one('SELECT count(*) AS n FROM content_ai.jobs WHERE kind=$1', kind).n;
    const result = (category, tags = [], method = 'semantic') => ({ category, tags, method, weak: false });
    const take = kind => {
        const job = jobs.claim();
        assert.equal(job?.kind, kind);
        return job;
    };
    const classify = (kind, answer) => {
        const job = take(kind);
        assert.ok(jobs.source(job));
        assert.ok(jobs.finish(job, answer));
        return job;
    };
    assert.equal(db.dialect, 'postgres');
    assert.equal(api.status().enabled, true);
    assert.equal(api.status().online, false);
    jobs.heartbeat(false);
    assert.equal(api.status().online, true);
    assert.equal(one("SELECT has_schema_privilege('content_ai','CREATE') AS can").can, 0);
    assert.equal(one("SELECT content_ai.safe_meta($1) AS value", '{"broken":"\\u0000"}').value, null);
    q("INSERT INTO article_categories(name) VALUES ('其他'),('技术'),('二创'),('任务'),('传说'),('公告')");
    q("INSERT INTO article_discovery_state VALUES (1,1) ON CONFLICT DO NOTHING");
    q("INSERT INTO users(id, username, email, password_hash) VALUES ('author','name','name@example.invalid','unused')");
    assert.equal(count('article'), 1);
    assert.equal(take('article').automatic, 0, 'legacy other is not evidence of opt-in');
    q("UPDATE content_ai.jobs SET state='ready' WHERE kind='article'");
    db.transaction(() => {
        rememberSelection(db, selection('', true));
        q("INSERT INTO articles(title,content,category,status,author_id) VALUES ('Draft','secret','其他','draft','author')");
    })();
    q("INSERT INTO messages(content,status) VALUES ('pending','pending')");
    q("INSERT INTO community_messages(channel,content,removed,created_at) VALUES ('lobby','removed',1,1)");
    q("INSERT INTO article_assets(id,owner_id,asset_type,mime_type,url,metadata) VALUES ('private','author','gallery-image','image/webp','/a',$1)",
        JSON.stringify({ collection: 'gallery', visibility: 'private' }));
    assert.equal(api.item('article', '2'), null);
    assert.equal(api.item('gallery', 'private'), null);
    assert.equal(jobs.claim(), undefined);

    q("UPDATE articles SET title='Vue',status='published' WHERE id=2");
    const active = classify('article', result('技术', ['开发']));
    assert.equal(active.automatic, 1);
    assert.equal(api.item('article', '2').current, '技术');
    assert.deepEqual(api.item('article', '2').tags, ['开发']);
    assert.equal(one('SELECT revision FROM article_discovery_state WHERE id=1').revision, 2);
    q("UPDATE articles SET status='draft' WHERE id=2");
    assert.equal(api.item('article','2'), null);
    q("UPDATE articles SET status='published' WHERE id=2");
    const stale = take('article');
    assert.equal(stale.automatic, 1);
    db.transaction(() => {
        rememberSelection(db, selection('技术'));
        q("UPDATE articles SET title='Edit', category='技术' WHERE id=2");
    })();
    assert.equal(jobs.finish(stale, result('传说')), false);
    assert.equal(classify('article', result('二创')).automatic, 0);
    assert.equal(api.item('article', '2').current, '技术');
    q("UPDATE articles SET title='Newer' WHERE id=2");
    const expired = take('article');
    q("UPDATE content_ai.jobs SET lease_until=now()-interval '1 second' WHERE state='running'");
    assert.equal(jobs.finish(expired, result('其他')), false);
    const current = take('article');
    assert.equal(current.attempts, 2);
    assert.equal(jobs.finish(expired, result('二创')), false);
    assert.equal(jobs.retry(expired, 'DATABASE'), 0);
    assert.equal(jobs.finish(current, result('其他')), true);
    assert.equal(api.item('article','2').current, '技术');

    q("INSERT INTO article_assets(id,owner_id,article_id,asset_type,mime_type,url,metadata) VALUES ('inline-img','author',2,'body-image','image/png','/local/scene.png','{}')");
    assert.equal(count('inline'), 0, 'a draft upload never enters through an old foreign key alone');
    q("UPDATE articles SET content='![Moon](/api/assets/proxy/inline-img)' WHERE id=2");
    assert.equal(count('inline'), 1);
    assert.equal(api.item('inline', 'inline-img'), null);
    q("INSERT INTO messages(content, article_id,status) VALUES ('Reader', 2,'approved')");
    assert.equal(count('message'), 1);
    q("UPDATE articles SET status='draft' WHERE id=2");
    assert.equal(count('inline'), 0);
    assert.equal(count('message'), 0);
    q("UPDATE articles SET status='published' WHERE id=2");
    assert.equal(count('inline'), 1);
    assert.equal(count('message'), 1);
    q("UPDATE article_assets SET metadata=$1 WHERE id='inline-img'", JSON.stringify({ visibility:'private' }));
    assert.equal(count('inline'), 0);
    q("UPDATE article_assets SET metadata='{}' WHERE id='inline-img'");
    assert.equal(count('inline'), 1);
    q("UPDATE articles SET content='Edited without a photograph' WHERE id=2");
    assert.equal(count('inline'), 0);
    q("DELETE FROM messages WHERE article_id=2");
    assert.equal(count('message'), 0);
    classify('article', result('其他'));

    const meta = { collection: 'gallery', visibility: 'public', title: 'Night', galleryListing: 'listed' };
    const updatePhoto = patch => q("UPDATE article_assets SET metadata=$1 WHERE id='private'", JSON.stringify({ ...meta, ...patch }));
    updatePhoto({});
    const photo = classify('gallery', result('scene', ['城市'], 'vision'));
    assert.equal(photo.automatic, 1);
    assert.equal(api.item('gallery','private').current, 'scene');
    const assets = require('../../backend/repositories/asset-repository');
    assert.equal(assets.countGalleryAssets({search:'城市'}), 1);
    assert.equal(assets.countGalleryAssets({search:'人物'}), 0);
    assert.equal(assets.countGalleryAssets({search:'城市', ownerId:'other'}), 0);
    updatePhoto({ category:'illustration' });
    assert.equal(api.item('gallery','private').automatic, false);
    assert.equal(assets.countGalleryAssets({search:'城市'}), 1);
    q("INSERT INTO gallery_comments(asset_id,user_id,content,status,request_id) VALUES ('private','author','Beautiful','approved','once')");
    const comment = take('discussion');
    updatePhoto({ galleryListing:'hidden' });
    assert.equal(jobs.finish(comment, result('其他')), false);
    assert.equal(count('discussion'), 0);
    assert.equal(api.item('gallery','private'), null);
    assert.equal(assets.countGalleryAssets({search:'城市'}), 0);
    assert.equal(api.item('discussion','1'), null);

    q("UPDATE messages SET content='new drawing', status='approved' WHERE id=1");
    classify('message', result('二创'));
    assert.equal(one('SELECT category FROM plaza_cards WHERE message_id=1').category, 'creative');
    const chatId = one("INSERT INTO messages(content,status) VALUES ('creator chose chat','approved') RETURNING id").id;
    q("INSERT INTO plaza_cards(message_id,category,has_title) VALUES($1,'chat',0)", chatId);
    assert.equal(classify('message', result('二创')).automatic, 0);
    assert.equal(one('SELECT category FROM plaza_cards WHERE message_id=$1',chatId).category, 'chat');

    q("INSERT INTO community_messages(channel,content,removed,created_at) VALUES('lobby','hello',0,1)");
    const chat = take('chat');
    q("UPDATE community_messages SET removed=1,content='' WHERE removed=0");
    assert.equal(jobs.finish(chat, result('技术')), false);
    assert.equal(count('chat'), 0);
    q("INSERT INTO friend_links(name,description,url,status) VALUES ('Friends','Site','https://example.invalid/','active')");
    for (let n = 1; n <= 7; n++) {
        const link = take('link');
        assert.equal(link.attempts, n);
        jobs.retry(link, 'SEMANTIC_UNAVAILABLE');
        assert.equal(jobs.claim(), undefined, 'backoff must yield to new publications');
        q("UPDATE content_ai.jobs SET available_at=now() WHERE kind='link'");
    }
    assert.equal(api.overview().groups.find(g => g.kind==='link').failed, 1);
    assert.equal(api.retryFailed(), 1);
    assert.equal(classify('link', result('技术')).attempts, 1);
    assert.equal(api.retryFailed(), 0);
    assert.equal(api.item('link', '1'), null);
    q("UPDATE friend_links SET status='pending'");
    assert.equal(count('link'), 0);

    const doc = { id:'wiki:sample', revision:'one', title:'Entry', sections:[{text:'A sample text'}] };
    const refs = createJobs(db, [doc]);
    refs.syncReferences();
    const old = take('reference');
    assert.ok(refs.finish(old, result('其他')));
    refs.syncReferences();
    assert.equal(jobs.claim(), undefined);
    doc.revision = 'two';
    refs.syncReferences();
    assert.notEqual(take('reference').generation, old.generation);
    jobs.syncReferences();
    assert.equal(count('reference'), 0);
    q("UPDATE article_assets SET article_id=NULL WHERE id='inline-img'");
    q('DELETE FROM articles WHERE id=2');
    assert.equal(count('article'), 1);
    assert.equal(api.item('article', '2'), null);
}

function main() {
    const temp = fs.mkdtempSync('/tmp/tsu-classify-');
    const data = path.join(temp, 'pg');
    const env = { PATH: process.env.PATH, LC_ALL: 'C', PGHOST: temp, PGPORT: '54973',
        PGUSER: 'fixture_owner', PGDATABASE: 'postgres' };
    const run = (program, ...args) => execFileSync(program, args, { cwd: root, env });
    const sql = (...args) => run('psql', '-X', '-w', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'app_role=fixture_app', ...args);
    let started = false;
    let db;
    try {
        run('initdb', '-D', data, '--no-locale', '-E', 'UTF8', '--auth-local=trust', '--auth-host=reject', '-U', env.PGUSER);
        run('pg_ctl', '-D', data, '-l', path.join(temp,'pg.log'), '-o', `-k ${temp} -p ${env.PGPORT} -h ''`, 'start');
        started = true;
        sql('-f','backend/db/postgres/schema.sql', '-f', 'backend/db/postgres/functions.sql');
        sql('-c', `CREATE ROLE fixture_app LOGIN;
            CREATE TABLE site_pg_baseline(version text PRIMARY KEY);
            INSERT INTO site_pg_baseline VALUES ('061-pg-1');
            INSERT INTO schema_migrations(version,name) SELECT lpad(n::text,3,'0'),'test' FROM generate_series(1,61) n;
            INSERT INTO articles(title,content,category) VALUES ('Legacy','Old text','其他');
            GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO fixture_app;
            GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO fixture_app;`);
        sql('-f', 'deploy/postgres-062-release.sql', '-f', 'deploy/content-analysis.sql');
        for (const key of Object.keys(process.env)) if (key.startsWith('PG')) delete process.env[key];
        Object.assign(process.env, { NODE_ENV:'test', SITE_DB_ENGINE:'postgres', SITE_CONTENT_AI:'true',
            DATA_DIR:temp, DATABASE_URL:`host=${temp} port=${env.PGPORT} dbname=postgres user=fixture_app` });
        db = require('../../backend/db');
        verify(db);
        console.log('PASS PostgreSQL publication, opt-in, indexing, hidden content, retry, edit and lease races');
    } finally {
        db?.close();
        if (started) run('pg_ctl', '-D', data, '-m', 'fast', 'stop');
        fs.rmSync(temp, { recursive:true, force:true });
    }
}

if (require.main === module) main();
