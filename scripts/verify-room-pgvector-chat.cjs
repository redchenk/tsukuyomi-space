'use strict';
// Use the PostgreSQL test website and its own ONNX sidecar for this acceptance.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const db = require('../backend/db');
const memory = require('../backend/services/room-memory');
const local = require('../backend/services/room-local-client');
const worker = require('../backend/workers/room-memory-worker');

const owners = [crypto.randomUUID(), crypto.randomUUID()];
const save = (owner, message) => {
    const turnId = crypto.randomUUID();
    const [id] = memory.captureChatTurn(owner, { turnId, userMessage: message, assistantMessage: '收到。' });
    return { id, turnId };
};

async function verify() {
    assert.equal(db.dialect, 'postgres');
    assert.equal((await local.request('/health')).storage, 'pgvector');
    for (const owner of owners) {
        db.prepare("INSERT INTO users(id,username,email,password_hash,role) VALUES(?,?,?,'no-login','user')")
            .run(owner, owner, owner + '@example.invalid');
    }
    const [first, second] = owners;
    const allergy = save(first, '花生会让我起红疹。');
    await worker.processAnalysis(db.prepare('SELECT * FROM room_turn_analysis WHERE user_id=? AND turn_id=?').get(first, allergy.turnId));
    await worker.processIndex(db.prepare('SELECT * FROM room_memory_jobs WHERE user_id=? AND memory_id=?').get(first, allergy.id));
    db.transaction(() => {
        for (let i = 0; i < 125; i++) save(first, `沿着河岸经过了第${i}盏路灯。`);
    })();
    assert.ok(!db.prepare('SELECT id FROM room_memories WHERE user_id=? ORDER BY updated_at DESC,rowid DESC LIMIT 120')
        .all(first).some(row => row.id === allergy.id));
    const question = '买零食时，哪些原料得避开？';
    const recalled = await memory.retrieveChatMemories(first, question, 5);
    assert.equal(recalled.retrieval.fallback, false);
    assert.ok(recalled.memories.some(row => row.id === allergy.id && row.context.includes('花生')));
    assert.equal((await memory.retrieveChatMemories(second, question, 5)).memories.length, 0);
    save(first, '以后回答简短一些。');
    save(second, '我希望你详细回答。');
    async function style(owner) {
        const result = await memory.retrieveChatMemories(owner, '晚上好。', 5);
        return result.continuity.map(row => row.content).join('\n');
    }
    assert.match(await style(first), /简短/);
    assert.match(await style(second), /详细/);
    assert.doesNotMatch(await style(second), /简短/);
    const correction = save(first, '以后回答详细一点。');
    assert.match(await style(first), /详细一点/);
    assert.doesNotMatch(await style(first), /简短/);
    await memory.deleteMemory(first, correction.id);
    assert.doesNotMatch(await style(first), /详细一点|简短/);
    const replay = spawnSync(process.env.ROOM_VECTOR_PYTHON || 'python3', [path.join(__dirname, 'verify-room-pgvector.py')], {
        stdio: 'inherit', env: { ...process.env, ROOM_TEST_VECTOR_OWNER: first, ROOM_TEST_VECTOR_SOURCE: allergy.id }
    });
    assert.equal(replay.status, 0);
    console.log('Passed old-source paraphrase recall, owner isolation, cross-session style, correction and deletion.');
}
verify().finally(() => {
    if (db.dialect === 'postgres') db.transaction(() => {
        for (const owner of owners) {
            db.prepare('DELETE FROM room_memories WHERE user_id=?').run(owner);
            db.prepare('DELETE FROM users WHERE id=? AND email=?').run(owner, owner + '@example.invalid');
        }
    })();
    db.close();
}).catch(error => { console.error('Room pgvector acceptance failed', error.code || error.name); process.exitCode = 1; });

