// Login com Google: state assinado, troca do código e vínculo/criação da conta local.
const { randomBytes, timingSafeEqual } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const google = require('../clients/google.client');
const usersRepository = require('../repositories/users.repository');
const { issueSession } = require('./session.service');
const { PRIVACY_POLICY_VERSION } = require('./privacy.service');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const { BadRequestError, ConflictError, ServiceUnavailableError } = require('../errors/AppError');
const { isFilledString, normalizeEmail } = require('./validators');

const PROVIDER = 'google';
const STATE_PURPOSE = 'oauth-state';

function isGoogleConfigured() {
    return Boolean(config.googleClientId && config.googleClientSecret);
}

function providers() {
    return { google: isGoogleConfigured() };
}

function assertGoogleConfigured() {
    if (!isGoogleConfigured()) {
        throw new ServiceUnavailableError('login com Google não está configurado');
    }
}

const redirectUri = () => `${config.publicApiUrl}/api/auth/oauth/google/callback`;

function createState(nonce) {
    return jwt.sign({ purpose: STATE_PURPOSE, nonce }, config.jwtSecret, { expiresIn: '10m' });
}

function sameNonce(expected, received) {
    if (!isFilledString(received)) return false;
    const a = Buffer.from(expected);
    const b = Buffer.from(received);
    return a.length === b.length && timingSafeEqual(a, b);
}

// O state precisa ser válido e trazer o mesmo nonce do cookie gravado no navegador que iniciou o login.
function verifyState(state, cookieNonce) {
    let payload;
    try {
        payload = typeof state === 'string' && jwt.verify(state, config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
        payload = null;
    }
    if (payload?.purpose !== STATE_PURPOSE || !isFilledString(payload.nonce) || !sameNonce(payload.nonce, cookieNonce)) {
        throw new BadRequestError('sessão de login expirada, tente novamente');
    }
}

// Devolve a URL de consentimento e o nonce que o controller grava em cookie.
function googleStart() {
    assertGoogleConfigured();
    const nonce = randomBytes(16).toString('base64url');
    const url = google.authorizationUrl({ clientId: config.googleClientId, redirectUri: redirectUri(), state: createState(nonce) });
    return { url, nonce };
}

function displayName(profile, email) {
    const name = isFilledString(profile.name) ? profile.name.trim() : email.split('@')[0];
    return name.slice(0, 120);
}

// Procura por (provedor, subject); senão liga pela conta com o mesmo e-mail; senão cria um aluno.
function findOrCreateUser(profile) {
    const subject = String(profile.sub);
    const email = normalizeEmail(profile.email);
    return withTransaction(async client => {
        let user = await usersRepository.findByOAuth(PROVIDER, subject, client);
        if (!user) {
            const existing = await usersRepository.findByEmail(email, client);
            if (existing?.oauth_provider) {
                throw new ConflictError('e-mail já vinculado a outra conta Google');
            }
            if (existing) {
                user = await usersRepository.linkOAuth(existing.id, PROVIDER, subject, client);
            } else {
                // Senha aleatória: a conta só entra pelo Google até o usuário redefinir a senha.
                // O botão do Google avisa que continuar significa aceitar a política de privacidade.
                const passwordHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 10);
                user = await usersRepository.create({
                    name: displayName(profile, email),
                    email,
                    passwordHash,
                    role: 'student',
                    emailVerified: true,
                    oauthProvider: PROVIDER,
                    oauthSubject: subject,
                    privacyPolicyVersion: PRIVACY_POLICY_VERSION
                }, client);
                await publishEvent('user.registered', { userId: user.id, role: user.role }, client);
            }
        }
        await publishEvent('user.logged', { userId: user.id, role: user.role }, client);
        return user;
    });
}

// Devolve o JWT de sessão do usuário autenticado pelo Google.
async function googleCallback({ code, state, error } = {}, cookieNonce) {
    assertGoogleConfigured();
    verifyState(state, cookieNonce);
    if (error) {
        throw new BadRequestError('acesso não autorizado no Google');
    }
    if (!isFilledString(code)) {
        throw new BadRequestError('código de autorização ausente');
    }
    const accessToken = await google.exchangeCode({
        code,
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
        redirectUri: redirectUri()
    });
    const profile = await google.fetchUserInfo(accessToken);
    if (!isFilledString(profile?.sub) || !isFilledString(profile?.email)) {
        throw new BadRequestError('o Google não informou o e-mail da conta');
    }
    if (profile.email_verified !== true && profile.email_verified !== 'true') {
        throw new BadRequestError('o e-mail da conta Google não está verificado');
    }
    return issueSession(await findOrCreateUser(profile)).token;
}

module.exports = { providers, googleStart, googleCallback, STATE_PURPOSE };
