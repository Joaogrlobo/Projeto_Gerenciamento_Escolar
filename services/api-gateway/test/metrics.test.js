// Métricas do gateway: o rótulo de rota é o prefixo encaminhado e o estado dos circuitos aparece por serviço.
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const http = require('node:http');
const { after, before, test } = require('node:test');

const secret = 'gateway-metrics-test-secret';
let gateway;
let upstream;
let baseUrl;
let metrics;

function createToken() {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'metrics', exp: Math.floor(Date.now() / 1000) + 60 })}`;
    return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

before(async () => {
    upstream = http.createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
    });
    await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
    process.env.JWT_SECRET = secret;
    for (const name of ['USER', 'STUDENT', 'STAFF', 'ACADEMIC', 'ADMINISTRATIVE', 'NOTIFICATION']) {
        process.env[`${name}_SERVICE_URL`] = upstreamUrl;
    }

    const app = require('../src/app');
    metrics = require('../src/observability/metrics');
    metrics.trackCircuits(require('../src/resilience/proxy-breakers').circuitStates);
    gateway = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => gateway.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${gateway.address().port}`;
});

after(async () => {
    for (const server of [gateway, upstream]) {
        server?.closeAllConnections();
        await new Promise((resolve) => server ? server.close(resolve) : resolve());
    }
});

test('requisições encaminhadas usam o prefixo da rota, sem ids, e contam também as barradas pela autenticação', async () => {
    await fetch(`${baseUrl}/api/students/123`, { headers: { Authorization: `Bearer ${createToken()}` } });
    await fetch(`${baseUrl}/api/students/456`);
    await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    await fetch(`${baseUrl}/nao-existe`, { headers: { Authorization: `Bearer ${createToken()}` } });

    const text = await metrics.register.metrics();
    assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/api\/students",status_code="200"\} 1/);
    assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/api\/students",status_code="401"\} 1/);
    assert.match(text, /http_request_duration_seconds_count\{method="POST",route="\/api\/auth\/login",status_code="200"\} 1/);
    assert.match(text, /route="unmatched",status_code="404"/);
    assert.doesNotMatch(text, /students\/(123|456)/);
});

test('circuit_breaker_state lista os seis serviços, fechados', async () => {
    const text = await metrics.register.metrics();
    for (const service of ['user-service', 'student-service', 'staff-service', 'academic-service', 'administrative-service', 'notification-service']) {
        assert.match(text, new RegExp(`circuit_breaker_state\\{upstream="${service}"\\} 0`));
    }
});
