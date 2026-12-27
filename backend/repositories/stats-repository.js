const db = require('../db');

const VIEW_VISITOR_KEY_SQL = `
    COALESCE(
        NULLIF(visitor_key, ''),
        NULLIF(CASE WHEN json_valid(event_data) THEN json_extract(event_data, '$.ip') END, ''),
        NULLIF(event_data, ''),
        CAST(id AS TEXT)
    )
`;

const VIEW_DAY_SQL = `
    COALESCE(
        NULLIF(visit_day, ''),
        date(created_at, '+8 hours')
    )
`;

function articleCounters() {
    return db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(view_count), 0) AS views FROM articles').get();
}

function userCount() {
    return db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
}

function messageCount() {
    return db.prepare(`
        SELECT COUNT(*) AS count
        FROM messages
        WHERE COALESCE(status, 'approved') = 'approved'
          AND article_id IS NULL
          AND parent_id IS NULL
    `).get().count;
}

function allMessageCount() {
    return db.prepare('SELECT COUNT(*) AS count FROM messages').get().count;
}

// Migration 016 enforces one row per (day, visitor) for keyed views. Read
// the covering index once, then sum days instead of building up to four
// separate DISTINCT sets. Imported rows can predate those keys. Select the
// fallback inside the same statement, so both paths use one database snapshot.
const VIEW_DAYS = `
    WITH legacy AS (
        SELECT 1 FROM stats WHERE event_type = 'view' AND visit_day IS NULL
        UNION ALL SELECT 1 FROM stats WHERE event_type = 'view' AND visit_day = ''
        UNION ALL SELECT 1 FROM stats WHERE event_type = 'view' AND visitor_key IS NULL
        UNION ALL SELECT 1 FROM stats WHERE event_type = 'view' AND visitor_key = ''
        LIMIT 1
    ), daily AS (
        SELECT visit_day AS day, COUNT(*) AS visits
        FROM stats WHERE event_type = 'view' AND NOT EXISTS (SELECT 1 FROM legacy)
        GROUP BY visit_day
        UNION ALL
        SELECT ${VIEW_DAY_SQL} AS day, COUNT(DISTINCT CAST(${VIEW_VISITOR_KEY_SQL} AS TEXT)) AS visits
        FROM stats WHERE event_type = 'view' AND EXISTS (SELECT 1 FROM legacy)
        GROUP BY ${VIEW_DAY_SQL}
    )`;

function viewCounters() {
    const windowTotal = days => `COALESCE(SUM(CASE
        WHEN day BETWEEN date('now', '+8 hours', '-${days - 1} days') AND date('now', '+8 hours')
        THEN visits ELSE 0 END), 0)`;
    return db.prepare(`${VIEW_DAYS}
        SELECT ${windowTotal(1)} AS today, ${windowTotal(7)} AS week,
               ${windowTotal(30)} AS month, COALESCE(SUM(visits), 0) AS total
        FROM daily WHERE day IS NOT NULL`).get();
}

function publicViewCounters() {
    const { today, week, total } = viewCounters();
    return { today, week, total };
}

function adminViewCounters({ trend = false, now = Date.now() } = {}) {
    if (trend) {
        // Same daily deduplication as the public counters, including old visits
        // without a key. Never send visitor IDs, paths or raw events to the UI.
        const days = db.prepare(`${VIEW_DAYS}
            SELECT day, visits FROM daily WHERE day IS NOT NULL ORDER BY day`).all();
        const registrations = db.prepare(`
            SELECT date(created_at, '+8 hours') AS day, COUNT(*) AS accounts
            FROM users WHERE role = 'user' GROUP BY day ORDER BY day
        `).all();
        const visits = new Map(days.map(row => [row.day, Number(row.visits)]));
        const accounts = new Map(registrations.map(row => [row.day, Number(row.accounts)]));
        const today = now + 8 * 3600000;
        const daily = Array.from({ length: 28 }, (_, i) => {
            const day = new Date(today - (27 - i) * 86400000).toISOString().slice(0, 10);
            // Growth history has no observations on missing visit days. Only
            // show zero signups after account coverage actually begins.
            return {
                day, visits: visits.get(day) ?? null,
                accounts: accounts.get(day) ?? (registrations[0]?.day <= day ? 0 : null)
            };
        });
        return {
            today: daily.at(-1).visits ?? 0,
            total: days.reduce((sum, row) => sum + Number(row.visits), 0),
            daily
        };
    }
    const { today, total } = viewCounters();
    return { today, total };
}

function historicalVisitDays(from, through) {
    return db.prepare(`
        WITH views AS (
            SELECT ${VIEW_DAY_SQL} AS day, ${VIEW_VISITOR_KEY_SQL} AS identity
            FROM stats WHERE event_type = 'view'
        )
        SELECT day, COUNT(DISTINCT CAST(identity AS TEXT)) AS visits
        FROM views WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day
    `).all(from, through);
}

function pendingMessageCount() {
    return db.prepare("SELECT COUNT(*) AS count FROM messages WHERE COALESCE(status, 'approved') = 'pending'").get().count;
}

function findRecentView(eventData, seconds = 5) {
    return db.prepare(`
        SELECT id
        FROM stats
        WHERE event_type = 'view'
          AND event_data = ?
          AND created_at >= datetime('now', ?)
        ORDER BY id DESC
        LIMIT 1
    `).get(eventData, `-${seconds} seconds`);
}

function findViewForToday(column, key, anonymousOnly = false) {
    const today = "date('now', '+8 hours')";
    const legacyDate = "date(created_at, '+8 hours')";
    // Each branch can use (event_type, visit_day, visitor_key/browser_key).
    const select = day => `SELECT id, visitor_key, browser_key FROM stats
        WHERE event_type='view' AND ${column}=? AND ${day}`;
    const rows = [
        select(`visit_day=${today}`),
        select(`visit_day IS NULL AND ${legacyDate}=${today}`),
        select(`visit_day='' AND ${legacyDate}=${today}`)
    ];
    const filter = anonymousOnly ? "WHERE visitor_key LIKE 'visitor:%' OR visitor_key LIKE 'fallback:%'" : '';
    return db.prepare(`SELECT * FROM (${rows.join(' UNION ALL ')}) AS views ${filter} ORDER BY id LIMIT 1`).get(key, key, key);
}

function findDailyViewByVisitorKey(visitorKey) {
    return findViewForToday('visitor_key', String(visitorKey || ''));
}

function findDailyViewByBrowserKey(browserKey, anonymousOnly = false) {
    return browserKey ? findViewForToday('browser_key', String(browserKey), anonymousOnly) : null;
}

const recordDailyView = db.transaction(({ eventData, visitorKey, browserKey, path, userAgent, authenticated }) => {
    const normalizedVisitorKey = String(visitorKey || '');
    const normalizedBrowserKey = String(browserKey || '');
    const existing = findDailyViewByVisitorKey(normalizedVisitorKey);
    if (existing) return { recorded: false, deduped: true, id: existing.id };

    const browserMatch = findDailyViewByBrowserKey(normalizedBrowserKey, Boolean(authenticated));
    if (browserMatch) {
        if (browserMatch.visitor_key !== normalizedVisitorKey && authenticated) {
            db.prepare(`
                UPDATE stats
                SET event_data = ?, visitor_key = ?, browser_key = ?, page_path = ?, user_agent = ?
                WHERE id = ?
            `).run(
                eventData,
                normalizedVisitorKey,
                normalizedBrowserKey,
                String(path || '').slice(0, 500),
                String(userAgent || '').slice(0, 500),
                browserMatch.id
            );
        }
        return { recorded: false, deduped: true, migrated: authenticated, id: browserMatch.id };
    }

    const result = db.prepare(`
        INSERT INTO stats (event_type, event_data, visitor_key, browser_key, visit_day, page_path, user_agent)
        VALUES ('view', ?, ?, ?, date('now', '+8 hours'), ?, ?)
        ON CONFLICT DO NOTHING
    `).run(eventData, normalizedVisitorKey, normalizedBrowserKey, String(path || '').slice(0, 500), String(userAgent || '').slice(0, 500));
    if (result.changes) return { recorded: true, deduped: false, id: result.lastInsertRowid };
    const duplicate = findDailyViewByVisitorKey(normalizedVisitorKey);
    return { recorded: false, deduped: true, id: duplicate?.id || null };
});

module.exports = {
    articleCounters,
    userCount,
    messageCount,
    allMessageCount,
    publicViewCounters,
    adminViewCounters,
    analyticsViewCounters: viewCounters,
    historicalVisitDays,
    pendingMessageCount,
    findRecentView,
    findDailyViewByVisitorKey,
    recordDailyView: input => recordDailyView.immediate(input)
};
