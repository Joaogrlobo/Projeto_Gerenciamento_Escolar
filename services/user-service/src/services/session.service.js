// Emissão do JWT de sessão: único ponto que define o payload do token.
const jwt = require('jsonwebtoken');
const config = require('../config/env');

function issueSession(user) {
    const emailVerified = user.email_verified === true;
    const token = jwt.sign(
        { sub: user.id, name: user.name, role: user.role, email: user.email, email_verified: emailVerified },
        config.jwtSecret,
        { expiresIn: '2h' }
    );
    return {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role, email_verified: emailVerified }
    };
}

module.exports = { issueSession };
