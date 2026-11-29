// Regras e textos (pt-BR) das notificações pessoais enviadas a alunos e responsáveis.
const MAX_ID = 2147483647;
const MAX_EMAIL_LENGTH = 160;
const MIN_AVERAGE = 6;
const ENROLLMENT_STATUS = {
    pending: 'pendente',
    active: 'ativa',
    cancelled: 'cancelada',
    canceled: 'cancelada',
    completed: 'concluída'
};

function toId(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const id = Number(value);
    return Number.isInteger(id) && id > 0 && id <= MAX_ID ? id : null;
}

function normalizeEmail(value) {
    if (typeof value !== 'string') return null;
    const email = value.trim().toLowerCase();
    return email.length <= MAX_EMAIL_LENGTH && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null;
}

function uniqueEmails(values) {
    return [...new Set((values || []).map(normalizeEmail).filter(Boolean))];
}

// Destinatários: responsáveis do aluno e o próprio aluno, sem repetição.
function recipientsOf(contact) {
    if (!contact) return [];
    return uniqueEmails([...(contact.guardian_emails || []), contact.email]);
}

function text(value) {
    if (value === null || value === undefined) return null;
    const result = String(value).trim();
    return result || null;
}

// AAAA-MM-DD (ou timestamp ISO) -> DD/MM/AAAA, sem conversão de fuso.
function formatDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value) || '');
    return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

// 7.5 -> "7,5"; 8 -> "8"; até duas casas decimais.
function formatNumber(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    return String(Math.round(number * 100) / 100).replace('.', ',');
}

function studentName(contact, studentId) {
    return text(contact?.name) || `aluno #${studentId}`;
}

function attendance(data) {
    const status = text(data.status)?.toLowerCase();
    const title = { absent: 'Falta registrada', late: 'Atraso registrado' }[status];
    if (!title) return null;
    const date = formatDate(data.attendanceDate ?? data.attendance_date ?? data.date);
    const subject = text(data.subject);
    return {
        title,
        compose: name => `${title} para ${name}${date ? ` em ${date}` : ''}${subject ? ` (${subject})` : ''}.`
    };
}

function gradePosted(data) {
    const value = formatNumber(data.value ?? data.score ?? data.grade);
    const subject = text(data.subject);
    return {
        title: 'Nova nota lançada',
        compose: name => `Nova nota lançada para ${name}${subject ? ` em ${subject}` : ''}${value ? `: ${value}` : ''}.`
    };
}

function averageCalculated(data) {
    if (data.average === null || data.average === undefined || data.average === '') return null;
    const average = Number(data.average);
    if (!Number.isFinite(average) || average >= MIN_AVERAGE) return null;
    const subject = text(data.subject);
    return {
        title: 'Alerta de desempenho',
        compose: name => `A média de ${name}${subject ? ` em ${subject}` : ''} está em ${formatNumber(average)}, abaixo do mínimo de 6,0.`
    };
}

function enrollmentChanged(data) {
    const status = text(data.status);
    const label = status ? ENROLLMENT_STATUS[status.toLowerCase()] || status : null;
    return {
        title: 'Matrícula atualizada',
        compose: name => `A matrícula de ${name} foi atualizada${label ? ` para: ${label}` : ''}.`
    };
}

const RULES = {
    'attendance.recorded': attendance,
    'grade.posted': gradePosted,
    'average.calculated': averageCalculated,
    'enrollment.status_changed': enrollmentChanged
};

// Retorna null quando o evento não gera notificação pessoal.
function buildPersonal(type, data) {
    const rule = RULES[type];
    if (!rule) return null;
    const studentId = toId(data?.studentId ?? data?.student_id);
    if (!studentId) return null;
    const draft = rule(data);
    return draft ? { studentId, ...draft } : null;
}

// Extrai a projeção de contatos de um student.contacts_updated (null se inválido).
function contactFromEvent(data) {
    const studentId = toId(data?.studentId ?? data?.student_id);
    if (!studentId) return null;
    const guardians = Array.isArray(data.guardians) ? data.guardians : [];
    return {
        studentId,
        name: text(data.name),
        registration: text(data.registration),
        className: text(data.className ?? data.class_name),
        email: normalizeEmail(data.email),
        guardianEmails: uniqueEmails(guardians.map(guardian => guardian?.email))
    };
}

module.exports = {
    toId,
    normalizeEmail,
    recipientsOf,
    formatDate,
    formatNumber,
    studentName,
    buildPersonal,
    contactFromEvent
};
