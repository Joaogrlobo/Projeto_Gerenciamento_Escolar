// Validações e normalizações compartilhadas pelos serviços de conta.
const { BadRequestError, UnauthorizedError } = require('../errors/AppError');

const MAX_INT = 2147483647;

function isFilledString(value) {
    return typeof value === 'string' && value.trim() !== '';
}

function normalizeEmail(email) {
    return email.trim().toLowerCase();
}

function assertPassword(password) {
    if (typeof password !== 'string' || password.length < 6) {
        throw new BadRequestError('senha deve ter ao menos 6 caracteres');
    }
}

// Id do usuário vindo do JWT; inválido significa token que não representa uma sessão.
function userIdFromToken(payload) {
    const id = Number(payload?.sub);
    if (!Number.isInteger(id) || id < 1 || id > MAX_INT) {
        throw new UnauthorizedError('token inválido ou expirado');
    }
    return id;
}

module.exports = { isFilledString, normalizeEmail, assertPassword, userIdFromToken };
