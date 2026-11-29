// Persistência do registro de operações com dados pessoais de alunos (LGPD, art. 37).
const { pool } = require('../config/db');

async function insert({ studentId = null, actorId = null, actorRole, action, details = {} }, database = pool) {
    await database.query(
        `INSERT INTO personal_data_access_log(student_id, actor_id, actor_role, action, details)
         VALUES($1, $2, $3, $4, $5::jsonb)`,
        [studentId, actorId, actorRole, action, JSON.stringify(details)]
    );
}

function buildFilters({ studentId, action }) {
    const conditions = [];
    const params = [];
    if (studentId) {
        params.push(studentId);
        conditions.push(`student_id = $${params.length}`);
    }
    if (action) {
        params.push(action);
        conditions.push(`action = $${params.length}`);
    }
    return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

async function list(filters, { limit, offset }) {
    const { where, params } = buildFilters(filters);
    const { rows } = await pool.query(
        `SELECT id, student_id, actor_id, actor_role, action, details, created_at
         FROM personal_data_access_log ${where}
         ORDER BY created_at DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    return rows;
}

async function count(filters) {
    const { where, params } = buildFilters(filters);
    const { rows } = await pool.query(`SELECT count(*)::int AS total FROM personal_data_access_log ${where}`, params);
    return rows[0]?.total ?? 0;
}

module.exports = { insert, list, count };
