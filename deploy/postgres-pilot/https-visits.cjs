'use strict';

const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const db = require('../../backend/db');
const origin = 'https://192.3.99.214';
const agent = 'pg-pilot-verification-' + randomUUID();
const visitors = Array.from({length: 6}, () => randomUUID());
(async () => {
    const counts = {read:0, write:0};
    try {
        for (let round = 0; round < 6; round++) {
            await Promise.all(visitors.map(async visitor => {
                const headers = {'User-Agent':agent, Cookie:'tsukuyomi_visitor='+visitor, 'X-Requested-With':'XMLHttpRequest', Origin:origin};
                const read = await fetch(origin+'/api/articles',{headers,signal:AbortSignal.timeout(15000)});
                assert.equal(read.status,200);
                assert.ok((await read.json()).data.length);
                counts.read++;
                const write=await fetch(origin+'/api/stats/view',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
                    body:JSON.stringify({path:'/hub'}),signal:AbortSignal.timeout(15000)});
                assert.equal(write.status,200);
                assert.equal((await write.json()).success,true);
                counts.write++;
            }));
        }
        const row = db.prepare("SELECT count(*) AS n,count(DISTINCT visitor_key) AS visitors FROM stats WHERE event_type='view' AND user_agent=?").get(agent);
        assert.deepEqual(row,{n:6,visitors:6});
        console.log('PASS six concurrent browser identities over TLS keep-alive: '+counts.read+' article reads, '+counts.write+' view submissions, six distinct persisted rows.');
    } finally {
        db.prepare('DELETE FROM stats WHERE user_agent=?').run(agent);
        db.close();
    }
})().catch(error => { console.error(error.message); process.exitCode=1; });
