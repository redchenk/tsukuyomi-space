'use strict';
const assert = require('node:assert/strict');
const Sqlite = require('better-sqlite3');
const {PostgresConnection} = require('../../backend/db/postgres/connection');
const sqlite = new Sqlite(':memory:');
const pg = new PostgresConnection(process.env.DATABASE_URL);
try {
    const cases = [
        ['SELECT ? LIKE ? AS result', ['Folder\\Room','%er\\ro%']],
        ["SELECT ? LIKE ? ESCAPE '\\' AS result", ['A_B','a\\_b']],
        ['SELECT ? NOT LIKE ? AS result', ['x','X']],
        ["SELECT ? LIKE 'A%' AS result", ['apple']],
        ['SELECT ? LIKE ? AS result', ['Æ','æ']],
        ["SELECT date(?, '+8 hours') AS result", ['2026-12-04 16:00:00']],
        ['SELECT @left || @right || @left AS result', [{left:'月',right:'読'}]]
    ];
    for (const [sql,values] of cases) {
        assert.deepEqual(pg.prepare(sql).get(...values), sqlite.prepare(sql).get(...values), sql);
    }
    console.log('PASS case folding, wildcard and literal backslashes, explicit ESCAPE, named parameters, and UTC+8 day boundary agree with SQLite.');
} finally { sqlite.close(); pg.close(); }
