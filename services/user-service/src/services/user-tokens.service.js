// Geração de tokens aleatórios de uso único; só o sha256 vai para o banco.
const { createHash, randomBytes } = require('node:crypto');
const userTokensRepository = require('../repositories/user-tokens.repository');

const PURPOSES = {
    passwordReset: { name: 'password_reset', ttlMs: 60 * 60 * 1000 },
    emailVerification: { name: 'email_verification', ttlMs: 48 * 60 * 60 * 1000 }
};

function hashToken(token) {
    return createHash('sha256').update(token).digest('hex');
}

// Cria um token novo, invalidando os anteriores não usados da mesma finalidade.
async function issue(userId, purpose, database) {
    const token = randomBytes(32).toString('base64url');
    await userTokensRepository.invalidateUnused(userId, purpose.name, database);
    await userTokensRepository.create({
        userId,
        purpose: purpose.name,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + purpose.ttlMs)
    }, database);
    return token;
}

// Devolve o id do usuário dono do token, ou null se inválido, expirado ou já usado.
function consume(token, purpose, database) {
    if (typeof token !== 'string' || token.trim() === '' || token.length > 200) return null;
    return userTokensRepository.consume(hashToken(token.trim()), purpose.name, database);
}

module.exports = { PURPOSES, hashToken, issue, consume };
