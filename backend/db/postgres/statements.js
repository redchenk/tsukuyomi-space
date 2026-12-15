'use strict';

const identities = require('./identity-columns.json');

// Only the site's SQL source is translated. Bound data is always sent separately by libpq.
const tokenPattern = /'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\/|\s+|[A-Za-z_][A-Za-z_0-9]*|[0-9]+(?:\.[0-9]+)?|<>|!=|>=|<=|\|\||./gs;
const functionNames = new Map(Object.entries({
    date: 'site_date', datetime: 'site_datetime', unixepoch: 'site_unixepoch',
    julianday: 'site_julianday', json_extract: 'site_json_extract', json_valid: 'site_json_valid',
    instr: 'strpos', char: 'chr', ifnull: 'COALESCE'
}));

// Cache translation only, never bound values, result sets, transaction state
// or per-call integer parsing preferences. Skip bulk and generated SQL.
const translations = new Map();
const MAX_TRANSLATIONS = 256;
const MAX_SQL_LENGTH = 8192;

function compile(source, returning = false) {
    if (source.length > MAX_SQL_LENGTH) return translate(source, returning);
    const cacheKey = (returning ? 'write:' : 'read:') + source;
    const cached = translations.get(cacheKey);
    if (cached) return cached;
    const plan = translate(source, returning);
    Object.freeze(plan.bindings);
    Object.freeze(plan);
    if (translations.size >= MAX_TRANSLATIONS) translations.delete(translations.keys().next().value);
    translations.set(cacheKey, plan);
    return plan;
}

function translate(source, returning) {
    const tokens = source.match(tokenPattern) || [];
    const stack = [];
    let param = 0;
    const bindings = [];
    const literalPatterns = new Set();
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (!token.trim() || token.startsWith("'") || token.startsWith('"') || token.startsWith('--') || token.startsWith('/*')) continue;
        const name = token.toLowerCase();
        if (token === '(') {
            let prev = i - 1;
            while (prev >= 0 && !tokens[prev].trim()) prev--;
            stack.push({ prev, comma: false });
        } else if (token === ',' && stack.length) {
            stack.at(-1).comma = true;
        } else if (token === ')' && stack.length) {
            const {prev, comma} = stack.pop();
            const fn = (tokens[prev] || '').toLowerCase();
            if (comma && (fn === 'min' || fn === 'max')) tokens[prev] = fn === 'min' ? 'LEAST' : 'GREATEST';
            if (functionNames.has(fn)) tokens[prev] = functionNames.get(fn);
        } else if (token === '@' && /^[A-Za-z_]\w*$/.test(tokens[i+1] || '')) {
            bindings.push(tokens[i+1]);
            tokens[i] = '$' + (++param);
            tokens[++i] = '';
        } else if (token === '?') {
            bindings.push(null);
            tokens[i] = '$' + (++param);
        } else if (name === 'like') {
            tokens[i] = 'ILIKE';
            // SQLite treats backslashes literally unless the query specifies ESCAPE.
            let pattern = i + 1;
            while (pattern < tokens.length && !tokens[pattern].trim()) pattern++;
            let next = pattern + 1;
            while (next < tokens.length && !tokens[next].trim()) next++;
            if ((tokens[pattern] === '?' || tokens[pattern]?.startsWith("'")) &&
                (!tokens[next] || /^(?:AS|FROM|WHERE|HAVING|AND|OR|ORDER|LIMIT|GROUP|WHEN|THEN|END|UNION|[),;])$/i.test(tokens[next]))) {
                literalPatterns.add(pattern);
            }
        } else if (name === 'current_timestamp') {
            tokens[i] = 'site_utc_now()';
        } else if (name === 'rowid') {
            tokens[i] = 'site_row_order';
        } else if (/[a-z]/.test(token) && /[A-Z]/.test(token) && /^[a-zA-Z_]\w*$/.test(token)) {
            tokens[i] = '"' + token + '"';
        }
    }
    for (const pattern of literalPatterns) tokens[pattern] += " ESCAPE ''";
    let sql = tokens.join('').trim().replace(/;\s*$/, '');
    const insert = /^INSERT\s+(?:OR\s+(IGNORE|REPLACE)\s+)?INTO\s+(\w+)/i.exec(sql);
    if (insert?.[1]?.toUpperCase() === 'IGNORE') {
        sql = sql.replace(/^INSERT\s+OR\s+IGNORE/i, 'INSERT') + ' ON CONFLICT DO NOTHING';
    } else if (insert?.[1]?.toUpperCase() === 'REPLACE') {
        if (insert[2] !== 'community_mutes') throw new Error('Missing conflict target for ' + insert[2]);
        sql = sql.replace(/^INSERT\s+OR\s+REPLACE/i, 'INSERT') + ' ON CONFLICT(user_id) DO UPDATE SET until_ms=excluded.until_ms';
    }
    if (insert && /\bON CONFLICT\b/i.test(sql)) {
        // SQLite resolves unqualified references on the right to the existing row.
        sql = sql.replace(/(DO UPDATE SET[\s\S]*)/i, suffix => suffix.replace(
            /(?<![\w.])([a-z_]\w*)(?=\s*(?:[+*-]|,\s*excluded\.))/gi, (whole, col) => insert[2] + '.' + col));
    }
    sql = sql.replace(/\s+COLLATE\s+NOCASE\b/gi, '') // case-insensitive schema columns use citext
        .replace(/\bCAST\(([^()]+) AS INTEGER\)/gi, 'CAST($1 AS bigint)')
        .replace(/\bstrftime\('%s',\s*([^()]+)\)/gi, 'site_unixepoch($1)')
        .replace(/\bsite_json_extract\(([^,]+),\s*'(\$\.(?:views|likes|comments|bookmarks|replies))'\)/gi, "(site_json_extract($1,'$2'))::bigint")
        .replace(/(site_json_extract\(assets\.metadata,\s*'\$\.visibility'\)[\s\S]{0,65}?<> 'private') ELSE 0 END/gi, '$1 ELSE false END')
        .replace(/\bLIMIT -1 OFFSET/gi, 'OFFSET')
        .replace(/(\$\d+)\s+IS (NOT )?NULL/gi, '$1::text IS $2NULL');
    sql = sql.replace(/(\$\d+)(\s*\/\s*1000)\b/g, '$1::bigint$2');
    sql = sql.replace(/\s+COLLATE\s+BINARY\b/gi, ' COLLATE "C"')
        .replace(/\bIS\s+(\$\d+)/gi, 'IS NOT DISTINCT FROM $1');
    let key = null;
    if (returning && insert && identities[insert[2]] && !/\bRETURNING\b/i.test(sql)) {
        key = identities[insert[2]];
        sql += ' RETURNING "' + key + '"';
    }
    return { sql, key, bindings };
}

module.exports = { compile };
