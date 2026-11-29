// Regras e validações de gerenciamento de alunos.
const studentsRepository = require('../repositories/students.repository');
const guardiansRepository = require('../repositories/guardians.repository');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = require('../errors/AppError');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const { ensureId, isValidId, email: validateEmail, singleParam, positiveInt } = require('../utils/validation');
const { buildCsv } = require('../utils/csv');
const { buildStudentsPdf } = require('../utils/students-pdf');
const { formatDateBR, isoDateInSaoPaulo } = require('../utils/format');
const { forRole } = require('../utils/privacy');
const { recordAccess } = require('./privacy.service');

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1000000;
const MAX_IDS = 200;
const EXPORT_LIMIT = 5000;
const EMAIL_NOT_VERIFIED = 'confirme seu e-mail para acessar os dados do aluno';

function parseIds(value) {
    const text = singleParam(value, 'ids');
    if (!text) return undefined;
    const parts = text.split(',').map(part => part.trim());
    if (parts.some(part => !isValidId(part))) throw new BadRequestError('ids deve ser uma lista de ids separados por vírgula');
    const ids = [...new Set(parts.map(Number))];
    if (ids.length > MAX_IDS) throw new BadRequestError(`ids aceita no máximo ${MAX_IDS} valores`);
    return ids;
}

function parseFilters(query = {}) {
    return {
        search: singleParam(query.q, 'q') || undefined,
        className: singleParam(query.class_name, 'class_name') || undefined
    };
}

const ANONYMIZED = 'aluno anonimizado não pode ser alterado';
const UPDATABLE_FIELDS = ['name', 'birth_date', 'address', 'contact', 'class_name', 'active', 'email'];

async function listStudents(query = {}, user) {
    const filters = { ...parseFilters(query), ids: parseIds(query.ids) };
    const page = positiveInt(query.page, 'page', { fallback: 1, max: MAX_PAGE });
    const pageSize = positiveInt(query.page_size, 'page_size', { fallback: DEFAULT_PAGE_SIZE, max: MAX_PAGE_SIZE });
    const [items, total] = await Promise.all([
        studentsRepository.list(filters, { limit: pageSize, offset: (page - 1) * pageSize }),
        studentsRepository.count(filters)
    ]);
    return {
        items: items.map(student => forRole(student, user)),
        total,
        page,
        page_size: pageSize,
        total_pages: Math.ceil(total / pageSize)
    };
}

const EXPORT_HEADERS = ['Matrícula', 'Nome', 'Nascimento', 'Turma', 'Contato', 'E-mail', 'Endereço', 'Situação'];

function exportRow(student) {
    return [
        student.registration,
        student.name,
        formatDateBR(student.birth_date),
        student.class_name,
        student.contact,
        student.email,
        student.address,
        student.active === false ? 'Inativo' : 'Ativo'
    ];
}

// Exportação em massa é a operação mais sensível: fica registrada com o formato, os filtros e a quantidade.
async function exportStudents(query = {}, user) {
    const format = (singleParam(query.format, 'format') || 'csv').toLowerCase();
    if (!['csv', 'pdf'].includes(format)) throw new BadRequestError('format deve ser csv ou pdf');
    const filters = parseFilters(query);
    const students = await studentsRepository.list(filters, { limit: EXPORT_LIMIT, offset: 0 });
    await recordAccess(user, 'export', {
        details: { format, q: filters.search ?? null, class_name: filters.className ?? null, count: students.length }
    });
    const filename = `alunos-${isoDateInSaoPaulo()}.${format}`;
    if (format === 'csv') {
        return {
            filename,
            contentType: 'text/csv; charset=utf-8',
            body: Buffer.from(buildCsv(EXPORT_HEADERS, students.map(exportRow)), 'utf8')
        };
    }
    return { filename, contentType: 'application/pdf', body: await buildStudentsPdf(students) };
}

async function withGuardians(students) {
    const guardians = await guardiansRepository.listByStudents(students.map(student => student.id));
    return students.map(student => ({
        ...student,
        guardians: guardians.filter(guardian => guardian.student_id === student.id)
    }));
}

// Vínculo por e-mail do token: aluno pelo próprio e-mail, responsável pelo e-mail cadastrado no aluno.
async function listMyStudents(user) {
    if (user?.email_verified !== true || !user.email) throw new ForbiddenError(EMAIL_NOT_VERIFIED);
    const students = user.role === 'parent'
        ? await studentsRepository.findByGuardianEmail(user.email)
        : await studentsRepository.findByEmail(user.email);
    return withGuardians(students);
}

async function getStudent(id, user) {
    ensureId(id);
    const student = await studentsRepository.findById(id);
    if (!student) throw new NotFoundError('aluno não encontrado');
    const guardians = await guardiansRepository.listByStudent(student.id);
    await recordAccess(user, 'view', { studentId: student.id });
    return forRole({ ...student, guardians }, user);
}

// Aluno anonimizado não volta a receber dados pessoais.
async function assertNotAnonymized(id, database) {
    const student = await studentsRepository.findById(id, database);
    if (!student) throw new NotFoundError('aluno não encontrado');
    if (student.anonymized_at) throw new ConflictError(ANONYMIZED);
    return student;
}

// Evento consumido pela notificação para manter a projeção de contatos (aluno + responsáveis).
async function publishContactsUpdated(student, client, guardians) {
    const list = guardians ?? await guardiansRepository.listByStudent(student.id, client);
    await publishEvent('student.contacts_updated', {
        studentId: student.id,
        name: student.name,
        registration: student.registration,
        className: student.class_name ?? null,
        email: student.email ?? null,
        guardians: list.map(guardian => ({ name: guardian.name, email: guardian.email }))
    }, client);
}

const studentEvent = student => ({
    studentId: student.id,
    registration: student.registration,
    name: student.name,
    className: student.class_name ?? null
});

function normalizeEmail(student) {
    if (!('email' in student)) return undefined;
    return validateEmail(student.email === '' ? null : student.email);
}

async function createStudent(student) {
    const { registration, name } = student;
    if (!registration || !name) {
        throw new BadRequestError('registration e name são obrigatórios');
    }
    const data = { ...student, email: normalizeEmail(student) ?? null };
    return withTransaction(async client => {
        const created = await studentsRepository.create(data, client);
        await publishEvent('student.created', studentEvent(created), client);
        await publishContactsUpdated(created, client, []);
        return created;
    });
}

async function updateStudent(id, student, user) {
    ensureId(id);
    const data = { ...student, email: normalizeEmail(student) };
    return withTransaction(async client => {
        await assertNotAnonymized(id, client);
        const updated = await studentsRepository.update(id, data, client);
        if (!updated) throw new NotFoundError('aluno não encontrado');
        await recordAccess(user, 'update', {
            studentId: updated.id,
            details: { fields: UPDATABLE_FIELDS.filter(field => student[field] !== undefined) }
        }, client);
        await publishEvent('student.updated', studentEvent(updated), client);
        await publishContactsUpdated(updated, client);
        return updated;
    });
}

async function deleteStudent(id, user) {
    ensureId(id);
    await withTransaction(async client => {
        const result = await studentsRepository.remove(id, client);
        if (!result.rowCount) throw new NotFoundError('aluno não encontrado');
        await recordAccess(user, 'delete', { studentId: Number(id) }, client);
        await publishEvent('student.deleted', { studentId: Number(id) }, client);
    });
}

module.exports = {
    EMAIL_NOT_VERIFIED,
    assertNotAnonymized,
    listStudents,
    exportStudents,
    listMyStudents,
    getStudent,
    createStudent,
    updateStudent,
    deleteStudent,
    publishContactsUpdated
};
