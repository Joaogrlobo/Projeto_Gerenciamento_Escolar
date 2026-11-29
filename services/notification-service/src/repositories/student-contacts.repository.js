// Consultas SQL da projeção local de contatos dos alunos (e-mails do aluno e dos responsáveis).
const { pool } = require('../config/db');

// Só sobrescreve dados mais antigos: a fila de retry pode entregar eventos fora de ordem.
async function upsert(contact, db = pool) {
    await db.query(
        `INSERT INTO student_contacts(student_id, name, registration, class_name, email, guardian_emails, updated_at)
         VALUES($1, $2, $3, $4, $5, $6::text[], COALESCE($7::timestamptz, now()))
         ON CONFLICT(student_id) DO UPDATE SET
             name = EXCLUDED.name,
             registration = EXCLUDED.registration,
             class_name = EXCLUDED.class_name,
             email = EXCLUDED.email,
             guardian_emails = EXCLUDED.guardian_emails,
             updated_at = EXCLUDED.updated_at
         WHERE student_contacts.updated_at <= EXCLUDED.updated_at`,
        [
            contact.studentId,
            contact.name,
            contact.registration,
            contact.className,
            contact.email,
            contact.guardianEmails,
            contact.updatedAt
        ]
    );
}

async function remove(studentId, db = pool) {
    await db.query('DELETE FROM student_contacts WHERE student_id = $1', [studentId]);
}

async function findById(studentId, db = pool) {
    const { rows } = await db.query(
        `SELECT student_id, name, registration, class_name, email, guardian_emails
         FROM student_contacts WHERE student_id = $1`,
        [studentId]
    );
    return rows[0] || null;
}

module.exports = { upsert, remove, findById };
