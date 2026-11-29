// Consultas por aluno para histórico escolar e portal (inscrições, notas e frequência por ano letivo).
const { pool } = require('../config/db');
const { GRADE_YEAR_SQL } = require('./grades.repository');

// Ano letivo da inscrição (texto livre, ex. "2026"); sem ano reconhecível, usa a data da inscrição.
const enrollmentYearSql = (alias = '') => `COALESCE(substring(${alias}academic_year FROM '^[0-9]{4}')::integer,
    EXTRACT(YEAR FROM ${alias}enrollment_date)::integer)`;
const ENROLLMENT_YEAR_SQL = enrollmentYearSql();

const ATTENDANCE_COUNTS_SQL = `count(*)::integer AS total,
    count(*) FILTER (WHERE status = 'present')::integer AS present,
    count(*) FILTER (WHERE status = 'absent')::integer AS absent,
    count(*) FILTER (WHERE status = 'late')::integer AS late,
    count(*) FILTER (WHERE status = 'excused')::integer AS excused`;

async function enrollmentsByStudent(studentId) {
    const { rows } = await pool.query(
        `SELECT id, course_id, academic_year AS academic_year_label, status,
                enrollment_date::text AS enrollment_date, ${ENROLLMENT_YEAR_SQL} AS academic_year
         FROM academic_enrollments
         WHERE student_id = $1
         ORDER BY enrollment_date, id`,
        [studentId]
    );
    return rows;
}

async function gradesByStudent(studentId) {
    const { rows } = await pool.query(
        `SELECT g.id, g.subject, g.value, g.weight, g.created_at, ${GRADE_YEAR_SQL} AS academic_year
         FROM academic_grades g
         LEFT JOIN academic_enrollments e ON e.id = g.enrollment_id
         WHERE g.student_id = $1
         ORDER BY academic_year, g.subject, g.created_at, g.id`,
        [studentId]
    );
    return rows;
}

async function attendanceByYear(studentId) {
    const { rows } = await pool.query(
        `SELECT EXTRACT(YEAR FROM attendance_date)::integer AS academic_year, ${ATTENDANCE_COUNTS_SQL}
         FROM academic_attendance
         WHERE student_id = $1
         GROUP BY 1
         ORDER BY 1`,
        [studentId]
    );
    return rows;
}

// Média do ano por aluno = média simples das médias ponderadas por disciplina.
async function yearAverages(studentIds, year) {
    const { rows } = await pool.query(
        `SELECT student_id, AVG(average)::numeric(7, 2) AS average, SUM(grade_count)::integer AS grade_count
         FROM (
            SELECT g.student_id, g.subject,
                   SUM(g.value * g.weight) / NULLIF(SUM(g.weight), 0) AS average,
                   count(*) AS grade_count
            FROM academic_grades g
            LEFT JOIN academic_enrollments e ON e.id = g.enrollment_id
            WHERE g.student_id = ANY($1::int[]) AND ${GRADE_YEAR_SQL} = $2
            GROUP BY g.student_id, g.subject
         ) subjects
         GROUP BY student_id`,
        [studentIds, year]
    );
    return rows;
}

async function yearAttendance(studentIds, year) {
    const { rows } = await pool.query(
        `SELECT student_id, ${ATTENDANCE_COUNTS_SQL}
         FROM academic_attendance
         WHERE student_id = ANY($1::int[]) AND EXTRACT(YEAR FROM attendance_date) = $2
         GROUP BY student_id`,
        [studentIds, year]
    );
    return rows;
}

async function recentGrades(studentId, limit = 20) {
    const { rows } = await pool.query(
        `SELECT g.id, g.enrollment_id, g.course_id, g.subject, g.value, g.weight, g.created_at,
                ${GRADE_YEAR_SQL} AS academic_year
         FROM academic_grades g
         LEFT JOIN academic_enrollments e ON e.id = g.enrollment_id
         WHERE g.student_id = $1
         ORDER BY g.created_at DESC, g.id DESC
         LIMIT $2`,
        [studentId, limit]
    );
    return rows;
}

async function recentAttendance(studentId, limit = 30) {
    const { rows } = await pool.query(
        `SELECT id, course_id, attendance_date::text AS attendance_date, status, updated_at
         FROM academic_attendance
         WHERE student_id = $1
         ORDER BY attendance_date DESC, id DESC
         LIMIT $2`,
        [studentId, limit]
    );
    return rows;
}

module.exports = {
    enrollmentYearSql,
    ATTENDANCE_COUNTS_SQL,
    enrollmentsByStudent,
    gradesByStudent,
    attendanceByYear,
    yearAverages,
    yearAttendance,
    recentGrades,
    recentAttendance
};
