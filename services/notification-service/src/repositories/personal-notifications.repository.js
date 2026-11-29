// Consultas SQL das notificações pessoais de alunos e responsáveis.
const { pool } = require('../config/db');

const PUBLIC_COLUMNS = 'id, type, title, message, student_id, created_at, read_at';

// BIGSERIAL chega como texto do driver; ids cabem com folga em Number.
const withNumericId = row => ({ ...row, id: Number(row.id) });

// Uma linha por destinatário; a chave (event_id, recipient_email) torna a reentrega inofensiva.
async function insertMany(notification, db = pool) {
    const { rows } = await db.query(
        `INSERT INTO personal_notifications(event_id, recipient_email, student_id, type, title, message)
         SELECT $1::text, recipient, $3::integer, $4::text, $5::text, $6::text FROM unnest($2::text[]) AS recipient
         ON CONFLICT(event_id, recipient_email) DO NOTHING
         RETURNING id, recipient_email, student_id, type, title, message, created_at`,
        [
            notification.eventId,
            notification.recipients,
            notification.studentId,
            notification.type,
            notification.title,
            notification.message
        ]
    );
    return rows.map(withNumericId);
}

async function markEmailed(id, db = pool) {
    await db.query('UPDATE personal_notifications SET emailed_at = now() WHERE id = $1', [id]);
}

async function listByRecipient(email, limit) {
    const { rows } = await pool.query(
        `SELECT ${PUBLIC_COLUMNS} FROM personal_notifications
         WHERE recipient_email = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [email, limit]
    );
    return rows.map(withNumericId);
}

async function countUnread(email) {
    const { rows } = await pool.query(
        `SELECT count(*)::integer AS count FROM personal_notifications
         WHERE recipient_email = $1 AND read_at IS NULL`,
        [email]
    );
    return rows[0].count;
}

// Sem ids marca todas as não lidas do destinatário.
async function markRead(email, ids = null) {
    const params = [email];
    let sql = `UPDATE personal_notifications SET read_at = now()
               WHERE recipient_email = $1 AND read_at IS NULL`;
    if (ids) {
        params.push(ids);
        sql += ' AND id = ANY($2::bigint[])';
    }
    await pool.query(sql, params);
}

async function removeByStudent(studentId, db = pool) {
    await db.query('DELETE FROM personal_notifications WHERE student_id = $1', [studentId]);
}

module.exports = { insertMany, markEmailed, listByRecipient, countUnread, markRead, removeByStudent };
