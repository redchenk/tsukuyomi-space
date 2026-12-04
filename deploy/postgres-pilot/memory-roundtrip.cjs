'use strict';

const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const db = require('../../backend/db');
const local = require('../../backend/services/room-local-client');
const owner = 'pilot-memory-' + randomUUID();
const memoryId = randomUUID();
const content = '我最喜欢在晴朗的夜晚观察月球。';
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));

async function until(check) {
    const deadline = Date.now() + 12*60*1000;
    while (Date.now() < deadline) {
        if (await check()) return;
        await pause(2500);
    }
    throw new Error('Worker failed to converge before the rehearsal deadline');
}
(async () => {
    const health = await local.request('/health',{},10000);
    assert.equal(health.ready,true); assert.equal(health.dimension,512);
    const embedding = await local.request('/embed',{text:content,query:true},30000);
    const vector=local.vector(embedding.vector);
    const search = async userId => (await local.request('/search',{userId,vector,limit:8},10000)).results;
    db.transaction(() => {
        db.prepare('INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,?)').run(owner,owner,owner+'@example.invalid','disabled');
        db.prepare('INSERT INTO room_memories(id,user_id,summary,content,embedding) VALUES(?,?,?,?,?)').run(memoryId,owner,content,content,'[]');
    })();
    try {
        await until(() => db.prepare('SELECT 1 FROM room_memory_local_index WHERE memory_id=? AND user_id=?').get(memoryId,owner));
        assert.ok((await search(owner)).some(r => r.payload.sourceId===memoryId));
        assert.equal((await search(owner+'-other')).length,0);
        db.prepare('DELETE FROM room_memories WHERE id=? AND user_id=?').run(memoryId,owner);
        await until(async () => (await search(owner)).length===0);
        console.log('PASS actual 512D ONNX embedding, PostgreSQL trigger, background worker, owned semantic search, account isolation and eventual vector deletion.');
    } finally {
        db.prepare('DELETE FROM users WHERE id=?').run(owner);
    }
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.close());
