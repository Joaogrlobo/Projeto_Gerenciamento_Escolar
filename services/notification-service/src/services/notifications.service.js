// Regras para formar e consultar notificações de eventos e notificações pessoais.
const db = require('../config/db');
const config = require('../config/env');
const notificationsRepository = require('../repositories/notifications.repository');
const contactsRepository = require('../repositories/student-contacts.repository');
const personalRepository = require('../repositories/personal-notifications.repository');
const mailer = require('../mail/mailer');
const { BadRequestError, ForbiddenError } = require('../errors/AppError');
const { rolesFor } = require('./audience');
const personal = require('./personal');

const PROJECTION_TYPES = new Set(['student.contacts_updated', 'student.deleted', 'student.anonymized', 'user.anonymized']);
const MAX_READ_IDS = 500;

function logFailure(message, error) {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
        ? error.code
        : undefined;
    console.error(message, ...(code ? [{ code }] : []));
}

function firstValue(data, ...keys) {
    for (const key of keys) {
        const value = data?.[key];
        if (value !== undefined && value !== null && value !== '') return value;
    }
    return null;
}

function subject(data, ...keys) {
    return firstValue(data, ...keys) ?? 'desconhecido';
}

function formatMessage(type, data) {
    switch (type) {
        case 'student.created': {
            // Nome para leitura e matrícula para busca: o evento passou a trazer os dois.
            const name = firstValue(data, 'name', 'studentName', 'student_name');
            const registration = firstValue(data, 'registration');
            if (name && registration) return `Aluno cadastrado: ${name} (matrícula ${registration})`;
            return `Aluno cadastrado: ${subject(data, 'name', 'studentName', 'student_name', 'registration', 'studentId', 'student_id')}`;
        }
        case 'enrollment.created':
            return `Matrícula criada: aluno ${subject(data, 'studentName', 'student_name', 'studentId', 'student_id')} em ${subject(data, 'courseName', 'course_name', 'className', 'class_name', 'courseId', 'course_id', 'enrollmentId', 'enrollment_id')}`;
        case 'grade.posted':
            return `Nota lançada: aluno ${subject(data, 'studentName', 'student_name', 'studentId', 'student_id')} — ${subject(data, 'subject', 'courseName', 'course_name', 'courseId', 'course_id')}: ${subject(data, 'grade', 'score', 'value')}`;
        case 'attendance.recorded': {
            const status = firstValue(data, 'status', 'attendanceStatus', 'attendance_status', 'attendance');
            const absent = status
                ? String(status).toLowerCase() === 'absent'
                : data?.present === false || data?.isPresent === false || data?.absent === true;
            const attendance = absent ? 'ausente' : 'presente';
            return `Frequência registrada: aluno ${subject(data, 'studentName', 'student_name', 'studentId', 'student_id')} ${attendance}`;
        }
        case 'student.updated':
            return `Aluno atualizado: ${subject(data, 'registration', 'studentId', 'student_id')}`;
        case 'student.deleted':
            return `Aluno removido: ${subject(data, 'registration', 'studentId', 'student_id')}`;
        case 'student.anonymized':
            return `Aluno anonimizado (LGPD): #${subject(data, 'studentId', 'student_id')}`;
        case 'user.anonymized':
            return `Conta excluída a pedido do titular (LGPD): perfil ${subject(data, 'role')}`;
        case 'employee.created':
            return `Funcionário cadastrado: ${subject(data, 'name', 'employeeId', 'employee_id')}`;
        case 'employee.updated':
            return `Funcionário atualizado: ${subject(data, 'name', 'employeeId', 'employee_id')}`;
        case 'employee.deleted':
            return `Funcionário removido: ${subject(data, 'name', 'employeeId', 'employee_id')}`;
        case 'user.registered':
            return `Novo usuário cadastrado: ${subject(data, 'role')}`;
        case 'grade.updated':
            return `Nota alterada: aluno ${subject(data, 'studentId', 'student_id')} — ${subject(data, 'subject')}: ${subject(data, 'grade', 'score', 'value')}`;
        case 'grade.deleted':
            return `Nota removida: aluno ${subject(data, 'studentId', 'student_id')} — ${subject(data, 'subject')}`;
        case 'average.calculated':
            return `Média atualizada: aluno ${subject(data, 'studentId', 'student_id')} — ${subject(data, 'subject')}: ${subject(data, 'average')}`;
        case 'enrollment.status_changed':
            return `Matrícula do aluno ${subject(data, 'studentId', 'student_id')} alterada: ${subject(data, 'status')}`;
        case 'student.contacts_updated':
            return `Contatos do aluno atualizados: ${subject(data, 'name', 'registration', 'studentId', 'student_id')}`;
        case 'calendar.updated':
            return `Calendário atualizado: ${subject(data, 'title', 'eventId', 'event_id')}`;
        case 'class.created':
            return `Turma criada: ${subject(data, 'name', 'classId', 'class_id')}`;
        case 'schedule.updated':
            return `Horários atualizados: ${subject(data, 'change', 'classId', 'allocationId', 'subjectId')}`;
        case 'teacher.assigned':
            return `Professor ${subject(data, 'teacherName', 'teacher_name', 'teacherId', 'teacher_id')} atribuído a ${subject(data, 'courseName', 'course_name', 'className', 'class_name', 'classId', 'class_id', 'courseId', 'course_id')}`;
        default:
            return type;
    }
}

async function applyProjection(type, data, { eventId, occurredAt }, client) {
    if (type === 'student.contacts_updated') {
        const contact = personal.contactFromEvent(data);
        if (contact) await contactsRepository.upsert({ ...contact, updatedAt: occurredAt }, client);
    } else if (type === 'student.deleted') {
        const studentId = personal.toId(data.studentId ?? data.student_id);
        if (studentId) await contactsRepository.remove(studentId, client);
    } else if (type === 'student.anonymized') {
        // Anonimização (LGPD) chega aqui por evento: some a cópia dos contatos, as notificações
        // pessoais do aluno e o nome dele no histórico de eventos.
        const studentId = personal.toId(data.studentId ?? data.student_id);
        if (!studentId) return;
        await contactsRepository.remove(studentId, client);
        await personalRepository.removeByStudent(studentId, client);
        await notificationsRepository.redactStudent(studentId, eventId, client);
    } else if (type === 'user.anonymized') {
        const userId = personal.toId(data.userId ?? data.user_id);
        if (userId) await notificationsRepository.removeCursor(userId, client);
    }
}

async function createPersonal(eventId, type, draft, client) {
    const contact = await contactsRepository.findById(draft.studentId, client);
    const recipients = personal.recipientsOf(contact);
    if (!recipients.length) return [];
    return personalRepository.insertMany({
        eventId,
        recipients,
        studentId: draft.studentId,
        type,
        title: draft.title,
        message: draft.compose(personal.studentName(contact, draft.studentId))
    }, client);
}

// Falhas de e-mail só são registradas: não devem reprocessar o evento.
async function deliverEmails(rows) {
    if (!mailer.isEnabled()) return;
    await Promise.all(rows.map(async row => {
        try {
            const sent = await mailer.sendMail({
                to: row.recipient_email,
                subject: `SchoolFlow - ${row.title}`,
                text: `${row.message}\n\nAcesse o SchoolFlow para mais detalhes: ${config.appUrl}\n`
            });
            if (!sent) return;
        } catch (error) {
            logFailure('Falha ao enviar e-mail de notificação pessoal', error);
            return;
        }
        try {
            await personalRepository.markEmailed(row.id);
        } catch (error) {
            logFailure('Falha ao marcar notificação pessoal como enviada por e-mail', error);
        }
    }));
}

function toLive(row) {
    return {
        recipients: [row.recipient_email],
        notification: {
            id: row.id,
            type: row.type,
            title: row.title,
            message: row.message,
            student_id: row.student_id,
            created_at: row.created_at
        }
    };
}

// Grava o evento; projeção e notificações pessoais entram na mesma transação, então uma
// reentrega (event_id já registrado) não repete linhas nem e-mails.
async function recordEvent(event) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
        throw new BadRequestError('evento inválido');
    }
    const eventId = event.event_id || event.eventId || event.id;
    if (!eventId || typeof eventId !== 'string' || typeof event.type !== 'string' || !event.type) {
        throw new BadRequestError('evento sem identificador ou tipo');
    }
    const payload = event.data && typeof event.data === 'object' && !Array.isArray(event.data)
        ? event.data
        : {};
    const record = {
        eventId,
        type: event.type,
        message: formatMessage(event.type, payload),
        payload,
        occurredAt: event.occurredAt || event.occurred_at || null,
        audience: rolesFor(event.type)
    };
    const draft = personal.buildPersonal(event.type, payload);
    if (!draft && !PROJECTION_TYPES.has(event.type)) {
        return notificationsRepository.insert(record);
    }

    const result = await db.withTransaction(async client => {
        const row = await notificationsRepository.insert(record, client);
        if (!row) return null;
        await applyProjection(event.type, payload, record, client);
        const created = draft ? await createPersonal(eventId, event.type, draft, client) : [];
        return { row, created };
    });
    if (!result) return null;
    if (!result.created.length) return result.row;
    await deliverEmails(result.created);
    return { ...result.row, personal: result.created.map(toLive) };
}

function parseLimit(limit) {
    let parsedLimit = 50;
    if (limit !== undefined) {
        parsedLimit = Number(limit);
        if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
            throw new BadRequestError('limit deve ser um inteiro entre 1 e 200');
        }
    }
    return Math.min(parsedLimit, 200);
}

async function listNotifications(type, limit, role) {
    return notificationsRepository.list(type || null, parseLimit(limit), role);
}

function countUnread(user) {
    return notificationsRepository.countUnread(user.role, Number(user.sub));
}

function markSeen(user) {
    return notificationsRepository.markSeen(Number(user.sub));
}

// Vínculo por e-mail só vale com e-mail confirmado.
function verifiedEmail(user) {
    const email = user?.email_verified === true ? personal.normalizeEmail(user.email) : null;
    if (!email) throw new ForbiddenError('confirme seu e-mail para acessar os dados do aluno');
    return email;
}

async function listMine(user, limit) {
    return personalRepository.listByRecipient(verifiedEmail(user), parseLimit(limit));
}

function countUnreadMine(user) {
    return personalRepository.countUnread(verifiedEmail(user));
}

async function markMineRead(user, ids) {
    const email = verifiedEmail(user);
    if (ids === undefined || ids === null) return personalRepository.markRead(email);
    if (!Array.isArray(ids) || ids.length > MAX_READ_IDS) {
        throw new BadRequestError(`ids deve ser uma lista com até ${MAX_READ_IDS} identificadores`);
    }
    const parsed = ids.map(personal.toId);
    if (parsed.some(id => id === null)) {
        throw new BadRequestError('ids deve conter apenas inteiros positivos');
    }
    if (!parsed.length) return;
    return personalRepository.markRead(email, [...new Set(parsed)]);
}

module.exports = {
    recordEvent,
    listNotifications,
    countUnread,
    markSeen,
    listMine,
    countUnreadMine,
    markMineRead,
    verifiedEmail,
    formatMessage
};
