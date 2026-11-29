// Regras dos responsáveis por aluno; toda alteração publica student.contacts_updated na mesma transação.
const studentsRepository = require('../repositories/students.repository');
const guardiansRepository = require('../repositories/guardians.repository');
const { ConflictError, NotFoundError } = require('../errors/AppError');
const { withTransaction } = require('../config/db');
const { ensureId, requiredText, optionalText, email } = require('../utils/validation');
const { publishContactsUpdated, assertNotAnonymized } = require('./students.service');
const { guardiansForRole } = require('../utils/privacy');

function validateGuardian(body = {}) {
    return {
        name: requiredText(body.name, 'name', 120),
        email: email(body.email, 'email', { required: true }),
        phone: optionalText(body.phone, 'phone', 30),
        relationship: optionalText(body.relationship, 'relationship', 40)
    };
}

async function listGuardians(studentId, user) {
    ensureId(studentId);
    const student = await studentsRepository.findById(studentId);
    if (!student) throw new NotFoundError('aluno não encontrado');
    return guardiansForRole(await guardiansRepository.listByStudent(student.id), user);
}

async function addGuardian(studentId, body) {
    ensureId(studentId);
    const guardian = validateGuardian(body);
    return withTransaction(async client => {
        const student = await assertNotAnonymized(studentId, client);
        let created;
        try {
            created = await guardiansRepository.create(student.id, guardian, client);
        } catch (error) {
            if (error.code === '23505') throw new ConflictError('e-mail já cadastrado como responsável deste aluno');
            throw error;
        }
        await publishContactsUpdated(student, client);
        return created;
    });
}

async function removeGuardian(studentId, guardianId) {
    ensureId(studentId);
    ensureId(guardianId, 'id de responsável inválido');
    await withTransaction(async client => {
        const student = await studentsRepository.findById(studentId, client);
        if (!student) throw new NotFoundError('aluno não encontrado');
        const result = await guardiansRepository.remove(student.id, guardianId, client);
        if (!result.rowCount) throw new NotFoundError('responsável não encontrado');
        await publishContactsUpdated(student, client);
    });
}

module.exports = { validateGuardian, listGuardians, addGuardian, removeGuardian };
