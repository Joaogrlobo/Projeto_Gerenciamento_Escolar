// Consultas das sessões de chamada por QR Code (o token nunca é lido de volta, só o hash).
const { pool } = require('../config/db');

const SESSION_COLUMNS = `id, course_id, attendance_date::text AS attendance_date, subject, created_by,
    expires_at, closed_at, created_at,
    CASE WHEN closed_at IS NOT NULL THEN 'closed'
         WHEN expires_at <= now() THEN 'expired'
         ELSE 'open' END AS status`;

async function create(session, client = pool) {
    const { rows } = await client.query(
        `INSERT INTO academic_attendance_sessions
            (course_id, attendance_date, subject, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6::integer))
         RETURNING ${SESSION_COLUMNS}`,
        [
            session.course_id,
            session.attendance_date,
            session.subject,
            session.token_hash,
            session.created_by,
            session.ttl_minutes
        ]
    );
    return rows[0];
}

async function findById(id, client = pool, { lock = false } = {}) {
    const { rows } = await client.query(
        `SELECT ${SESSION_COLUMNS} FROM academic_attendance_sessions WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
        [id]
    );
    return rows[0] || null;
}

async function findByTokenHash(tokenHash, client = pool, { lock = false } = {}) {
    const { rows } = await client.query(
        `SELECT ${SESSION_COLUMNS} FROM academic_attendance_sessions
         WHERE token_hash = $1${lock ? ' FOR SHARE' : ''}`,
        [tokenHash]
    );
    return rows[0] || null;
}

async function listCheckins(courseId, attendanceDate) {
    const { rows } = await pool.query(
        `SELECT student_id, status, updated_at
         FROM academic_attendance
         WHERE course_id = $1 AND attendance_date = $2
         ORDER BY updated_at, student_id`,
        [courseId, attendanceDate]
    );
    return rows;
}

async function countActiveEnrolled(courseId) {
    const { rows } = await pool.query(
        `SELECT count(DISTINCT student_id)::integer AS count
         FROM academic_enrollments WHERE course_id = $1 AND status = 'active'`,
        [courseId]
    );
    return rows[0].count;
}

async function findActiveEnrollment(courseId, studentIds) {
    const { rows } = await pool.query(
        `SELECT id, student_id FROM academic_enrollments
         WHERE course_id = $1 AND status = 'active' AND student_id = ANY($2::integer[])
         ORDER BY enrollment_date DESC, id DESC
         LIMIT 1`,
        [courseId, studentIds]
    );
    return rows[0] || null;
}

async function close(id, client) {
    const { rows } = await client.query(
        `UPDATE academic_attendance_sessions SET closed_at = COALESCE(closed_at, now())
         WHERE id = $1
         RETURNING ${SESSION_COLUMNS}`,
        [id]
    );
    return rows[0] || null;
}

async function upsertPresent(studentId, courseId, attendanceDate, client) {
    const { rows } = await client.query(
        `INSERT INTO academic_attendance (student_id, course_id, attendance_date, status)
         VALUES ($1, $2, $3, 'present')
         ON CONFLICT (student_id, course_id, attendance_date)
         DO UPDATE SET status = EXCLUDED.status, updated_at = now()
         RETURNING id, student_id, course_id, attendance_date::text AS attendance_date, status`,
        [studentId, courseId, attendanceDate]
    );
    return rows[0];
}

// Inscritos ativos sem nenhum registro na data recebem falta; registros existentes não mudam.
async function markMissingAbsent(courseId, attendanceDate, client) {
    const { rows } = await client.query(
        `INSERT INTO academic_attendance (student_id, course_id, attendance_date, status)
         SELECT DISTINCT e.student_id, e.course_id, $2::date, 'absent'
         FROM academic_enrollments e
         WHERE e.course_id = $1 AND e.status = 'active'
         ON CONFLICT (student_id, course_id, attendance_date) DO NOTHING
         RETURNING id, student_id, course_id, attendance_date::text AS attendance_date, status`,
        [courseId, attendanceDate]
    );
    return rows;
}

module.exports = {
    create,
    findById,
    findByTokenHash,
    listCheckins,
    countActiveEnrolled,
    findActiveEnrollment,
    close,
    upsertPresent,
    markMissingAbsent
};
