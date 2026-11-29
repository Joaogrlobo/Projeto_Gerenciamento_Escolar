// Permissões do frontend, espelhando a tabela de perfis de docs/api.md.
// A API continua sendo quem bloqueia; aqui só se evita mostrar o que daria 403.
export const STAFF_AREA = ['admin', 'teacher', 'staff'];
export const FAMILY_AREA = ['student', 'parent'];

// Quem pode abrir cada tela (leitura). Segmentos ":param" casam com qualquer valor.
const VIEW = {
  '/students': STAFF_AREA,
  '/students/:id': STAFF_AREA,
  '/employees': STAFF_AREA,
  '/enrollments': STAFF_AREA,
  '/grades': STAFF_AREA,
  '/attendance': STAFF_AREA,
  '/allocations': STAFF_AREA,
  '/reports': STAFF_AREA,
  '/classes': ['admin'],
  '/subjects': ['admin'],
  '/users': ['admin'],
  '/import': ['admin'],
  '/access-log': ['admin'],
  '/portal': FAMILY_AREA,
  '/checkin': ['student'],
};

// Quem pode criar ou alterar em cada tela (e áreas restritas dentro de uma tela).
const WRITE = {
  students: ['admin', 'staff'],
  studentsDelete: ['admin'],
  studentsExport: ['admin', 'staff'],
  studentsAnonymize: ['admin'],
  guardians: ['admin', 'staff'],
  studentDocuments: ['admin', 'staff'],
  employees: ['admin'],
  enrollments: ['admin', 'staff'],
  grades: ['admin', 'teacher'],
  attendance: ['admin', 'teacher'],
  attendanceSessions: ['admin', 'teacher'],
  allocations: ['admin'],
  reportsOverview: ['admin', 'staff'],
  calendar: ['admin', 'staff'],
  import: ['admin'],
};

export function roleOf(user) {
  return String(user?.role || '').toLowerCase();
}

export function isFamily(user) {
  return FAMILY_AREA.includes(roleOf(user));
}

// Tokens antigos não trazem email_verified: a equipe conta como verificada, famílias não.
export function isEmailVerified(user) {
  if (typeof user?.email_verified === 'boolean') return user.email_verified;
  return !isFamily(user);
}

function ruleFor(path) {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (VIEW[clean]) return VIEW[clean];
  const parts = clean.split('/');
  const pattern = Object.keys(VIEW).find((key) => {
    const keyParts = key.split('/');
    return keyParts.length === parts.length && keyParts.every((part, index) => part.startsWith(':') || part === parts[index]);
  });
  return pattern ? VIEW[pattern] : undefined;
}

// Telas sem regra (Visão geral, Calendário, Notificações) ficam liberadas para qualquer usuário logado.
export function canView(user, path) {
  const roles = ruleFor(path);
  return !roles || roles.includes(roleOf(user));
}

export function canWrite(user, area) {
  return (WRITE[area] || []).includes(roleOf(user));
}
