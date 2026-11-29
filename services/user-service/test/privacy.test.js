// Testes da LGPD no user-service: consentimento no cadastro, exportação dos dados e exclusão da própria conta.
process.env.JWT_SECRET = 'user-service-test-secret';
delete process.env.SMTP_HOST;

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const config = require('../src/config/env');
const usersRepository = require('../src/repositories/users.repository');
const userTokensRepository = require('../src/repositories/user-tokens.repository');
const mailer = require('../src/services/mailer');
const { PRIVACY_POLICY_VERSION } = require('../src/services/privacy.service');
const { startServer, stub, fakePool, json } = require('./helpers');

const bearer = payload => ({ Authorization: `Bearer ${jwt.sign(payload, config.jwtSecret)}` });
const ana = {
    id: 9,
    name: 'Ana',
    email: 'ana@escola.test',
    role: 'student',
    password_hash: '$2a$10$hash-que-nao-pode-vazar',
    email_verified: true,
    oauth_provider: null,
    privacy_policy_version: '1.0',
    privacy_accepted_at: '2026-11-01T12:00:00.000Z',
    anonymized_at: null,
    created_at: '2026-11-01T12:00:00.000Z'
};
const deleteMe = (headers, body) => ({
    method: 'DELETE',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
});

test('register without accepting the privacy policy returns 400 and creates nothing', async t => {
    fakePool(t);
    const created = stub(t, usersRepository, 'create');
    const url = await startServer(t, app);
    for (const accept of [undefined, false, 'true']) {
        const response = await fetch(`${url}/auth/register`, json({ name: 'Ana', email: 'ana@escola.test', password: 'segredo1', accept_privacy_policy: accept }));
        assert.equal(response.status, 400);
        assert.match((await response.json()).error, /política de privacidade/);
    }
    assert.equal(created.length, 0);
});

test('register stores the accepted privacy policy version', async t => {
    fakePool(t);
    const created = stub(t, usersRepository, 'create', async input => ({ id: 9, name: input.name, email: input.email, role: input.role, email_verified: false }));
    stub(t, userTokensRepository, 'create');
    stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/register`, json({ name: 'Ana', email: 'ana@escola.test', password: 'segredo1', accept_privacy_policy: true }));
    assert.equal(response.status, 201);
    assert.equal(created[0][0].privacyPolicyVersion, PRIVACY_POLICY_VERSION);
});

test('admin-created users do not get a consent record', async t => {
    fakePool(t);
    const created = stub(t, usersRepository, 'create', async input => ({ id: 3, name: input.name, email: input.email, role: input.role, email_verified: true }));
    const url = await startServer(t, app);
    const response = await fetch(`${url}/users`, {
        ...json({ name: 'Prof', email: 'prof@escola.test', password: 'segredo1', role: 'teacher' }),
        headers: { 'Content-Type': 'application/json', ...bearer({ sub: 1, role: 'admin' }) }
    });
    assert.equal(response.status, 201);
    assert.equal(created[0][0].privacyPolicyVersion, null);
});

test('INSERT records consent timestamp only when a policy version is given', async t => {
    const db = fakePool(t);
    await usersRepository.create({ name: 'Ana', email: 'a@b.c', passwordHash: 'h', role: 'student', privacyPolicyVersion: '1.0' });
    const [sql, params] = db.queries[0];
    assert.match(sql, /privacy_accepted_at/);
    assert.match(sql, /CASE WHEN \$8::varchar IS NULL THEN NULL ELSE now\(\) END/);
    assert.equal(params[7], '1.0');
});

test('GET /auth/me/data exports account and consent without the password hash', async t => {
    stub(t, usersRepository, 'findById', async () => ana);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/me/data`, { headers: bearer({ sub: 9, role: 'student' }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.deepEqual(body.account, {
        id: 9, name: 'Ana', email: 'ana@escola.test', role: 'student', email_verified: true, google_login: false,
        created_at: '2026-11-01T12:00:00.000Z'
    });
    assert.deepEqual(body.consent, {
        privacy_policy_version: '1.0', accepted_at: '2026-11-01T12:00:00.000Z', current_policy_version: PRIVACY_POLICY_VERSION
    });
    assert.ok(!JSON.stringify(body).includes('hash'));
});

test('GET /auth/me/data requires a token and rejects anonymized accounts', async t => {
    stub(t, usersRepository, 'findById', async () => ({ ...ana, anonymized_at: '2026-11-20T00:00:00.000Z' }));
    const url = await startServer(t, app);
    assert.equal((await fetch(`${url}/auth/me/data`)).status, 401);
    assert.equal((await fetch(`${url}/auth/me/data`, { headers: bearer({ sub: 9, role: 'student' }) })).status, 401);
});

test('DELETE /auth/me requires the typed confirmation', async t => {
    const anonymized = stub(t, usersRepository, 'anonymize');
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/me`, deleteMe(bearer({ sub: 9, role: 'student' }), { confirm: 'sim' }));
    assert.equal(response.status, 400);
    assert.equal(anonymized.length, 0);
});

test('DELETE /auth/me is refused for school staff accounts', async t => {
    const anonymized = stub(t, usersRepository, 'anonymize');
    const url = await startServer(t, app);
    for (const role of ['admin', 'teacher', 'staff']) {
        const response = await fetch(`${url}/auth/me`, deleteMe(bearer({ sub: 2, role }), { confirm: 'EXCLUIR' }));
        assert.equal(response.status, 403, role);
    }
    assert.equal(anonymized.length, 0);
});

test('DELETE /auth/me anonymizes the account, drops its tokens and publishes user.anonymized in one transaction', async t => {
    const db = fakePool(t);
    const anonymized = stub(t, usersRepository, 'anonymize', async () => ({ id: 9, role: 'parent' }));
    const removedTokens = stub(t, userTokensRepository, 'removeAllForUser');
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/me`, deleteMe(bearer({ sub: 9, role: 'parent' }), { confirm: 'EXCLUIR' }));
    assert.equal(response.status, 204);
    const [id, replacement] = anonymized[0];
    assert.equal(id, 9);
    assert.equal(replacement.email, 'conta-excluida-9@anonimizado.invalid');
    assert.match(replacement.passwordHash, /^\$2[aby]\$10\$/);
    assert.equal(removedTokens[0][0], 9);
    const sql = db.sql();
    assert.equal(sql[0], 'BEGIN');
    const outbox = db.queries.find(([text]) => /INSERT INTO outbox_events/.test(text));
    assert.ok(outbox, 'evento gravado no outbox');
    assert.ok(outbox[1].includes('user.anonymized'));
    assert.equal(sql.at(-1), 'COMMIT');
});

test('DELETE /auth/me on an already anonymized account returns 401', async t => {
    fakePool(t);
    stub(t, usersRepository, 'anonymize', async () => undefined);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/me`, deleteMe(bearer({ sub: 9, role: 'student' }), { confirm: 'EXCLUIR' }));
    assert.equal(response.status, 401);
});

test('anonymize only touches accounts not yet anonymized and clears the Google link', async t => {
    const db = fakePool(t);
    await usersRepository.anonymize(9, { email: 'x@anonimizado.invalid', passwordHash: 'h' });
    const [sql, params] = db.queries[0];
    assert.match(sql, /WHERE id=\$1 AND anonymized_at IS NULL/);
    assert.match(sql, /oauth_provider=NULL, oauth_subject=NULL/);
    assert.deepEqual(params, [9, 'x@anonimizado.invalid', 'h']);
});

test('refresh is refused for an anonymized account', async t => {
    stub(t, usersRepository, 'findById', async () => ({ ...ana, anonymized_at: '2026-11-20T00:00:00.000Z' }));
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/refresh`, { method: 'POST', headers: bearer({ sub: 9, role: 'student' }) });
    assert.equal(response.status, 401);
});
