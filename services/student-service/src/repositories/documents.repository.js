// Persistência SQL parametrizada dos documentos de alunos (conteúdo em BYTEA).
const { pool } = require('../config/db');

const METADATA = 'id, student_id, kind, original_name, mime_type, size_bytes, uploaded_by, created_at';

async function listByStudent(studentId) {
    const { rows } = await pool.query(
        `SELECT ${METADATA} FROM student_documents WHERE student_id=$1 ORDER BY created_at DESC, id DESC`,
        [studentId]
    );
    return rows;
}

async function create(document) {
    const { rows } = await pool.query(
        `INSERT INTO student_documents(student_id, kind, original_name, mime_type, size_bytes, content, uploaded_by)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${METADATA}`,
        [document.student_id, document.kind, document.original_name, document.mime_type, document.size_bytes,
            document.content, document.uploaded_by]
    );
    return rows[0];
}

async function findWithContent(studentId, documentId) {
    const { rows } = await pool.query(
        `SELECT ${METADATA}, content FROM student_documents WHERE id=$1 AND student_id=$2`,
        [documentId, studentId]
    );
    return rows[0];
}

async function remove(studentId, documentId) {
    return pool.query('DELETE FROM student_documents WHERE id=$1 AND student_id=$2', [documentId, studentId]);
}

async function removeAllByStudent(studentId, database = pool) {
    await database.query('DELETE FROM student_documents WHERE student_id=$1', [studentId]);
}

module.exports = { listByStudent, create, findWithContent, remove, removeAllByStudent };
