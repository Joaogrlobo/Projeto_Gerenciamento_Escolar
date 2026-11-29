// Adaptador HTTP dos responsáveis de alunos.
const guardiansService = require('../services/guardians.service');

async function list(req, res) {
    res.json(await guardiansService.listGuardians(req.params.id, req.user));
}

async function create(req, res) {
    res.status(201).json(await guardiansService.addGuardian(req.params.id, req.body ?? {}));
}

async function remove(req, res) {
    await guardiansService.removeGuardian(req.params.id, req.params.guardianId);
    res.status(204).end();
}

module.exports = { list, create, remove };
