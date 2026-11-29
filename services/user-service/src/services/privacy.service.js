// Direitos do titular previstos na LGPD: acesso e portabilidade (art. 18, II e V) e eliminação da conta (art. 18, VI).
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const usersRepository = require('../repositories/users.repository');
const userTokensRepository = require('../repositories/user-tokens.repository');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const { BadRequestError, ForbiddenError, UnauthorizedError } = require('../errors/AppError');
const { userIdFromToken } = require('./validators');

// Muda quando o texto da política mudar; o consentimento guarda a versão aceita.
const PRIVACY_POLICY_VERSION = '1.0';
const DELETE_CONFIRMATION = 'EXCLUIR';
// Contas da equipe são geridas pela escola; só aluno e responsável excluem a própria conta.
const SELF_DELETE_ROLES = ['student', 'parent'];

function assertConsent(input) {
    if (input?.accept_privacy_policy !== true) {
        throw new BadRequestError('é preciso aceitar a política de privacidade para criar a conta');
    }
}

async function findActiveUser(payload) {
    const user = await usersRepository.findById(userIdFromToken(payload));
    if (!user || user.anonymized_at) {
        throw new UnauthorizedError('usuário não encontrado');
    }
    return user;
}

// Tudo o que o user-service guarda sobre o titular, menos o hash da senha.
async function exportMyData(payload) {
    const user = await findActiveUser(payload);
    return {
        generated_at: new Date().toISOString(),
        account: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            email_verified: user.email_verified === true,
            google_login: Boolean(user.oauth_provider),
            created_at: user.created_at
        },
        consent: {
            privacy_policy_version: user.privacy_policy_version ?? null,
            accepted_at: user.privacy_accepted_at ?? null,
            current_policy_version: PRIVACY_POLICY_VERSION
        }
    };
}

// Anonimiza em vez de apagar: notas e frequência do aluno ficam com a escola por obrigação legal (art. 16, I).
async function deleteMyAccount(payload, { confirm } = {}) {
    if (!SELF_DELETE_ROLES.includes(payload?.role)) {
        throw new ForbiddenError('contas da equipe escolar são excluídas pela administração');
    }
    if (confirm !== DELETE_CONFIRMATION) {
        throw new BadRequestError(`para confirmar, envie confirm igual a ${DELETE_CONFIRMATION}`);
    }
    const userId = userIdFromToken(payload);
    const passwordHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 10);
    await withTransaction(async client => {
        const user = await usersRepository.anonymize(userId, {
            email: `conta-excluida-${userId}@anonimizado.invalid`,
            passwordHash
        }, client);
        if (!user) throw new UnauthorizedError('usuário não encontrado');
        await userTokensRepository.removeAllForUser(userId, client);
        await publishEvent('user.anonymized', { userId, role: user.role }, client);
    });
}

module.exports = { PRIVACY_POLICY_VERSION, DELETE_CONFIRMATION, assertConsent, findActiveUser, exportMyData, deleteMyAccount };
