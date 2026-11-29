// Utilitários dos testes: servidor efêmero, substituição temporária de funções e banco falso.
const { pool } = require('../src/config/db');

async function startServer(t, app) {
    const server = app.listen(0);
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
}

// Troca object[name] durante o teste e registra as chamadas recebidas.
function stub(t, object, name, implementation = async () => undefined) {
    const original = object[name];
    const calls = [];
    object[name] = (...args) => {
        calls.push(args);
        return implementation(...args);
    };
    t.after(() => { object[name] = original; });
    return calls;
}

// Conexões e consultas do pool viram um cliente falso que só registra o SQL.
function fakePool(t) {
    const queries = [];
    const client = {
        async query(sql, params) {
            queries.push([sql, params]);
            return { rows: [], rowCount: 0 };
        },
        release() {}
    };
    stub(t, pool, 'connect', async () => client);
    stub(t, pool, 'query', (sql, params) => client.query(sql, params));
    return { queries, sql: () => queries.map(([sql]) => sql) };
}

const json = body => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
});

module.exports = { startServer, stub, fakePool, json };
