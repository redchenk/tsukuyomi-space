'use strict';

const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const db = require('../../backend/db');
const stats = require('../../backend/repositories/stats-repository');

if (process.argv[2] === 'worker') {
    process.once('message', ({ prefix }) => {
        const samples = [];
        let inserted = 0;
        const room = db.prepare('SELECT id,role,content FROM room_chat_messages WHERE user_id=? ORDER BY rowid DESC LIMIT 10');
        const errors = {};
        for (let i = 0; i < 120; i++) {
            const start = performance.now();
            const key = prefix + i;
            try {
                assert.ok(room.all('fixture-user-' + i).length > 0);
                const result = stats.recordDailyView({ eventData: '{}', visitorKey: key, browserKey: key, path: '/hub', userAgent: prefix, authenticated: false });
                if (result.recorded) inserted++;
            } catch (error) {
                const code = error.code || error.name;
                errors[code] = (errors[code] || 0) + 1;
            }
            samples.push(performance.now() - start);
        }
        db.close();
        process.send({ samples, inserted, errors }, () => process.disconnect());
    });
    process.send('ready');
} else {
    (async () => {
        const prefix = 'visitor:load-' + randomUUID() + '-';
        const workers = Array.from({length: 4}, () => fork(__filename, ['worker'], {stdio: ['ignore','ignore','inherit','ipc']}));
        try {
            await Promise.all(workers.map(w => once(w, 'message')));
            const done = workers.map(w => once(w, 'message'));
            const start = performance.now();
            workers.forEach(w => w.send({prefix}));
            const results = (await Promise.all(done)).map(([r]) => r);
            const values = results.flatMap(r => r.samples).sort((a,b) => a-b);
            const count = db.prepare('SELECT count(*) AS n FROM stats WHERE user_agent=?').get(prefix).n;
            const pct = q => Number(values[Math.ceil(values.length * q)-1].toFixed(1));
            const errors = results.map(r => r.errors);
            console.log(JSON.stringify({ engine: db.dialect || 'sqlite', clients: 4, operations: values.length,
                elapsedSeconds: Number(((performance.now()-start)/1000).toFixed(2)), p50ms:pct(.5), p95ms:pct(.95), p99ms:pct(.99),maxMs:pct(1), rows:count, errors }));
            assert.ok(results.every(r => !Object.keys(r.errors).length));
            assert.equal(results.reduce((n,r) => n+r.inserted,0),120);
            assert.equal(count,120);
        } finally {
            workers.forEach(w => { if(w.connected) w.disconnect(); });
            db.close();
        }
    })().catch(error => { console.error(error.message); process.exitCode=1; });
}
