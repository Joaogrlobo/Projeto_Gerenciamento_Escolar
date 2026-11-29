// Chamada por QR Code: abertura de sessão com token de uso temporário, check-in do aluno e fechamento.
const crypto = require('node:crypto');
const repository = require('../repositories/attendance-sessions.repository');
const dependencies = require('../clients/dependencies.client');
const { linkedStudents } = require('./linked-students.service');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const {
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError
} = require('../errors/AppError');
const { validId, validDate, today } = require('../utils/academic');

const DEFAULT_TTL_MINUTES = 15;
const MAX_TTL_MINUTES = 120;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,128}$/;

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

function publicSession({ token_hash: _hash, ...session }) {
    return session;
}

function parseTtl(value) {
    if (value === undefined || value === null || value === '') return DEFAULT_TTL_MINUTES;
    const ttl = Number(value);
    if (!/^\d+$/.test(String(value)) || ttl < 1 || ttl > MAX_TTL_MINUTES) {
        throw new BadRequestError(`ttl_minutes deve ser um inteiro de 1 a ${MAX_TTL_MINUTES}`);
    }
    return ttl;
}

function parseSubject(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) {
        throw new BadRequestError('subject inválido');
    }
    return value.trim();
}

async function create(input, user, authorization) {
    const courseId = input.course_id ?? input.class_id ?? input.classId;
    if (!validId(courseId)) throw new BadRequestError('course_id inválido');
    const attendanceDate = input.date ?? input.attendance_date ?? today();
    if (!validDate(attendanceDate)) throw new BadRequestError('date inválida');
    const subject = parseSubject(input.subject);
    const ttlMinutes = parseTtl(input.ttl_minutes);
    await dependencies.getCourse(courseId, authorization);

    const token = crypto.randomBytes(32).toString('base64url');
    const session = await repository.create({
        course_id: Number(courseId),
        attendance_date: attendanceDate,
        subject,
        token_hash: hashToken(token),
        created_by: validId(user?.sub) ? Number(user.sub) : null,
        ttl_minutes: ttlMinutes
    });
    return {
        id: session.id,
        course_id: session.course_id,
        attendance_date: session.attendance_date,
        subject: session.subject,
        expires_at: session.expires_at,
        token
    };
}

async function get(id) {
    if (!validId(id)) throw new BadRequestError('id de sessão inválido');
    const session = await repository.findById(id);
    if (!session) throw new NotFoundError('sessão de chamada não encontrada');
    const [checkins, enrolled] = await Promise.all([
        repository.listCheckins(session.course_id, session.attendance_date),
        repository.countActiveEnrolled(session.course_id)
    ]);
    return { ...publicSession(session), checkins, enrolled };
}

function attendanceEvent(record, session) {
    return {
        attendanceId: record.id,
        studentId: record.student_id,
        courseId: record.course_id,
        classId: record.course_id || null,
        attendanceDate: record.attendance_date,
        date: record.attendance_date,
        status: record.status,
        subject: session.subject ?? undefined,
        method: 'qr',
        sessionId: session.id
    };
}

async function close(id, input) {
    if (!validId(id)) throw new BadRequestError('id de sessão inválido');
    const markAbsent = input.mark_absent ?? false;
    if (typeof markAbsent !== 'boolean') throw new BadRequestError('mark_absent deve ser booleano');
    const marked = await withTransaction(async client => {
        const session = await repository.findById(id, client, { lock: true });
        if (!session) throw new NotFoundError('sessão de chamada não encontrada');
        await repository.close(id, client);
        if (!markAbsent) return [];
        const records = await repository.markMissingAbsent(session.course_id, session.attendance_date, client);
        for (const record of records) {
            await publishEvent('attendance.recorded', attendanceEvent(record, session), client);
        }
        return records;
    });
    return { ...(await get(id)), marked_absent: marked.length };
}

function assertOpen(session) {
    if (!session) throw new NotFoundError('QR Code inválido');
    if (session.status === 'closed') throw new ConflictError('chamada encerrada');
    if (session.status === 'expired') throw new ConflictError('QR Code expirado');
}

async function checkin(input, req) {
    const token = input.token;
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw new BadRequestError('token inválido');
    const tokenHash = hashToken(token);
    assertOpen(await repository.findByTokenHash(tokenHash));

    // Exige e-mail verificado e consulta o student-service; qualquer falha nega o check-in.
    const studentIds = (await linkedStudents(req))
        .map(student => student?.id)
        .filter(validId)
        .map(Number);
    if (!studentIds.length) throw new ForbiddenError('nenhum aluno vinculado ao seu usuário');

    return withTransaction(async client => {
        const session = await repository.findByTokenHash(tokenHash, client, { lock: true });
        assertOpen(session);
        const enrollment = await repository.findActiveEnrollment(session.course_id, studentIds);
        if (!enrollment) throw new ForbiddenError('você não está inscrito nesta turma');
        const record = await repository.upsertPresent(
            enrollment.student_id,
            session.course_id,
            session.attendance_date,
            client
        );
        await publishEvent('attendance.recorded', attendanceEvent(record, session), client);
        return {
            student_id: record.student_id,
            course_id: record.course_id,
            attendance_date: record.attendance_date,
            status: record.status
        };
    });
}

module.exports = { create, get, close, checkin, hashToken, DEFAULT_TTL_MINUTES };
