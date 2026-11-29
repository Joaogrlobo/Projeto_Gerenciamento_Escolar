// Agregações SQL dos relatórios (visão geral, frequência e professores) por ano letivo.
const { pool } = require('../config/db');
const { GRADE_YEAR_SQL } = require('./grades.repository');
const { enrollmentYearSql, ATTENDANCE_COUNTS_SQL } = require('./history.repository');

const ENROLLMENT_YEAR = enrollmentYearSql('e.');
const ATTENDANCE_YEAR = 'EXTRACT(YEAR FROM attendance_date)::integer';

// Média ponderada por aluno/turma/disciplina no ano ($1); base de todas as médias dos relatórios.
const studentSubjectSql = (subject = 'g.subject') => `
    SELECT g.student_id, COALESCE(g.course_id, e.course_id) AS course_id, ${subject} AS subject,
           SUM(g.value * g.weight) / NULLIF(SUM(g.weight), 0) AS average,
           count(*)::integer AS grade_count
    FROM academic_grades g
    LEFT JOIN academic_enrollments e ON e.id = g.enrollment_id
    WHERE ${GRADE_YEAR_SQL} = $1::integer
    GROUP BY g.student_id, COALESCE(g.course_id, e.course_id), ${subject}`;

async function overviewTotals(year) {
    const { rows } = await pool.query(
        `WITH ss AS (${studentSubjectSql()}),
              attendance AS (
                SELECT ${ATTENDANCE_COUNTS_SQL} FROM academic_attendance WHERE ${ATTENDANCE_YEAR} = $1::integer
              )
         SELECT
            (SELECT count(DISTINCT student_id) FROM academic_enrollments e
              WHERE ${ENROLLMENT_YEAR} = $1::integer AND e.status <> 'cancelled')::integer AS students,
            (SELECT count(*) FROM academic_enrollments e
              WHERE ${ENROLLMENT_YEAR} = $1::integer AND e.status = 'active')::integer AS active_enrollments,
            (SELECT COALESCE(SUM(grade_count), 0) FROM ss)::integer AS grades,
            (SELECT AVG(average) FROM ss)::numeric(7, 2) AS overall_average,
            attendance.*
         FROM attendance`,
        [year]
    );
    return rows[0];
}

async function classesSummary(year) {
    const { rows } = await pool.query(
        `WITH ss AS (${studentSubjectSql()}),
              enrolled AS (
                SELECT e.course_id, count(DISTINCT e.student_id)::integer AS enrolled
                FROM academic_enrollments e
                WHERE ${ENROLLMENT_YEAR} = $1::integer AND e.status IN ('active', 'completed')
                GROUP BY e.course_id
              ),
              grades AS (
                SELECT course_id, AVG(average)::numeric(7, 2) AS average
                FROM ss WHERE course_id IS NOT NULL AND course_id <> 0
                GROUP BY course_id
              ),
              attendance AS (
                SELECT course_id, ${ATTENDANCE_COUNTS_SQL}
                FROM academic_attendance
                WHERE ${ATTENDANCE_YEAR} = $1::integer AND course_id <> 0
                GROUP BY course_id
              ),
              keys AS (
                SELECT course_id FROM enrolled
                UNION SELECT course_id FROM grades
                UNION SELECT course_id FROM attendance
              )
         SELECT k.course_id AS class_id, COALESCE(en.enrolled, 0) AS enrolled, gr.average,
                at.total, at.present, at.absent, at.late, at.excused
         FROM keys k
         LEFT JOIN enrolled en ON en.course_id = k.course_id
         LEFT JOIN grades gr ON gr.course_id = k.course_id
         LEFT JOIN attendance at ON at.course_id = k.course_id
         ORDER BY class_id`,
        [year]
    );
    return rows;
}

async function subjectsSummary(year) {
    const { rows } = await pool.query(
        `SELECT subject, AVG(average)::numeric(7, 2) AS average, SUM(grade_count)::integer AS grade_count
         FROM (${studentSubjectSql()}) ss
         GROUP BY subject
         ORDER BY subject`,
        [year]
    );
    return rows;
}

// Média e frequência por aluno no ano, com a turma da inscrição (ativa primeiro).
async function studentsSummary(year) {
    const { rows } = await pool.query(
        `WITH ss AS (${studentSubjectSql()}),
              averages AS (
                SELECT student_id, AVG(average)::numeric(7, 2) AS average FROM ss GROUP BY student_id
              ),
              attendance AS (
                SELECT student_id, ${ATTENDANCE_COUNTS_SQL}
                FROM academic_attendance WHERE ${ATTENDANCE_YEAR} = $1::integer
                GROUP BY student_id
              ),
              enrollment AS (
                SELECT DISTINCT ON (e.student_id) e.student_id, e.course_id
                FROM academic_enrollments e
                WHERE ${ENROLLMENT_YEAR} = $1::integer AND e.status <> 'cancelled'
                ORDER BY e.student_id, (e.status = 'active') DESC, e.enrollment_date DESC, e.id DESC
              ),
              keys AS (
                SELECT student_id FROM averages UNION SELECT student_id FROM attendance
              )
         SELECT k.student_id, av.average, en.course_id,
                at.total, at.present, at.absent, at.late, at.excused
         FROM keys k
         LEFT JOIN averages av ON av.student_id = k.student_id
         LEFT JOIN attendance at ON at.student_id = k.student_id
         LEFT JOIN enrollment en ON en.student_id = k.student_id
         ORDER BY k.student_id`,
        [year]
    );
    return rows;
}

async function attendanceRows(filters) {
    const clauses = [];
    const values = [];
    for (const [field, column, operator] of [
        ['academic_year', ATTENDANCE_YEAR, '='],
        ['course_id', 'course_id', '='],
        ['start_date', 'attendance_date', '>='],
        ['end_date', 'attendance_date', '<=']
    ]) {
        if (filters[field] !== undefined) {
            values.push(filters[field]);
            const cast = field === 'academic_year' ? '::integer' : '';
            clauses.push(`${column} ${operator} $${values.length}${cast}`);
        }
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await pool.query(
        `SELECT student_id, course_id, ${ATTENDANCE_COUNTS_SQL},
                COALESCE(array_agg(attendance_date::text ORDER BY attendance_date)
                    FILTER (WHERE status = 'absent'), '{}') AS absence_dates
         FROM academic_attendance
         ${where}
         GROUP BY student_id, course_id
         ORDER BY student_id, course_id`,
        values
    );
    return rows;
}

// Estatísticas por par (turma, disciplina) das alocações; disciplina comparada sem caixa/espaços.
async function allocationStats(year, classIds, subjectKeys) {
    if (!classIds.length) return [];
    const { rows } = await pool.query(
        `WITH pairs AS (
                SELECT DISTINCT class_id, subject_key
                FROM unnest($2::integer[], $3::text[]) AS p(class_id, subject_key)
              ),
              ss AS (${studentSubjectSql('lower(trim(g.subject))')}),
              grades AS (
                SELECT course_id, subject AS subject_key,
                       AVG(average)::numeric(7, 2) AS average,
                       SUM(grade_count)::integer AS grade_count,
                       count(*)::integer AS graded_students,
                       count(*) FILTER (WHERE average >= 6)::integer AS approved
                FROM ss
                WHERE course_id = ANY($2::integer[])
                GROUP BY course_id, subject
              ),
              enrolled AS (
                SELECT e.course_id, count(DISTINCT e.student_id)::integer AS students
                FROM academic_enrollments e
                WHERE ${ENROLLMENT_YEAR} = $1::integer AND e.status IN ('active', 'completed')
                  AND e.course_id = ANY($2::integer[])
                GROUP BY e.course_id
              ),
              attendance AS (
                SELECT course_id, ${ATTENDANCE_COUNTS_SQL}
                FROM academic_attendance
                WHERE ${ATTENDANCE_YEAR} = $1::integer AND course_id = ANY($2::integer[])
                GROUP BY course_id
              )
         SELECT p.class_id, p.subject_key, gr.average,
                COALESCE(gr.grade_count, 0) AS grade_count,
                COALESCE(gr.graded_students, 0) AS graded_students,
                COALESCE(gr.approved, 0) AS approved,
                COALESCE(en.students, 0) AS students,
                at.total, at.present, at.absent, at.late, at.excused
         FROM pairs p
         LEFT JOIN grades gr ON gr.course_id = p.class_id AND gr.subject_key = p.subject_key
         LEFT JOIN enrolled en ON en.course_id = p.class_id
         LEFT JOIN attendance at ON at.course_id = p.class_id`,
        [year, classIds, subjectKeys]
    );
    return rows;
}

// Alunos distintos por professor (somando todas as turmas em que ele leciona).
async function teacherStudentCounts(year, teacherIds, classIds) {
    if (!teacherIds.length) return [];
    const { rows } = await pool.query(
        `SELECT t.teacher_id, count(DISTINCT e.student_id)::integer AS students
         FROM unnest($2::integer[], $3::integer[]) AS t(teacher_id, class_id)
         JOIN academic_enrollments e ON e.course_id = t.class_id
         WHERE ${ENROLLMENT_YEAR} = $1::integer AND e.status IN ('active', 'completed')
         GROUP BY t.teacher_id`,
        [year, teacherIds, classIds]
    );
    return rows;
}

module.exports = {
    overviewTotals,
    classesSummary,
    subjectsSummary,
    studentsSummary,
    attendanceRows,
    allocationStats,
    teacherStudentCounts
};
