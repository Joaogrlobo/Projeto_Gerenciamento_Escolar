// Recuperação de senha, verificação de e-mail e renovação do token de sessão.
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const usersRepository = require('../repositories/users.repository');
const userTokens = require('./user-tokens.service');
const mailer = require('./mailer');
const templates = require('./email-templates');
const { issueSession } = require('./session.service');
const { withTransaction } = require('../config/db');
const { BadRequestError, ConflictError, UnauthorizedError } = require('../errors/AppError');
const { isFilledString, normalizeEmail, assertPassword, userIdFromToken } = require('./validators');

const { PURPOSES } = userTokens;
const INVALID_TOKEN = 'token inválido ou expirado';

const appLink = (path, token) => `${config.appUrl}${path}?token=${encodeURIComponent(token)}`;

function sendVerificationEmail({ email, name }, token) {
    return mailer.sendMail(templates.emailVerification({ to: email, name, link: appLink('/verify-email', token) }));
}

// Mesmo resultado exista ou não o e-mail, para não revelar quem tem conta.
async function forgotPassword({ email }) {
    if (!isFilledString(email)) {
        throw new BadRequestError('email é obrigatório');
    }
    const user = await usersRepository.findByEmail(normalizeEmail(email));
    if (!user) return;
    const token = await withTransaction(client => userTokens.issue(user.id, PURPOSES.passwordReset, client));
    // Sem await: o tempo de resposta não deve depender do envio (sendMail nunca lança erro).
    mailer.sendMail(templates.passwordReset({ to: user.email, name: user.name, link: appLink('/reset-password', token) }));
}

async function resetPassword({ token, password }) {
    if (!isFilledString(token)) {
        throw new BadRequestError(INVALID_TOKEN);
    }
    assertPassword(password);
    const passwordHash = await bcrypt.hash(password, 10);
    await withTransaction(async client => {
        const userId = await userTokens.consume(token, PURPOSES.passwordReset, client);
        if (!userId || !(await usersRepository.updatePassword(userId, passwordHash, client))) {
            throw new BadRequestError(INVALID_TOKEN);
        }
    });
}

async function verifyEmail({ token }) {
    if (!isFilledString(token)) {
        throw new BadRequestError(INVALID_TOKEN);
    }
    return withTransaction(async client => {
        const userId = await userTokens.consume(token, PURPOSES.emailVerification, client);
        const user = userId && await usersRepository.markEmailVerified(userId, client);
        if (!user) {
            throw new BadRequestError(INVALID_TOKEN);
        }
        return { verified: true, email: user.email };
    });
}

async function findSessionUser(payload) {
    const user = await usersRepository.findById(userIdFromToken(payload));
    if (!user) {
        throw new UnauthorizedError('usuário não encontrado');
    }
    return user;
}

async function resendVerification(payload) {
    const user = await findSessionUser(payload);
    if (user.email_verified) {
        throw new ConflictError('e-mail já verificado');
    }
    const token = await withTransaction(client => userTokens.issue(user.id, PURPOSES.emailVerification, client));
    await sendVerificationEmail(user, token);
}

async function refresh(payload) {
    return issueSession(await findSessionUser(payload));
}

module.exports = { sendVerificationEmail, forgotPassword, resetPassword, verifyEmail, resendVerification, refresh };
