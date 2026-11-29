// Regras de cadastro, autenticação e emissão de token de usuários.
const bcrypt = require('bcryptjs');
const usersRepository = require('../repositories/users.repository');
const userTokens = require('./user-tokens.service');
const accountService = require('./account.service');
const privacyService = require('./privacy.service');
const { issueSession } = require('./session.service');
const { BadRequestError, UnauthorizedError } = require('../errors/AppError');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const { isFilledString, normalizeEmail, assertPassword } = require('./validators');

const ROLES = ['admin', 'teacher', 'student', 'parent', 'staff'];
const PUBLIC_ROLES = ['student', 'parent'];

// Cria o usuário e, se o e-mail ainda não é confiável, o token de verificação na mesma transação.
async function createUser({ name, email, password, role }, { emailVerified, privacyPolicyVersion = null }) {
    if (!isFilledString(name) || !isFilledString(email) || !isFilledString(password)) {
        throw new BadRequestError('name, email e password são obrigatórios');
    }
    assertPassword(password);
    const passwordHash = await bcrypt.hash(password, 10);
    return withTransaction(async client => {
        const user = await usersRepository.create(
            { name, email: normalizeEmail(email), passwordHash, role, emailVerified, privacyPolicyVersion },
            client
        );
        await publishEvent('user.registered', { userId: user.id, role: user.role }, client);
        const verificationToken = emailVerified
            ? null
            : await userTokens.issue(user.id, userTokens.PURPOSES.emailVerification, client);
        return { user, verificationToken };
    });
}

// Cadastro público exige o aceite da política de privacidade, que fica registrado com a versão aceita.
async function registerUser(input) {
    privacyService.assertConsent(input);
    const role = PUBLIC_ROLES.includes(input.role) ? input.role : 'student';
    const { user, verificationToken } = await createUser(
        { ...input, role },
        { emailVerified: false, privacyPolicyVersion: privacyService.PRIVACY_POLICY_VERSION }
    );
    await accountService.sendVerificationEmail({ email: normalizeEmail(input.email), name: input.name }, verificationToken);
    return user;
}

// Usuários cadastrados pelo administrador já nascem com e-mail verificado.
async function createAdminUser(input) {
    if (!ROLES.includes(input.role)) {
        throw new BadRequestError('role inválida');
    }
    const { user } = await createUser(input, { emailVerified: true });
    return user;
}

async function login({ email, password }) {
    if (!isFilledString(email) || !isFilledString(password)) {
        throw new BadRequestError('email e password são obrigatórios');
    }
    const user = await usersRepository.findByEmail(normalizeEmail(email));
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        throw new UnauthorizedError('credenciais inválidas');
    }
    const session = issueSession(user);
    await publishEvent('user.logged', { userId: user.id, role: user.role });
    return session;
}

function listUsers() {
    return usersRepository.list();
}

module.exports = { registerUser, createAdminUser, login, listUsers };
