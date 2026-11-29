// Adaptador HTTP dos endpoints de autenticação e de recuperação/verificação de conta.
const usersService = require('../services/users.service');
const accountService = require('../services/account.service');
const privacyService = require('../services/privacy.service');

async function register(req, res) {
    const user = await usersService.registerUser(req.body ?? {});
    res.status(201).json(user);
}

async function login(req, res) {
    res.json(await usersService.login(req.body ?? {}));
}

function me(req, res) {
    res.json(req.user);
}

async function forgotPassword(req, res) {
    await accountService.forgotPassword(req.body ?? {});
    res.status(202).json({ message: 'se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha' });
}

async function resetPassword(req, res) {
    await accountService.resetPassword(req.body ?? {});
    res.status(204).end();
}

async function verifyEmail(req, res) {
    res.json(await accountService.verifyEmail(req.body ?? {}));
}

async function resendVerification(req, res) {
    await accountService.resendVerification(req.user);
    res.status(202).json({ message: 'enviamos um novo link de confirmação para o seu e-mail' });
}

async function refresh(req, res) {
    res.json(await accountService.refresh(req.user));
}

async function myData(req, res) {
    res.set('Cache-Control', 'no-store');
    res.json(await privacyService.exportMyData(req.user));
}

async function deleteMe(req, res) {
    await privacyService.deleteMyAccount(req.user, req.body ?? {});
    res.status(204).end();
}

module.exports = { register, login, me, myData, deleteMe, forgotPassword, resetPassword, verifyEmail, resendVerification, refresh };
