// Persistência dos tokens de uso único (redefinição de senha e verificação de e-mail).
const { pool } = require('../config/db');

async function create({ userId, purpose, tokenHash, expiresAt }, database = pool) {
    await database.query(
        'INSERT INTO user_tokens(user_id,purpose,token_hash,expires_at) VALUES($1,$2,$3,$4)',
        [userId, purpose, tokenHash, expiresAt]
    );
}

// Invalida os tokens ainda não usados do usuário para a finalidade informada.
async function invalidateUnused(userId, purpose, database = pool) {
    await database.query(
        'UPDATE user_tokens SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',
        [userId, purpose]
    );
}

// Marca o token como usado de forma atômica; devolve o user_id só se ele era válido.
async function consume(tokenHash, purpose, database = pool) {
    const { rows } = await database.query(
        `UPDATE user_tokens SET used_at=now()
         WHERE token_hash=$1 AND purpose=$2 AND used_at IS NULL AND expires_at > now()
         RETURNING user_id`,
        [tokenHash, purpose]
    );
    return rows[0]?.user_id ?? null;
}

async function removeAllForUser(userId, database = pool) {
    await database.query('DELETE FROM user_tokens WHERE user_id=$1', [userId]);
}

module.exports = { create, invalidateUnused, consume, removeAllForUser };
