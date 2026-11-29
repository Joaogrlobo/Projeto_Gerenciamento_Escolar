// Acesso à tabela calendar_events; datas sempre devolvidas como texto AAAA-MM-DD.
const { pool } = require('../config/db');

const columns = `id, title, description, type,
                 to_char(start_date, 'YYYY-MM-DD') AS start_date,
                 to_char(end_date, 'YYYY-MM-DD') AS end_date,
                 school_year, class_id, source, created_at`;

async function list(filters = {}, database = pool) {
    const clauses = [];
    const params = [];
    const add = (sql, value) => {
        params.push(value);
        clauses.push(sql.replace('?', `$${params.length}`));
    };
    if (filters.school_year !== undefined) add('school_year=?', filters.school_year);
    if (filters.type !== undefined) add('type=?', filters.type);
    if (filters.from !== undefined) add('end_date >= ?::date', filters.from);
    if (filters.to !== undefined) add('start_date <= ?::date', filters.to);
    if (filters.class_id !== undefined) add('(class_id=? OR class_id IS NULL)', filters.class_id);
    if (filters.general_only) clauses.push('class_id IS NULL');
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await database.query(
        `SELECT ${columns} FROM calendar_events${where} ORDER BY start_date, end_date, id`,
        params
    );
    return rows;
}

async function findById(id, database = pool) {
    const { rows } = await database.query(`SELECT ${columns} FROM calendar_events WHERE id=$1`, [id]);
    return rows[0];
}

async function findByTitleAndDate(title, startDate, database = pool) {
    const { rows } = await database.query(
        `SELECT ${columns} FROM calendar_events
         WHERE lower(title)=lower($1) AND start_date=$2::date
         ORDER BY id LIMIT 1`,
        [title, startDate]
    );
    return rows[0];
}

async function create(item, database = pool) {
    const { rows } = await database.query(
        `INSERT INTO calendar_events(title, description, type, start_date, end_date, school_year, class_id, source)
         VALUES($1,$2,$3,$4,$5,$6,$7,COALESCE($8,'manual')) RETURNING ${columns}`,
        [item.title, item.description, item.type, item.start_date, item.end_date,
            item.school_year, item.class_id, item.source]
    );
    return rows[0];
}

// Insere um feriado nacional; devolve undefined quando ele já existia.
async function createNational(item, database = pool) {
    const { rows } = await database.query(
        `INSERT INTO calendar_events(title, description, type, start_date, end_date, school_year, class_id, source)
         VALUES($1,$2,$3,$4,$5,$6,NULL,'national')
         ON CONFLICT (source, start_date, title) WHERE source = 'national' DO NOTHING
         RETURNING ${columns}`,
        [item.title, item.description, item.type, item.start_date, item.end_date, item.school_year]
    );
    return rows[0];
}

async function listNational(year, database = pool) {
    const { rows } = await database.query(
        `SELECT ${columns} FROM calendar_events
         WHERE source='national' AND school_year=$1
         ORDER BY start_date, id`,
        [year]
    );
    return rows;
}

async function update(id, item, database = pool) {
    const { rows } = await database.query(
        `UPDATE calendar_events SET
         title=$1, description=$2, type=$3, start_date=$4, end_date=$5, school_year=$6, class_id=$7
         WHERE id=$8 RETURNING ${columns}`,
        [item.title, item.description, item.type, item.start_date, item.end_date,
            item.school_year, item.class_id, id]
    );
    return rows[0];
}

async function remove(id, database = pool) {
    const { rows } = await database.query(
        `DELETE FROM calendar_events WHERE id=$1 RETURNING ${columns}`,
        [id]
    );
    return rows[0];
}

module.exports = {
    list,
    findById,
    findByTitleAndDate,
    create,
    createNational,
    listNational,
    update,
    remove
};
