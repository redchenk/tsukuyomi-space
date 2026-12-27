'use strict';

// Explicit "其他" is a manual choice. On edit a missing property preserves the
// previous selection. An explicitly blank field asks for reclassification.
function selection(category, creating = false) {
    if (!creating && category === undefined) return {};
    if (category == null || (typeof category === 'string' && !category.trim())) {
        return { category: '其他', categorySelection: 'auto' };
    }
    return { category, categorySelection: 'manual' };
}

function rememberSelection(db, payload) {
    const mode = payload.categorySelection;
    if (db.dialect !== 'postgres' || !['auto', 'manual'].includes(mode)) return;
    // Transaction-local, including a manual click on the current suggestion.
    // A reusable PostgreSQL connection must never retain a user's preference.
    db.query("SELECT set_config('tsukuyomi.article_selection',$1,true)", [mode]);
}

module.exports = { selection, rememberSelection };
