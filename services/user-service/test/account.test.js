// Testes de recuperação de senha, verificação de e-mail, renovação de token e payload do JWT.
process.env.JWT_SECRET = 'user-service-test-secret';
delete process.env.SMTP_HOST;

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const config = require('../src/config/env');
const usersRepository = require('../src/repositories/users.repository');
const userTokensRepository = require('../src/repositories/user-tokens.repository');
const mailer = require('../src/services/mailer');
const { startServer, stub, fakePool, json } = require('./helpers');

const sha256 = value => createHash('sha256').update(value).digest('hex');
const tokenFromLink = text => new URL(text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
const bearer = payload => ({ Authorization: `Bearer ${jwt.sign(payload, config.jwtSecret)}` });

test('forgot-password returns 202 for unknown email without creating token or sending mail', async t => {
    fakePool(t);
    stub(t, usersRepository, 'findByEmail');
    const created = stub(t, userTokensRepository, 'create');
    const mails = stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/forgot-password`, json({ email: 'ninguem@escola.test' }));
    assert.equal(response.status, 202);
    assert.ok((await response.json()).message);
    assert.equal(created.length, 0);
    assert.equal(mails.length, 0);
});

test('forgot-password without email returns 400', async t => {
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/forgot-password`, json({}));
    assert.equal(response.status, 400);
});

test('forgot-password invalidates old tokens, stores only the hash and emails the link', async t => {
    fakePool(t);
    const lookups = stub(t, usersRepository, 'findByEmail', async () => ({ id: 7, name: 'Ana', email: 'ana@escola.test' }));
    const order = [];
    const invalidated = stub(t, userTokensRepository, 'invalidateUnused', async () => order.push('invalidate'));
    const created = stub(t, userTokensRepository, 'create', async () => order.push('create'));
    const mails = stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/forgot-password`, json({ email: ' ANA@escola.test ' }));
    assert.equal(response.status, 202);
    assert.deepEqual(lookups[0], ['ana@escola.test']);
    assert.deepEqual(order, ['invalidate', 'create']);
    assert.deepEqual(invalidated[0].slice(0, 2), [7, 'password_reset']);
    assert.equal(mails.length, 1);
    const [mail] = mails[0];
    assert.equal(mail.to, 'ana@escola.test');
    assert.ok(mail.text.includes(`${config.appUrl}/reset-password?token=`));
    assert.ok(mail.html.includes('/reset-password?token='));
    const token = tokenFromLink(mail.text);
    assert.equal(Buffer.from(token, 'base64url').length, 32);
    const [record] = created[0];
    assert.equal(record.userId, 7);
    assert.equal(record.purpose, 'password_reset');
    assert.equal(record.tokenHash, sha256(token));
    assert.notEqual(record.tokenHash, token);
    const ttl = record.expiresAt.getTime() - Date.now();
    assert.ok(ttl > 59 * 60 * 1000 && ttl <= 60 * 60 * 1000);
});

test('reset-password with invalid token returns 400', async t => {
    fakePool(t);
    stub(t, userTokensRepository, 'consume', async () => null);
    const updates = stub(t, usersRepository, 'updatePassword', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/reset-password`, json({ token: 'nao-existe', password: 'novasenha' }));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'token inválido ou expirado' });
    assert.equal(updates.length, 0);
});

test('reset-password with short password returns 400 and keeps the token', async t => {
    fakePool(t);
    const consumed = stub(t, userTokensRepository, 'consume', async () => 7);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/reset-password`, json({ token: 'abc', password: '123' }));
    assert.equal(response.status, 400);
    assert.equal(consumed.length, 0);
});

test('reset-password consumes the hashed token and changes the password', async t => {
    const db = fakePool(t);
    const consumed = stub(t, userTokensRepository, 'consume', async () => 7);
    const updates = stub(t, usersRepository, 'updatePassword', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/reset-password`, json({ token: 'token-secreto', password: 'novasenha' }));
    assert.equal(response.status, 204);
    assert.deepEqual(consumed[0].slice(0, 2), [sha256('token-secreto'), 'password_reset']);
    const [userId, passwordHash] = updates[0];
    assert.equal(userId, 7);
    assert.ok(await bcrypt.compare('novasenha', passwordHash));
    assert.deepEqual(db.sql().filter(sql => /^(BEGIN|COMMIT)$/.test(sql)), ['BEGIN', 'COMMIT']);
});

test('token consumption is single use, checks expiry and password change verifies the email', async () => {
    const queries = [];
    const database = { query: async (sql, params) => { queries.push([sql, params]); return { rows: [{ user_id: 3 }], rowCount: 1 }; } };
    assert.equal(await userTokensRepository.consume('h'.repeat(64), 'password_reset', database), 3);
    assert.match(queries[0][0], /SET used_at=now\(\)/);
    assert.match(queries[0][0], /used_at IS NULL/);
    assert.match(queries[0][0], /expires_at > now\(\)/);
    assert.deepEqual(queries[0][1], ['h'.repeat(64), 'password_reset']);
    await usersRepository.updatePassword(3, 'hash', database);
    assert.match(queries[1][0], /email_verified=true/);
});

test('verify-email marks the user as verified', async t => {
    fakePool(t);
    const consumed = stub(t, userTokensRepository, 'consume', async () => 5);
    const marked = stub(t, usersRepository, 'markEmailVerified', async id => ({ id, email: 'ana@escola.test', email_verified: true }));
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/verify-email`, json({ token: 'tok' }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { verified: true, email: 'ana@escola.test' });
    assert.deepEqual(consumed[0].slice(0, 2), [sha256('tok'), 'email_verification']);
    assert.deepEqual(marked[0].slice(0, 1), [5]);
});

test('verify-email with invalid or missing token returns 400', async t => {
    fakePool(t);
    stub(t, userTokensRepository, 'consume', async () => null);
    const marked = stub(t, usersRepository, 'markEmailVerified');
    const url = await startServer(t, app);
    for (const body of [{ token: 'expirado' }, {}, { token: 42 }]) {
        const response = await fetch(`${url}/auth/verify-email`, json(body));
        assert.equal(response.status, 400, JSON.stringify(body));
    }
    assert.equal(marked.length, 0);
});

test('public register creates unverified user and emails a 48h verification link', async t => {
    const db = fakePool(t);
    const createdUsers = stub(t, usersRepository, 'create', async input => ({ id: 9, name: input.name, email: input.email, role: input.role, email_verified: false }));
    const tokens = stub(t, userTokensRepository, 'create');
    const mails = stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/register`, json({ name: 'Ana', email: 'Ana@Escola.test', password: 'segredo1', role: 'admin', accept_privacy_policy: true }));
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.role, 'student');
    assert.equal(body.email_verified, false);
    assert.equal(createdUsers[0][0].emailVerified, false);
    assert.equal(mails[0][0].to, 'ana@escola.test');
    const token = tokenFromLink(mails[0][0].text);
    assert.ok(mails[0][0].text.includes(`${config.appUrl}/verify-email?token=`));
    assert.equal(tokens[0][0].purpose, 'email_verification');
    assert.equal(tokens[0][0].tokenHash, sha256(token));
    const ttl = tokens[0][0].expiresAt.getTime() - Date.now();
    assert.ok(ttl > 47 * 3600 * 1000 && ttl <= 48 * 3600 * 1000);
    assert.equal(db.sql().at(-1), 'COMMIT');
});

test('admin-created users are verified and get no verification email', async t => {
    fakePool(t);
    const createdUsers = stub(t, usersRepository, 'create', async input => ({ id: 10, name: input.name, email: input.email, role: input.role, email_verified: true }));
    const tokens = stub(t, userTokensRepository, 'create');
    const mails = stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/users`, {
        ...json({ name: 'Prof', email: 'prof@escola.test', password: 'segredo1', role: 'teacher' }),
        headers: { 'Content-Type': 'application/json', ...bearer({ sub: 1, role: 'admin' }) }
    });
    assert.equal(response.status, 201);
    assert.equal(createdUsers[0][0].emailVerified, true);
    assert.equal(tokens.length, 0);
    assert.equal(mails.length, 0);
});

test('login token payload includes email and email_verified, even for unverified users', async t => {
    fakePool(t);
    const passwordHash = await bcrypt.hash('segredo1', 4);
    stub(t, usersRepository, 'findByEmail', async () => ({
        id: 4, name: 'Ana', email: 'ana@escola.test', role: 'student', email_verified: false, password_hash: passwordHash
    }));
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/login`, json({ email: 'ana@escola.test', password: 'segredo1' }));
    assert.equal(response.status, 200);
    const { token, user } = await response.json();
    const payload = jwt.verify(token, config.jwtSecret);
    assert.equal(payload.sub, 4);
    assert.equal(payload.name, 'Ana');
    assert.equal(payload.role, 'student');
    assert.equal(payload.email, 'ana@escola.test');
    assert.equal(payload.email_verified, false);
    assert.deepEqual(user, { id: 4, name: 'Ana', email: 'ana@escola.test', role: 'student', email_verified: false });
    assert.ok(payload.exp - payload.iat === 2 * 3600);
});

test('refresh reissues the token from the current database row', async t => {
    stub(t, usersRepository, 'findById', async id => ({ id, name: 'Ana', email: 'ana@escola.test', role: 'parent', email_verified: true }));
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/refresh`, {
        method: 'POST',
        headers: bearer({ sub: 4, name: 'Ana', role: 'parent', email: 'ana@escola.test', email_verified: false })
    });
    assert.equal(response.status, 200);
    const { token, user } = await response.json();
    assert.equal(jwt.verify(token, config.jwtSecret).email_verified, true);
    assert.equal(user.email_verified, true);
});

test('refresh returns 401 without token or when the user no longer exists', async t => {
    stub(t, usersRepository, 'findById');
    const url = await startServer(t, app);
    assert.equal((await fetch(`${url}/auth/refresh`, { method: 'POST' })).status, 401);
    const response = await fetch(`${url}/auth/refresh`, { method: 'POST', headers: bearer({ sub: 99, role: 'student' }) });
    assert.equal(response.status, 401);
    const noSubject = await fetch(`${url}/auth/refresh`, { method: 'POST', headers: bearer({ role: 'student' }) });
    assert.equal(noSubject.status, 401);
});

test('resend-verification returns 409 when already verified', async t => {
    stub(t, usersRepository, 'findById', async id => ({ id, email: 'a@escola.test', email_verified: true }));
    const mails = stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/resend-verification`, { method: 'POST', headers: bearer({ sub: 4 }) });
    assert.equal(response.status, 409);
    assert.equal(mails.length, 0);
});

test('resend-verification replaces pending tokens and sends a new link', async t => {
    fakePool(t);
    stub(t, usersRepository, 'findById', async id => ({ id, name: 'Ana', email: 'a@escola.test', email_verified: false }));
    const invalidated = stub(t, userTokensRepository, 'invalidateUnused');
    const tokens = stub(t, userTokensRepository, 'create');
    const mails = stub(t, mailer, 'sendMail', async () => true);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/resend-verification`, { method: 'POST', headers: bearer({ sub: 4 }) });
    assert.equal(response.status, 202);
    assert.deepEqual(invalidated[0].slice(0, 2), [4, 'email_verification']);
    assert.equal(tokens[0][0].tokenHash, sha256(tokenFromLink(mails[0][0].text)));
    assert.equal(401, (await fetch(`${url}/auth/resend-verification`, { method: 'POST' })).status);
});

test('mailer without SMTP_HOST logs that the mail was not sent, without the link', async t => {
    const logs = [];
    stub(t, console, 'log', (...args) => logs.push(args.join(' ')));
    const sent = await mailer.sendMail({ to: 'a@escola.test', subject: 'Assunto', text: 'link ?token=segredo', html: '<p>segredo</p>' });
    assert.equal(sent, false);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /não enviado/);
    assert.equal(logs[0].includes('segredo'), false);
});
