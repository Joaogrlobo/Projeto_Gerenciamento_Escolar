// Apoio aos testes: substitui pool.query/pool.connect por um handler em memória e gera tokens.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'student-service-test-secret';

const jwt = require('jsonwebtoken');
const { pool } = require('../src/config/db');

function installFakeDb(t, handler = () => undefined) {
    const calls = [];
    const run = async (sql, params) => {
        calls.push({ sql, params });
        return (await handler(sql, params)) ?? { rows: [], rowCount: 0 };
    };
    const originalQuery = pool.query;
    const originalConnect = pool.connect;
    pool.query = run;
    pool.connect = async () => ({ query: run, release() {} });
    t.after(() => {
        pool.query = originalQuery;
        pool.connect = originalConnect;
    });
    return calls;
}

async function startServer(t) {
    const app = require('../src/app');
    const server = app.listen(0);
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
}

function token(payload = {}) {
    return jwt.sign({ sub: 1, role: 'admin', ...payload }, process.env.JWT_SECRET);
}

const authHeader = payload => ({ Authorization: `Bearer ${token(payload)}` });

const outboxEvents = calls => calls
    .filter(call => /INSERT INTO outbox_events/.test(call.sql))
    .map(call => JSON.parse(call.params[2]));

module.exports = { installFakeDb, startServer, token, authHeader, outboxEvents };
