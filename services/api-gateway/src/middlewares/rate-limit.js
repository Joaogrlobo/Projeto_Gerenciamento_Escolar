const { rateLimit } = require('express-rate-limit');

// Janela de 1 minuto por IP. O limite geral vale para todas as rotas; o de login e o de recuperação de
// senha, só para as rotas sensíveis. O teste de carga sobe o limite geral por GENERAL_RATE_LIMIT.
function createRateLimiters(loginLimit, generalLimit = 300) {
    const options = {
        windowMs: 60 * 1000,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (_req, res) => res.status(429).json({ error: 'Limite de requisições excedido' })
    };

    return {
        general: rateLimit({ ...options, limit: generalLimit }),
        login: rateLimit({ ...options, limit: loginLimit }),
        passwordRecovery: rateLimit({ ...options, limit: loginLimit })
    };
}

module.exports = createRateLimiters;
