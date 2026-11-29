// Adaptador HTTP do login com provedores OAuth (redirecionamentos para o Google e o frontend).
const config = require('../config/env');
const oauthService = require('../services/oauth.service');
const { AppError } = require('../errors/AppError');

// Cookie que amarra o state ao navegador que iniciou o login (proteção contra login CSRF).
const NONCE_COOKIE = 'sf_oauth_nonce';

function nonceCookieOptions() {
    return {
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/auth/oauth',
        secure: config.publicApiUrl.startsWith('https://')
    };
}

// Leitura manual do header Cookie; valores malformados são ignorados.
function readCookie(header, name) {
    for (const part of (header || '').split(';')) {
        const index = part.indexOf('=');
        if (index === -1 || part.slice(0, index).trim() !== name) continue;
        try {
            return decodeURIComponent(part.slice(index + 1).trim());
        } catch {
            return null;
        }
    }
    return null;
}

function providers(req, res) {
    res.json(oauthService.providers());
}

function googleStart(req, res) {
    const { url, nonce } = oauthService.googleStart();
    res.set('Cache-Control', 'no-store');
    res.cookie(NONCE_COOKIE, nonce, { ...nonceCookieOptions(), maxAge: 10 * 60 * 1000 });
    res.redirect(302, url);
}

// Erros nunca viram JSON aqui: o navegador volta ao frontend com uma mensagem curta.
async function googleCallback(req, res) {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    const cookieNonce = readCookie(req.headers.cookie, NONCE_COOKIE);
    res.clearCookie(NONCE_COOKIE, nonceCookieOptions());
    try {
        const token = await oauthService.googleCallback(req.query, cookieNonce);
        res.redirect(302, `${config.appUrl}/oauth/callback#token=${encodeURIComponent(token)}`);
    } catch (error) {
        const known = error instanceof AppError;
        if (!known) console.error('Falha no login com Google:', error.message);
        const message = known ? error.message : 'não foi possível entrar com o Google';
        res.redirect(302, `${config.appUrl}/login?oauth_error=${encodeURIComponent(message)}`);
    }
}

module.exports = { providers, googleStart, googleCallback, NONCE_COOKIE };
