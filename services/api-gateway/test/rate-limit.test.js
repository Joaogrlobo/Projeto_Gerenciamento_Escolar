const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const express = require('express');
const createRateLimiters = require('../src/middlewares/rate-limit');

let server;
let baseUrl;

before(async () => {
    const app = express();
    const limiters = createRateLimiters(20, 3);
    app.get('/geral', limiters.general, (_req, res) => res.json({ ok: true }));
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('limite geral configurável: recusa com 429 a partir da requisição acima do limite', async () => {
    const statuses = [];
    for (let i = 0; i < 4; i += 1) {
        statuses.push((await fetch(`${baseUrl}/geral`)).status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 429]);
});

test('limite geral padrão continua 300 por minuto', () => {
    delete require.cache[require.resolve('../src/config/env')];
    const previous = process.env.GENERAL_RATE_LIMIT;
    delete process.env.GENERAL_RATE_LIMIT;
    assert.equal(require('../src/config/env').generalRateLimit, 300);

    process.env.GENERAL_RATE_LIMIT = '5000';
    delete require.cache[require.resolve('../src/config/env')];
    assert.equal(require('../src/config/env').generalRateLimit, 5000);

    if (previous === undefined) delete process.env.GENERAL_RATE_LIMIT;
    else process.env.GENERAL_RATE_LIMIT = previous;
    delete require.cache[require.resolve('../src/config/env')];
});
