'use strict';

const assert = require('node:assert/strict');
const {PostgresConnection} = require('../../backend/db/postgres/connection');
const url = process.env.DATABASE_URL;
const observer = new PostgresConnection(url);
const subject = new PostgresConnection(url);

try {
    const pid = subject.query('SELECT pg_backend_pid() AS pid').rows[0].pid;
    assert.equal(observer.query('SELECT pg_terminate_backend($1, 5000) AS stopped',[pid]).rows[0].stopped,1);
    assert.throws(() => subject.query('SELECT 1'), 'First connection loss must be reported');
    const recovered = subject.query('SELECT pg_backend_pid() AS pid').rows[0].pid;
    assert.notEqual(recovered,pid);
    const count = subject.transaction(() => subject.query('SELECT count(*) AS n FROM articles').rows[0].n)();
    assert.ok(count > 0);
    console.log('PASS existing Node process reports disconnected operation, reconnects with a different backend PID, then commits a new transaction.');
} finally {
    observer.close();
    subject.close();
}
