// Adaptadores HTTP do portal do aluno e do responsável.
const service = require('../services/portal.service');

async function listStudents(req, res) {
    res.json(await service.listStudents(req));
}

async function getStudent(req, res) {
    res.json(await service.getStudent(req, req.params.id));
}

module.exports = { listStudents, getStudent };
