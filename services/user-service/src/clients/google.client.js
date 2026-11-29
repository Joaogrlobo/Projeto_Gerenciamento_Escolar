// Cliente HTTP do OAuth2/OpenID Connect do Google (fluxo authorization code no servidor).
const AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const TIMEOUT_MS = 10000;

function authorizationUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        prompt: 'select_account'
    });
    return `${AUTHORIZATION_URL}?${params}`;
}

// As mensagens de erro nunca incluem o código, os tokens ou o corpo da resposta do Google.
async function exchangeCode({ code, clientId, clientSecret, redirectUri }) {
    const response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code'
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) {
        throw new Error(`Google recusou a troca do código (HTTP ${response.status})`);
    }
    const body = await response.json();
    if (typeof body?.access_token !== 'string') {
        throw new Error('resposta de token do Google sem access_token');
    }
    return body.access_token;
}

async function fetchUserInfo(accessToken) {
    const response = await fetch(USERINFO_URL, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) {
        throw new Error(`Google recusou a leitura do perfil (HTTP ${response.status})`);
    }
    return response.json();
}

module.exports = { authorizationUrl, exchangeCode, fetchUserInfo };
