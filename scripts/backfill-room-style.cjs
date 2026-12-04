'use strict';
const db = require('../backend/db');
const { extract } = require('../shared/room-continuity.cjs');
const { saveContinuityFact } = require('../backend/services/room-memory');

function backfill() {
    let after = 0, sources = 0;
    const scan = db.prepare('SELECT rowid AS source_order,id,user_id,created_at,content,metadata FROM room_memories WHERE rowid>? ORDER BY rowid LIMIT 250');
    const apply = db.transaction((row, turnId, facts) => {
        const current = db.prepare('SELECT content,metadata FROM room_memories WHERE user_id=? AND id=?').get(row.user_id, row.id);
        if (current?.content !== row.content || current.metadata !== row.metadata) return;
        for (const fact of facts) saveContinuityFact(row.user_id, row, turnId, fact);
    });
    while (true) {
        const rows = scan.all(after);
        if (!rows.length) break;
        for (const row of rows) {
            after = row.source_order;
            const metadata = JSON.parse(row.metadata || '{}');
            if (metadata.sourceKind !== 'chat-turn-auto' || !metadata.sourceTurnId || !row.content.startsWith('用户：')) continue;
            const end = row.content.indexOf('\n八千代：');
            if (end < 0) continue;
            const facts = extract(row.content.slice(3, end)).filter(fact => fact.key.startsWith('style:'));
            if (facts.length) { apply(row, metadata.sourceTurnId, facts); sources++; }
        }
    }
    console.log(JSON.stringify({ explicitStyleSources: sources }));
}
if (require.main === module) {
    try { backfill(); } finally { db.close(); }
}

