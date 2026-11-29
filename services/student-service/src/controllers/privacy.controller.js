// Adaptador HTTP da LGPD no cadastro de alunos: registro de acessos e anonimização.
const privacyService = require('../services/privacy.service');

async function accessLog(req, res) {
    res.set('Cache-Control', 'no-store');
    res.json(await privacyService.listAccessLog(req.query));
}

async function anonymize(req, res) {
    res.json(await privacyService.anonymizeStudent(req.params.id, req.user));
}

module.exports = { accessLog, anonymize };
