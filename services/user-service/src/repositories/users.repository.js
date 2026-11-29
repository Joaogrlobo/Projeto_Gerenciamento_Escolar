// Persistência SQL parametrizada de usuários.
const { pool } = require('../config/db');

const PUBLIC_COLUMNS = 'id,name,email,role,email_verified';

// privacyPolicyVersion registra o consentimento (versão aceita e momento) no próprio INSERT.
async function create({
    name, email, passwordHash, role, emailVerified = false, oauthProvider = null, oauthSubject = null, privacyPolicyVersion = null
}, database = pool) {
    const { rows } = await database.query(
        `INSERT INTO users(name,email,password_hash,role,email_verified,oauth_provider,oauth_subject,
                           privacy_policy_version,privacy_accepted_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::varchar,CASE WHEN $8::varchar IS NULL THEN NULL ELSE now() END)
         RETURNING ${PUBLIC_COLUMNS}`,
        [name, email, passwordHash, role, emailVerified, oauthProvider, oauthSubject, privacyPolicyVersion]
    );
    return rows[0];
}

async function findByEmail(email, database = pool) {
    const { rows } = await database.query('SELECT * FROM users WHERE email=$1', [email]);
    return rows[0];
}

async function findById(id, database = pool) {
    const { rows } = await database.query('SELECT * FROM users WHERE id=$1', [id]);
    return rows[0];
}

async function findByOAuth(provider, subject, database = pool) {
    const { rows } = await database.query(
        'SELECT * FROM users WHERE oauth_provider=$1 AND oauth_subject=$2',
        [provider, subject]
    );
    return rows[0];
}

// Liga a conta ao provedor externo; o provedor já confirmou o e-mail.
async function linkOAuth(id, provider, subject, database = pool) {
    const { rows } = await database.query(
        `UPDATE users SET oauth_provider=$2, oauth_subject=$3, email_verified=true
         WHERE id=$1 RETURNING *`,
        [id, provider, subject]
    );
    return rows[0];
}

// Trocar a senha por link enviado ao e-mail também comprova o e-mail.
async function updatePassword(id, passwordHash, database = pool) {
    const { rowCount } = await database.query(
        'UPDATE users SET password_hash=$2, email_verified=true WHERE id=$1',
        [id, passwordHash]
    );
    return rowCount > 0;
}

async function markEmailVerified(id, database = pool) {
    const { rows } = await database.query(
        `UPDATE users SET email_verified=true WHERE id=$1 RETURNING ${PUBLIC_COLUMNS}`,
        [id]
    );
    return rows[0];
}

// Troca os dados pessoais por valores sem relação com o titular; a linha fica para preservar ids e o histórico.
async function anonymize(id, { email, passwordHash }, database = pool) {
    const { rows } = await database.query(
        `UPDATE users SET name='Conta excluída', email=$2, password_hash=$3, email_verified=false,
                oauth_provider=NULL, oauth_subject=NULL, anonymized_at=now()
         WHERE id=$1 AND anonymized_at IS NULL
         RETURNING id, role, anonymized_at`,
        [id, email, passwordHash]
    );
    return rows[0];
}

async function list() {
    const { rows } = await pool.query(`SELECT ${PUBLIC_COLUMNS},created_at FROM users ORDER BY id`);
    return rows;
}

async function createAdminSeed(email, passwordHash) {
    return pool.query(
        `INSERT INTO users(name,email,password_hash,role,email_verified)
         VALUES($1,$2,$3,$4,true) ON CONFLICT (email) DO NOTHING`,
        ['Administrador', email, passwordHash, 'admin']
    );
}

module.exports = {
    create,
    findByEmail,
    findById,
    findByOAuth,
    linkOAuth,
    updatePassword,
    markEmailVerified,
    anonymize,
    list,
    createAdminSeed
};
