// Persistência SQL parametrizada dos responsáveis de alunos.
const { pool } = require('../config/db');

const COLUMNS = 'id, student_id, name, email, phone, relationship, created_at';

async function listByStudent(studentId, database = pool) {
    const { rows } = await database.query(
        `SELECT ${COLUMNS} FROM student_guardians WHERE student_id=$1 ORDER BY name, id`,
        [studentId]
    );
    return rows;
}

async function listByStudents(studentIds, database = pool) {
    if (!studentIds.length) return [];
    const { rows } = await database.query(
        `SELECT ${COLUMNS} FROM student_guardians WHERE student_id = ANY($1::int[]) ORDER BY name, id`,
        [studentIds]
    );
    return rows;
}

async function create(studentId, guardian, database = pool) {
    const { rows } = await database.query(
        `INSERT INTO student_guardians(student_id, name, email, phone, relationship)
         VALUES($1,$2,$3,$4,$5) RETURNING ${COLUMNS}`,
        [studentId, guardian.name, guardian.email, guardian.phone, guardian.relationship]
    );
    return rows[0];
}

async function remove(studentId, guardianId, database = pool) {
    return database.query('DELETE FROM student_guardians WHERE id=$1 AND student_id=$2', [guardianId, studentId]);
}

async function removeAllByStudent(studentId, database = pool) {
    await database.query('DELETE FROM student_guardians WHERE student_id=$1', [studentId]);
}

module.exports = { listByStudent, listByStudents, create, remove, removeAllByStudent };
