// Testes do login com Google: provedores, início do fluxo, validação do state e callback.
process.env.JWT_SECRET = 'user-service-test-secret';

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const config = require('../src/config/env');
const usersRepository = require('../src/repositories/users.repository');
const oauthService = require('../src/services/oauth.service');
const { startServer, stub, fakePool } = require('./helpers');

const realFetch = globalThis.fetch;
const manual = { redirect: 'manual' };

function configureGoogle(t, clientId = 'client-id', clientSecret = 'client-secret') {
    const original = { id: config.googleClientId, secret: config.googleClientSecret };
    config.googleClientId = clientId;
    config.googleClientSecret = clientSecret;
    t.after(() => {
        config.googleClientId = original.id;
        config.googleClientSecret = original.secret;
    });
}

// Responde às chamadas ao Google com dados falsos e deixa passar as chamadas ao servidor de teste.
function fakeGoogle(t, profile, { tokenStatus = 200 } = {}) {
    const calls = [];
    globalThis.fetch = async (url, options = {}) => {
        const target = String(url);
        if (target.startsWith('http://127.0.0.1')) return realFetch(url, options);
        calls.push({ url: target, options });
        assert.ok(options.signal, 'chamada ao Google sem timeout');
        if (target === 'https://oauth2.googleapis.com/token') {
            return Response.json(tokenStatus === 200 ? { access_token: 'google-access-token' } : { error: 'invalid_grant' }, { status: tokenStatus });
        }
        if (target === 'https://openidconnect.googleapis.com/v1/userinfo') {
            return Response.json(profile);
        }
        throw new Error(`URL inesperada: ${target}`);
    };
    t.after(() => { globalThis.fetch = realFetch; });
    return calls;
}

// Inicia o fluxo como o navegador faria: state na URL e o mesmo nonce no cookie.
function startFlow() {
    const { url, nonce } = oauthService.googleStart();
    return { state: new URL(url).searchParams.get('state'), nonce };
}

const withCookie = nonce => ({ ...manual, headers: { Cookie: `outro=1; sf_oauth_nonce=${nonce}` } });

async function callWithFlow(url, params = { code: 'c' }) {
    const { state, nonce } = startFlow();
    return fetch(callbackUrl(url, { ...params, state }), withCookie(nonce));
}

function callbackUrl(url, params) {
    return `${url}/auth/oauth/google/callback?${new URLSearchParams(params)}`;
}

function oauthError(location) {
    const target = new URL(location);
    assert.equal(`${target.origin}${target.pathname}`, `${config.appUrl}/login`);
    return target.searchParams.get('oauth_error');
}

test('providers endpoint reflects Google configuration', async t => {
    const url = await startServer(t, app);
    configureGoogle(t, null, null);
    assert.deepEqual(await (await fetch(`${url}/auth/oauth/providers`)).json(), { google: false });
    config.googleClientId = 'only-id';
    assert.deepEqual(await (await fetch(`${url}/auth/oauth/providers`)).json(), { google: false });
    config.googleClientSecret = 'secret';
    assert.deepEqual(await (await fetch(`${url}/auth/oauth/providers`)).json(), { google: true });
});

test('start returns 503 when Google is not configured', async t => {
    configureGoogle(t, null, null);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/oauth/google/start`, manual);
    assert.equal(response.status, 503);
    assert.ok((await response.json()).error);
});

test('start redirects to Google consent with a signed short-lived state', async t => {
    configureGoogle(t);
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/oauth/google/start`, manual);
    assert.equal(response.status, 302);
    const location = new URL(response.headers.get('location'));
    assert.equal(`${location.origin}${location.pathname}`, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(location.searchParams.get('client_id'), 'client-id');
    assert.equal(location.searchParams.get('response_type'), 'code');
    assert.equal(location.searchParams.get('scope'), 'openid email profile');
    assert.equal(location.searchParams.get('redirect_uri'), `${config.publicApiUrl}/api/auth/oauth/google/callback`);
    const state = jwt.verify(location.searchParams.get('state'), config.jwtSecret);
    assert.equal(state.purpose, 'oauth-state');
    assert.ok(state.nonce.length >= 16);
    assert.equal(state.exp - state.iat, 600);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, new RegExp(`^sf_oauth_nonce=${state.nonce};`));
    assert.match(cookie, /Max-Age=600/);
    assert.match(cookie, /Path=\/api\/auth\/oauth/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(cookie, /Secure/);
});

test('start marks the nonce cookie Secure when the public API is https', async t => {
    configureGoogle(t);
    const original = config.publicApiUrl;
    config.publicApiUrl = 'https://api.schoolflow.test';
    t.after(() => { config.publicApiUrl = original; });
    const url = await startServer(t, app);
    const response = await fetch(`${url}/auth/oauth/google/start`, manual);
    assert.match(response.headers.get('set-cookie'), /; Secure/);
});

test('callback rejects a valid state without the nonce cookie or with a different one', async t => {
    configureGoogle(t);
    const calls = fakeGoogle(t, {});
    const url = await startServer(t, app);
    const { state, nonce } = startFlow();
    const other = startFlow().nonce;
    const attempts = [
        manual,
        { ...manual, headers: { Cookie: 'sf_oauth_nonce=' } },
        withCookie(other),
        withCookie(`${nonce}x`),
        { ...manual, headers: { Cookie: `sf_oauth_nonce_x=${nonce}` } }
    ];
    for (const options of attempts) {
        const response = await fetch(callbackUrl(url, { code: 'c', state }), options);
        assert.equal(response.status, 302);
        assert.ok(oauthError(response.headers.get('location')), JSON.stringify(options.headers));
    }
    assert.equal(calls.length, 0);
});

test('callback rejects missing, forged, expired or reused session tokens as state', async t => {
    configureGoogle(t);
    const calls = fakeGoogle(t, {});
    const url = await startServer(t, app);
    const states = [
        null,
        'nao-e-um-jwt',
        jwt.sign({ purpose: 'oauth-state', nonce: 'abcdefghijklmnop' }, 'outro-segredo'),
        jwt.sign({ purpose: 'oauth-state', nonce: 'abcdefghijklmnop', exp: Math.floor(Date.now() / 1000) - 60 }, config.jwtSecret),
        jwt.sign({ sub: 1, role: 'admin' }, config.jwtSecret)
    ];
    for (const state of states) {
        const params = state ? { code: 'abc', state } : { code: 'abc' };
        const response = await fetch(callbackUrl(url, params), withCookie('abcdefghijklmnop'));
        assert.equal(response.status, 302);
        assert.ok(oauthError(response.headers.get('location')));
    }
    assert.equal(calls.length, 0);
});

test('callback creates a verified student for a new Google account', async t => {
    configureGoogle(t);
    const db = fakePool(t);
    const calls = fakeGoogle(t, { sub: 'google-123', email: 'Novo@Gmail.com', email_verified: true, name: 'Novo Aluno' });
    stub(t, usersRepository, 'findByOAuth');
    stub(t, usersRepository, 'findByEmail');
    const created = stub(t, usersRepository, 'create', async input => ({
        id: 21, name: input.name, email: input.email, role: input.role, email_verified: input.emailVerified
    }));
    const url = await startServer(t, app);
    const response = await callWithFlow(url, { code: 'auth-code' });
    assert.equal(response.status, 302);
    const location = response.headers.get('location');
    assert.ok(location.startsWith(`${config.appUrl}/oauth/callback#token=`), location);
    const cleared = response.headers.get('set-cookie');
    assert.match(cleared, /^sf_oauth_nonce=;/);
    assert.match(cleared, /Path=\/api\/auth\/oauth/);
    assert.match(cleared, /Expires=Thu, 01 Jan 1970/);
    const payload = jwt.verify(decodeURIComponent(location.split('#token=')[1]), config.jwtSecret);
    assert.deepEqual(
        { sub: payload.sub, role: payload.role, email: payload.email, email_verified: payload.email_verified, name: payload.name },
        { sub: 21, role: 'student', email: 'novo@gmail.com', email_verified: true, name: 'Novo Aluno' }
    );
    const [input] = created[0];
    assert.equal(input.oauthProvider, 'google');
    assert.equal(input.oauthSubject, 'google-123');
    assert.match(input.passwordHash, /^\$2[aby]\$/);
    const tokenRequest = new URLSearchParams(calls[0].options.body);
    assert.equal(tokenRequest.get('code'), 'auth-code');
    assert.equal(tokenRequest.get('grant_type'), 'authorization_code');
    assert.equal(tokenRequest.get('redirect_uri'), `${config.publicApiUrl}/api/auth/oauth/google/callback`);
    assert.equal(calls[1].options.headers.Authorization, 'Bearer google-access-token');
    const events = db.queries.filter(([sql]) => /outbox_events/.test(sql)).map(([, params]) => params[1]);
    assert.deepEqual(events, ['user.registered', 'user.logged']);
    assert.equal(db.sql().at(-1), 'COMMIT');
});

test('callback links an existing account with the same email', async t => {
    configureGoogle(t);
    fakePool(t);
    fakeGoogle(t, { sub: 'google-9', email: 'prof@escola.test', email_verified: true, name: 'Prof' });
    stub(t, usersRepository, 'findByOAuth');
    stub(t, usersRepository, 'findByEmail', async email => ({ id: 3, email, oauth_provider: null }));
    const linked = stub(t, usersRepository, 'linkOAuth', async id => ({
        id, name: 'Prof', email: 'prof@escola.test', role: 'teacher', email_verified: true
    }));
    const created = stub(t, usersRepository, 'create');
    const url = await startServer(t, app);
    const response = await callWithFlow(url);
    const location = response.headers.get('location');
    assert.ok(location.includes('/oauth/callback#token='), location);
    assert.deepEqual(linked[0].slice(0, 3), [3, 'google', 'google-9']);
    assert.equal(created.length, 0);
    assert.equal(jwt.decode(location.split('#token=')[1]).role, 'teacher');
});

test('callback rejects Google accounts with unverified email', async t => {
    configureGoogle(t);
    fakePool(t);
    fakeGoogle(t, { sub: 'google-5', email: 'x@gmail.com', email_verified: false });
    const lookups = stub(t, usersRepository, 'findByOAuth');
    const url = await startServer(t, app);
    const response = await callWithFlow(url);
    assert.equal(response.status, 302);
    assert.match(oauthError(response.headers.get('location')), /não está verificado/);
    assert.equal(lookups.length, 0);
});

test('callback failure on token exchange redirects without leaking the code', async t => {
    configureGoogle(t);
    fakeGoogle(t, {}, { tokenStatus: 400 });
    const errors = [];
    stub(t, console, 'error', (...args) => errors.push(args.join(' ')));
    const url = await startServer(t, app);
    const response = await callWithFlow(url, { code: 'codigo-secreto' });
    assert.equal(response.status, 302);
    assert.ok(oauthError(response.headers.get('location')));
    assert.equal(errors.some(line => line.includes('codigo-secreto')), false);
});
