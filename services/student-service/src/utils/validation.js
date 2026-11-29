// Validações comuns de entrada (ids, textos e e-mails).
const { BadRequestError } = require('../errors/AppError');

const MAX_ID = 2147483647;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidId(value) {
    return /^\d+$/.test(String(value)) && Number(value) >= 1 && Number(value) <= MAX_ID;
}

function ensureId(value, message = 'id de aluno inválido') {
    if (!isValidId(value)) throw new BadRequestError(message);
    return Number(value);
}

// Texto opcional: undefined/null/'' viram null; aplica trim e limite de tamanho.
function optionalText(value, field, max) {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string') throw new BadRequestError(`${field} inválido`);
    const text = value.trim();
    if (text.length > max) throw new BadRequestError(`${field} deve ter no máximo ${max} caracteres`);
    return text || null;
}

function requiredText(value, field, max) {
    const text = optionalText(value, field, max);
    if (!text) throw new BadRequestError(`${field} é obrigatório`);
    return text;
}

// E-mail normalizado em minúsculas; retorna null quando vazio e não obrigatório.
function email(value, field = 'email', { required = false } = {}) {
    const text = required ? requiredText(value, field, 160) : optionalText(value, field, 160);
    if (text === null) return null;
    if (!EMAIL_PATTERN.test(text)) throw new BadRequestError(`${field} inválido`);
    return text.toLowerCase();
}

module.exports = { MAX_ID, isValidId, ensureId, optionalText, requiredText, email };
