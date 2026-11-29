// Métricas do Prometheus: rótulos de rota sem ids, outbox, Circuit Breaker e a porta própria de /metrics.
// O módulo é igual em todos os serviços; este teste cobre a cópia comum.
process.env.JWT_SECRET = 'staff-metrics-test-secret';

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { register, trackCircuits, trackOutbox, startMetricsServer } = require('../src/observability/metrics');

async function listen(t, server) {
    t.after(() => new Promise(resolve => server.close(resolve)));
    if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
}

const auth = () => ({ Authorization: `Bearer ${jwt.sign({ role: 'admin' }, process.env.JWT_SECRET)}` });

test('requisições entram no histograma com a rota parametrizada, sem o id real', async t => {
    const url = await listen(t, app.listen(0));
    await fetch(`${url}/employees/abc`, { headers: auth() });
    await fetch(`${url}/employees/xyz`);
    await fetch(`${url}/nao-existe`);
    await fetch(`${url}/health`);

    const text = await register.metrics();
    assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/employees\/:id",status_code="400"\} 1/);
    // Sem token, o router barra antes da rota: fica o prefixo do router.
    assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/employees\/\*",status_code="401"\} 1/);
    assert.match(text, /route="unmatched",status_code="404"/);
    assert.doesNotMatch(text, /abc|xyz/);
    assert.doesNotMatch(text, /route="\/health"/);
});

test('outbox_pending_events lê a contagem e não derruba a coleta quando o banco falha', async () => {
    let fail = false;
    const pool = {
        query: async () => {
            if (fail) throw new Error('banco fora');
            return { rows: [{ total: 7 }] };
        }
    };
    trackOutbox(pool);
    assert.match(await register.metrics(), /outbox_pending_events 7/);
    fail = true;
    assert.match(await register.metrics(), /outbox_pending_events 7/);
});

test('circuit_breaker_state traduz o estado de cada circuito em número', async () => {
    trackCircuits(() => ({ 'student-service': 'OPEN', 'staff-service': 'CLOSED', 'administrative-service': 'HALF_OPEN' }));
    const text = await register.metrics();
    assert.match(text, /circuit_breaker_state\{upstream="student-service"\} 2/);
    assert.match(text, /circuit_breaker_state\{upstream="staff-service"\} 0/);
    assert.match(text, /circuit_breaker_state\{upstream="administrative-service"\} 1/);
});

test('a porta de métricas serve só GET /metrics', async t => {
    const url = await listen(t, startMetricsServer(0));
    const metrics = await fetch(`${url}/metrics`);
    assert.equal(metrics.status, 200);
    assert.match(metrics.headers.get('content-type'), /text\/plain/);
    assert.match(await metrics.text(), /process_resident_memory_bytes/);
    assert.equal((await fetch(`${url}/employees`)).status, 404);
    assert.equal((await fetch(`${url}/metrics`, { method: 'POST' })).status, 404);
});
