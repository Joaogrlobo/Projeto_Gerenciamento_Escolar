// Minimização de dados (LGPD, art. 6º, III): cada perfil recebe só os dados pessoais de que precisa.
// Secretaria e administração mantêm o cadastro completo; o professor vê nome, matrícula e turma,
// com contatos mascarados e sem endereço nem data de nascimento.

const FULL_ACCESS_ROLES = ['admin', 'staff'];

// "ana.souza@escola.com" -> "a***@escola.com"
function maskEmail(email) {
    if (typeof email !== 'string' || !email.includes('@')) return email ? '***' : email ?? null;
    const [local, domain] = email.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
}

// Mantém só os quatro últimos dígitos: "(11) 98765-4321" -> "***4321"
function maskPhone(value) {
    if (typeof value !== 'string' || !value.trim()) return value ?? null;
    const digits = value.replace(/\D/g, '');
    return digits.length >= 4 ? `***${digits.slice(-4)}` : '***';
}

function minimizeGuardian(guardian) {
    return { ...guardian, email: maskEmail(guardian.email), phone: maskPhone(guardian.phone) };
}

function minimizeStudent(student) {
    const minimized = {
        ...student,
        birth_date: null,
        address: null,
        contact: maskPhone(student.contact),
        email: maskEmail(student.email),
        data_minimized: true
    };
    if (Array.isArray(student.guardians)) minimized.guardians = student.guardians.map(minimizeGuardian);
    return minimized;
}

function hasFullAccess(user) {
    return FULL_ACCESS_ROLES.includes(user?.role);
}

function forRole(student, user) {
    return hasFullAccess(user) ? student : minimizeStudent(student);
}

function guardiansForRole(guardians, user) {
    return hasFullAccess(user) ? guardians : guardians.map(minimizeGuardian);
}

module.exports = { maskEmail, maskPhone, minimizeStudent, hasFullAccess, forRole, guardiansForRole };
