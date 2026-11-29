// Autentica JWT e autoriza operações por perfil.
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { UnauthorizedError, ForbiddenError } = require('../errors/AppError');

function authenticate(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(new UnauthorizedError('token ausente'));
    try {
        req.user = jwt.verify(token, config.jwtSecret);
        next();
    } catch {
        next(new UnauthorizedError('token inválido ou expirado'));
    }
}

const requireRole = (...roles) => (req, res, next) =>
    roles.includes(req.user?.role) ? next() : next(new ForbiddenError('sem permissão'));

// Notificações pessoais são ligadas ao e-mail do token, que precisa estar confirmado.
function requireVerifiedEmail(req, res, next) {
    const email = req.user?.email;
    return req.user?.email_verified === true && typeof email === 'string' && email.trim()
        ? next()
        : next(new ForbiddenError('confirme seu e-mail para acessar os dados do aluno'));
}

module.exports = { authenticate, requireRole, requireVerifiedEmail };
