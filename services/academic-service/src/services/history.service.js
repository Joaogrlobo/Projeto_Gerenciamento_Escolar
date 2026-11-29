// Histórico escolar por ano letivo (disciplinas, médias, frequência e situação) em JSON ou PDF.
const repository = require('../repositories/history.repository');
const dependencies = require('../clients/dependencies.client');
const lookups = require('./lookups.service');
const { isLinkedRole, assertLinkedStudent } = require('./linked-students.service');
const { BadRequestError } = require('../errors/AppError');
const {
    MIN_ATTENDANCE,
    MIN_AVERAGE,
    validId,
    attendanceSummary,
    round2,
    mean,
    today
} = require('../utils/academic');
const exporter = require('../utils/export');

const STATUS_LABELS = { active: 'ativa', pending: 'pendente', cancelled: 'cancelada', completed: 'concluída' };
const SITUATION_LABELS = { aprovado: 'Aprovado', reprovado: 'Reprovado', 'em andamento': 'Em andamento' };

// student/parent só acessam o próprio vínculo; equipe consulta o aluno no student-service.
async function resolveStudent(req, studentId) {
    if (!validId(studentId)) throw new BadRequestError('student_id inválido');
    if (isLinkedRole(req.user)) return assertLinkedStudent(req, studentId);
    return dependencies.getStudent(studentId, req.headers.authorization);
}

function situationOf(year) {
    if (!year.enrollments.some(enrollment => enrollment.status === 'completed')) return 'em andamento';
    const counted = year.attendance.total - year.attendance.excused;
    const attendanceOk = counted === 0 || year.attendance.attendance_percentage >= MIN_ATTENDANCE;
    return year.overall_average !== null && year.overall_average >= MIN_AVERAGE && attendanceOk
        ? 'aprovado'
        : 'reprovado';
}

function subjectsOf(grades) {
    const subjects = new Map();
    for (const grade of grades) {
        if (!subjects.has(grade.subject)) subjects.set(grade.subject, []);
        subjects.get(grade.subject).push({
            id: grade.id,
            value: Number(grade.value),
            weight: Number(grade.weight),
            created_at: grade.created_at
        });
    }
    return [...subjects].map(([subject, items]) => {
        const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
        const weighted = items.reduce((sum, item) => sum + item.value * item.weight, 0);
        return {
            subject,
            grades: items,
            average: totalWeight ? round2(weighted / totalWeight) : null,
            grade_count: items.length
        };
    }).sort((a, b) => a.subject.localeCompare(b.subject, 'pt-BR'));
}

async function buildHistory(student, authorization) {
    const studentId = Number(student.id);
    const [enrollments, grades, attendance] = await Promise.all([
        repository.enrollmentsByStudent(studentId),
        repository.gradesByStudent(studentId),
        repository.attendanceByYear(studentId)
    ]);
    const classes = enrollments.length ? await lookups.classNames(authorization) : new Map();
    const years = new Set([
        ...enrollments.map(item => Number(item.academic_year)),
        ...grades.map(item => Number(item.academic_year)),
        ...attendance.map(item => Number(item.academic_year))
    ]);
    const result = [...years].filter(Number.isFinite).sort((a, b) => a - b).map(academicYear => {
        const year = {
            academic_year: academicYear,
            enrollments: enrollments
                .filter(item => Number(item.academic_year) === academicYear)
                .map(item => ({
                    id: item.id,
                    course_id: item.course_id,
                    class_name: classes.get(Number(item.course_id)) ?? null,
                    status: item.status,
                    enrollment_date: item.enrollment_date
                })),
            subjects: subjectsOf(grades.filter(item => Number(item.academic_year) === academicYear)),
            attendance: attendanceSummary(attendance.find(item => Number(item.academic_year) === academicYear))
        };
        year.overall_average = mean(year.subjects.map(subject => subject.average));
        year.situation = situationOf(year);
        return year;
    });
    return { student, years: result };
}

async function getHistory(req, studentId) {
    const student = await resolveStudent(req, studentId);
    return buildHistory(student, req.headers.authorization);
}

function formatDate(value) {
    const text = value instanceof Date ? value.toISOString() : String(value ?? '');
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : (text || '-');
}

function historyPdf(history) {
    const { student } = history;
    const doc = exporter.createPdf({
        title: 'Histórico escolar',
        subtitle: `SchoolFlow - emitido em ${formatDate(today())}`
    });
    exporter.heading(doc, 'Dados do aluno');
    exporter.paragraph(doc, `Nome: ${student.name ?? '-'}`);
    exporter.paragraph(doc, `Matrícula: ${student.registration ?? '-'}`);
    exporter.paragraph(doc, `Turma atual: ${student.class_name ?? '-'}`);
    if (student.birth_date) exporter.paragraph(doc, `Data de nascimento: ${formatDate(student.birth_date)}`);
    doc.moveDown();

    if (!history.years.length) exporter.paragraph(doc, 'Nenhum registro acadêmico encontrado.');
    for (const year of history.years) {
        exporter.heading(doc, `Ano letivo ${year.academic_year} - ${SITUATION_LABELS[year.situation]}`, 12);
        for (const enrollment of year.enrollments) {
            exporter.paragraph(doc, `Turma: ${enrollment.class_name ?? `#${enrollment.course_id}`}`
                + ` - inscrição ${STATUS_LABELS[enrollment.status] ?? enrollment.status}`
                + ` em ${formatDate(enrollment.enrollment_date)}`);
        }
        doc.moveDown(0.3);
        exporter.drawTable(doc, [
            { key: 'subject', label: 'Disciplina', width: 4 },
            { key: 'grade_count', label: 'Notas', width: 1 },
            { key: 'average', label: 'Média', width: 1 }
        ], year.subjects, { fontSize: 9 });
        const { attendance } = year;
        exporter.paragraph(doc, `Média geral: ${exporter.pdfText(year.overall_average)}`
            + ` | Frequência: ${exporter.pdfText(attendance.attendance_percentage)}%`
            + ` (${attendance.present} presenças, ${attendance.absent} faltas,`
            + ` ${attendance.late} atrasos, ${attendance.excused} justificadas)`);
        doc.moveDown();
    }
    exporter.paragraph(doc, `Critérios: média mínima ${String(MIN_AVERAGE).replace('.', ',')}`
        + ` e frequência mínima de ${MIN_ATTENDANCE}%.`, 8);
    return doc;
}

module.exports = { resolveStudent, buildHistory, getHistory, historyPdf };
