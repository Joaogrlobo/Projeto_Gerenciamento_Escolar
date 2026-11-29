// Adaptador HTTP dos endpoints de alunos.
const studentsService = require('../services/students.service');
const { contentDisposition } = require('../utils/format');

async function list(req, res) {
    res.json(await studentsService.listStudents(req.query, req.user));
}

async function exportFile(req, res) {
    const { filename, contentType, body } = await studentsService.exportStudents(req.query, req.user);
    res.set({
        'Content-Type': contentType,
        'Content-Disposition': contentDisposition(filename),
        'Cache-Control': 'no-store'
    });
    res.send(body);
}

async function mine(req, res) {
    res.json(await studentsService.listMyStudents(req.user));
}

async function get(req, res) {
    res.json(await studentsService.getStudent(req.params.id, req.user));
}

async function create(req, res) {
    res.status(201).json(await studentsService.createStudent(req.body ?? {}));
}

async function update(req, res) {
    res.json(await studentsService.updateStudent(req.params.id, req.body ?? {}, req.user));
}

async function remove(req, res) {
    await studentsService.deleteStudent(req.params.id, req.user);
    res.status(204).end();
}

module.exports = { list, exportFile, mine, get, create, update, remove };
