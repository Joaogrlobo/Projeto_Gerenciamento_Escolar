// Persistência SQL parametrizada de alunos.
const { pool } = require('../config/db');

const COLUMNS = 'id, registration, name, birth_date, address, contact, class_name, email, active, created_at, anonymized_at';

// Monta o WHERE a partir dos filtros já validados (busca, turma e lista de ids).
function buildFilters({ search, className, ids } = {}) {
    const conditions = [];
    const params = [];
    if (search) {
        params.push(`%${search.replace(/[\\%_]/g, char => `\\${char}`)}%`);
        const p = `$${params.length}`;
        conditions.push(`(name ILIKE ${p} OR registration ILIKE ${p} OR class_name ILIKE ${p} OR email ILIKE ${p})`);
    }
    if (className) {
        params.push(className);
        conditions.push(`lower(class_name) = lower($${params.length})`);
    }
    if (ids) {
        params.push(ids);
        conditions.push(`id = ANY($${params.length}::int[])`);
    }
    return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

async function list(filters, { limit, offset }) {
    const { where, params } = buildFilters(filters);
    const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM students ${where}
         ORDER BY name, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    return rows;
}

async function count(filters) {
    const { where, params } = buildFilters(filters);
    const { rows } = await pool.query(`SELECT count(*)::int AS total FROM students ${where}`, params);
    return rows[0]?.total ?? 0;
}

async function findById(id, database = pool) {
    const { rows } = await database.query(`SELECT ${COLUMNS} FROM students WHERE id=$1`, [id]);
    return rows[0];
}

async function findByEmail(email) {
    const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM students WHERE lower(email) = lower($1) ORDER BY name, id`,
        [email]
    );
    return rows;
}

async function findByGuardianEmail(email) {
    const { rows } = await pool.query(
        `SELECT ${COLUMNS} FROM students s
         WHERE EXISTS (SELECT 1 FROM student_guardians g WHERE g.student_id = s.id AND lower(g.email) = lower($1))
         ORDER BY name, id`,
        [email]
    );
    return rows;
}

async function create(student, database = pool) {
    const { rows } = await database.query(
        `INSERT INTO students(registration,name,birth_date,address,contact,class_name,email)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${COLUMNS}`,
        [student.registration, student.name, student.birth_date, student.address, student.contact,
            student.class_name, student.email ?? null]
    );
    return rows[0];
}

// email só é alterado quando enviado (null/'' limpa); os demais campos mantêm o COALESCE.
async function update(id, student, database = pool) {
    const { rows } = await database.query(
        `UPDATE students SET
         name=COALESCE($1,name), birth_date=COALESCE($2,birth_date),
         address=COALESCE($3,address), contact=COALESCE($4,contact),
         class_name=COALESCE($5,class_name), active=COALESCE($6,active),
         email=CASE WHEN $8::boolean THEN $9 ELSE email END
         WHERE id=$7 RETURNING ${COLUMNS}`,
        [student.name, student.birth_date, student.address, student.contact, student.class_name, student.active, id,
            student.email !== undefined, student.email ?? null]
    );
    return rows[0];
}

// Anonimização (LGPD): troca os dados que identificam o aluno; id e turma ficam para o histórico acadêmico.
async function anonymize(id, database = pool) {
    const { rows } = await database.query(
        `UPDATE students SET
         registration = 'ANON-' || id, name = 'Aluno anonimizado #' || id,
         birth_date = NULL, address = NULL, contact = NULL, email = NULL,
         active = false, anonymized_at = now()
         WHERE id = $1 AND anonymized_at IS NULL RETURNING ${COLUMNS}`,
        [id]
    );
    return rows[0];
}

async function remove(id, database = pool) {
    return database.query('DELETE FROM students WHERE id=$1', [id]);
}

module.exports = { list, count, findById, findByEmail, findByGuardianEmail, create, update, anonymize, remove };
