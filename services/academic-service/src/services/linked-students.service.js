// Vínculo aluno/responsável -> alunos, resolvido pelo student-service (/students/me) e sempre com falha fechada.
const dependencies = require('../clients/dependencies.client');
const { ForbiddenError } = require('../errors/AppError');

const LINKED_ROLES = new Set(['student', 'parent']);
const UNVERIFIED_MESSAGE = 'confirme seu e-mail para acessar os dados do aluno';

function isLinkedRole(user) {
    return LINKED_ROLES.has(user?.role);
}

async function linkedStudents(req) {
    if (!isLinkedRole(req.user)) throw new ForbiddenError('sem permissão');
    if (req.user.email_verified !== true) throw new ForbiddenError(UNVERIFIED_MESSAGE);
    return dependencies.getMyStudents(req.headers.authorization);
}

// Devolve o aluno vinculado ou 403; erros do student-service (403/503) sobem sem liberar acesso.
async function assertLinkedStudent(req, studentId) {
    const students = await linkedStudents(req);
    const student = students.find(item => String(item?.id) === String(studentId));
    if (!student) throw new ForbiddenError('sem permissão para acessar este aluno');
    return student;
}

module.exports = { isLinkedRole, linkedStudents, assertLinkedStudent, UNVERIFIED_MESSAGE };
