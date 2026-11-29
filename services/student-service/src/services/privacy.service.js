// LGPD no cadastro de alunos: registro das operações com dados pessoais (art. 37) e anonimização (art. 18, IV e VI).
const accessLogRepository = require('../repositories/access-log.repository');
const studentsRepository = require('../repositories/students.repository');
const guardiansRepository = require('../repositories/guardians.repository');
const documentsRepository = require('../repositories/documents.repository');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const { BadRequestError, ConflictError, NotFoundError } = require('../errors/AppError');
const { ensureId, isValidId, singleParam, positiveInt } = require('../utils/validation');

const ACTIONS = ['view', 'export', 'update', 'delete', 'anonymize', 'document_upload', 'document_download', 'document_delete'];
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

// O registro fica no mesmo banco dos dados: se ele falhar, a operação falha junto e nada passa sem rastro.
function recordAccess(user, action, { studentId = null, details = {} } = {}, database) {
    return accessLogRepository.insert({
        studentId,
        actorId: isValidId(user?.sub) ? Number(user.sub) : null,
        actorRole: typeof user?.role === 'string' ? user.role : 'desconhecido',
        action,
        details
    }, database);
}

async function listAccessLog(query = {}) {
    const studentIdText = singleParam(query.student_id, 'student_id');
    const action = singleParam(query.action, 'action') || undefined;
    if (action && !ACTIONS.includes(action)) throw new BadRequestError(`action deve ser um de: ${ACTIONS.join(', ')}`);
    const filters = { studentId: studentIdText ? ensureId(studentIdText) : undefined, action };
    const page = positiveInt(query.page, 'page', { fallback: 1, max: 1000000 });
    const pageSize = positiveInt(query.page_size, 'page_size', { fallback: DEFAULT_PAGE_SIZE, max: MAX_PAGE_SIZE });
    const [items, total] = await Promise.all([
        accessLogRepository.list(filters, { limit: pageSize, offset: (page - 1) * pageSize }),
        accessLogRepository.count(filters)
    ]);
    return { items, total, page, page_size: pageSize, total_pages: Math.ceil(total / pageSize) };
}

// Mantém id e turma (histórico acadêmico é obrigação legal da escola) e apaga o resto que identifica o aluno:
// dados cadastrais, responsáveis e documentos. O evento leva a anonimização às notificações.
async function anonymizeStudent(id, user) {
    const studentId = ensureId(id);
    return withTransaction(async client => {
        const anonymized = await studentsRepository.anonymize(studentId, client);
        if (!anonymized) {
            const existing = await studentsRepository.findById(studentId, client);
            if (!existing) throw new NotFoundError('aluno não encontrado');
            throw new ConflictError('aluno já anonimizado');
        }
        await guardiansRepository.removeAllByStudent(studentId, client);
        await documentsRepository.removeAllByStudent(studentId, client);
        await recordAccess(user, 'anonymize', { studentId }, client);
        await publishEvent('student.anonymized', { studentId }, client);
        return { ...anonymized, guardians: [] };
    });
}

module.exports = { ACTIONS, recordAccess, listAccessLog, anonymizeStudent };
