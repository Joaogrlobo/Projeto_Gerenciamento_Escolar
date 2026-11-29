// Produção atrás do Caddy: IP real do cliente no rate limit (TRUST_PROXY) e várias origens no CORS.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');

process.env.JWT_SECRET = 'gateway-proxy-test-secret';
process.env.TRUST_PROXY = '1';
process.env.GENERAL_RATE_LIMIT = '2';
process.env.CORS_ORIGIN = 'https://schoolflow.vercel.app, http://localhost:3000/';

const { parseOrigins, parseTrustProxy } = require('../src/config/env');

let server;
let baseUrl;

before(async () => {
    const app = require('../src/app');
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
});

const health = (headers = {}) => fetch(`${baseUrl}/health`, { headers });

test('parseOrigins aceita lista separada por vírgula, ignora espaços e barra final', () => {
    assert.deepEqual(parseOrigins('https://a.vercel.app, http://localhost:3000/'), ['https://a.vercel.app', 'http://localhost:3000']);
    assert.deepEqual(parseOrigins('https://a.app,*'), ['*']);
    assert.deepEqual(parseOrigins(undefined), ['http://localhost:3000']);
});

test('parseTrustProxy só aceita número de saltos', () => {
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy(''), false);
    assert.equal(parseTrustProxy('1'), 1);
    assert.equal(parseTrustProxy('abc'), false);
});

test('com TRUST_PROXY o limite de requisições é contado por cliente, não pelo IP do proxy', async () => {
    const first = [];
    for (let i = 0; i < 3; i += 1) first.push((await health({ 'X-Forwarded-For': '203.0.113.10' })).status);
    assert.deepEqual(first, [200, 200, 429]);
    assert.equal((await health({ 'X-Forwarded-For': '203.0.113.20' })).status, 200);
});

test('CORS libera cada origem da lista e recusa as outras', async () => {
    for (const origin of ['https://schoolflow.vercel.app', 'http://localhost:3000']) {
        const response = await fetch(`${baseUrl}/health`, { method: 'OPTIONS', headers: { Origin: origin, 'X-Forwarded-For': `198.51.100.${origin.length}` } });
        assert.equal(response.headers.get('access-control-allow-origin'), origin, origin);
    }
    const denied = await fetch(`${baseUrl}/health`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'X-Forwarded-For': '198.51.100.99' } });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
});
