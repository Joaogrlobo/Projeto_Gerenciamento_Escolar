// Monta os arquivos CSV e PDF dos relatórios a partir do mesmo JSON devolvido pela API.
const exporter = require('../utils/export');
const { today, MIN_ATTENDANCE } = require('../utils/academic');

const brDate = value => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
};
const emitted = () => `SchoolFlow - emitido em ${brDate(today())}`;

const CLASS_COLUMNS = [
    { key: 'class_name', label: 'Turma', width: 3, value: row => row.class_name ?? `#${row.class_id}` },
    { key: 'enrolled', label: 'Inscritos', width: 1 },
    { key: 'average', label: 'Média', width: 1 },
    { key: 'attendance_percentage', label: 'Frequência (%)', width: 1.4 }
];
const SUBJECT_COLUMNS = [
    { key: 'subject', label: 'Disciplina', width: 3 },
    { key: 'average', label: 'Média', width: 1 },
    { key: 'grade_count', label: 'Notas lançadas', width: 1.4 }
];
const RISK_COLUMNS = [
    { key: 'student_name', label: 'Aluno', width: 3, value: row => row.student_name ?? `#${row.student_id}` },
    { key: 'registration', label: 'Matrícula', width: 1.5 },
    { key: 'class_name', label: 'Turma', width: 1.5 },
    { key: 'average', label: 'Média', width: 1 },
    { key: 'attendance_percentage', label: 'Frequência (%)', width: 1.3 },
    { key: 'reasons', label: 'Motivos', width: 4 }
];

function overviewSummary(report) {
    return [
        { label: 'Ano letivo', value: report.academic_year },
        { label: 'Alunos', value: report.totals.students },
        { label: 'Inscrições ativas', value: report.totals.active_enrollments },
        { label: 'Notas lançadas', value: report.totals.grades },
        { label: 'Registros de frequência', value: report.totals.attendance_records },
        { label: 'Média geral', value: report.overall_average },
        { label: 'Frequência geral (%)', value: report.attendance_percentage }
    ];
}
const SUMMARY_COLUMNS = [{ key: 'label', label: 'Indicador', width: 3 }, { key: 'value', label: 'Valor', width: 2 }];

function overviewCsv(report) {
    return exporter.csvSections([
        { title: 'Resumo', columns: SUMMARY_COLUMNS, rows: overviewSummary(report) },
        { title: 'Turmas', columns: CLASS_COLUMNS, rows: report.classes },
        { title: 'Disciplinas', columns: SUBJECT_COLUMNS, rows: report.subjects },
        { title: 'Alunos em risco', columns: RISK_COLUMNS, rows: report.at_risk }
    ]);
}

function overviewPdf(report) {
    const doc = exporter.createPdf({
        title: `Relatório geral - ano letivo ${report.academic_year}`,
        subtitle: emitted(),
        landscape: true
    });
    exporter.drawTable(doc, SUMMARY_COLUMNS, overviewSummary(report), { fontSize: 9 });
    exporter.heading(doc, 'Turmas');
    exporter.drawTable(doc, CLASS_COLUMNS, report.classes);
    exporter.heading(doc, 'Disciplinas');
    exporter.drawTable(doc, SUBJECT_COLUMNS, report.subjects);
    exporter.heading(doc, 'Alunos em risco');
    exporter.drawTable(doc, RISK_COLUMNS, report.at_risk);
    return doc;
}

const ATTENDANCE_COLUMNS = [
    { key: 'student_name', label: 'Aluno', width: 3, value: row => row.student_name ?? `#${row.student_id}` },
    { key: 'registration', label: 'Matrícula', width: 1.4 },
    { key: 'class_name', label: 'Turma', width: 1.4 },
    { key: 'total', label: 'Total', width: 0.8 },
    { key: 'present', label: 'Presenças', width: 1 },
    { key: 'absent', label: 'Faltas', width: 0.8 },
    { key: 'late', label: 'Atrasos', width: 0.8 },
    { key: 'excused', label: 'Justificadas', width: 1.2 },
    { key: 'attendance_percentage', label: 'Frequência (%)', width: 1.4 },
    { key: 'below_minimum', label: `Abaixo de ${MIN_ATTENDANCE}%`, width: 1.4 },
    { key: 'absence_dates', label: 'Datas das faltas', width: 4, value: row => row.absence_dates.map(brDate) }
];

function attendanceDescription(report) {
    const { filters } = report;
    const parts = [];
    if (filters.academic_year) parts.push(`ano letivo ${filters.academic_year}`);
    if (filters.start_date) parts.push(`de ${brDate(filters.start_date)}`);
    if (filters.end_date) parts.push(`até ${brDate(filters.end_date)}`);
    if (filters.course_id) parts.push(`turma #${filters.course_id}`);
    if (filters.only_below_minimum) parts.push(`apenas abaixo de ${MIN_ATTENDANCE}%`);
    return parts.join(', ');
}

function attendanceCsv(report) {
    return exporter.toCsv(ATTENDANCE_COLUMNS, report.rows);
}

function attendancePdf(report) {
    const doc = exporter.createPdf({
        title: 'Relatório de frequência',
        subtitle: `${attendanceDescription(report)} - ${emitted()}`,
        landscape: true
    });
    const { totals } = report;
    exporter.paragraph(doc, `${totals.students} alunos | ${totals.total} registros | ${totals.absent} faltas`
        + ` | frequência ${exporter.pdfText(totals.attendance_percentage)}%`
        + ` | ${totals.below_minimum} abaixo do mínimo de ${MIN_ATTENDANCE}%`);
    doc.moveDown(0.5);
    exporter.drawTable(doc, ATTENDANCE_COLUMNS, report.rows, { fontSize: 7.5 });
    return doc;
}

const TEACHER_COLUMNS = [
    { key: 'teacher_name', label: 'Professor', width: 3, value: row => row.teacher_name ?? `#${row.teacher_id}` },
    { key: 'email', label: 'E-mail', width: 3 },
    { key: 'classes_count', label: 'Turmas', width: 0.8 },
    { key: 'subjects', label: 'Disciplinas', width: 3 },
    { key: 'students_count', label: 'Alunos', width: 0.8 },
    { key: 'grades_posted', label: 'Notas', width: 0.8 },
    { key: 'average', label: 'Média', width: 0.8 },
    { key: 'approval_rate', label: 'Aprovação (%)', width: 1.2 },
    { key: 'attendance_percentage', label: 'Frequência (%)', width: 1.2 }
];
const ALLOCATION_COLUMNS = [
    { key: 'class_name', label: 'Turma', width: 2, value: row => row.class_name ?? `#${row.class_id}` },
    { key: 'subject', label: 'Disciplina', width: 2.5 },
    { key: 'students', label: 'Alunos', width: 1 },
    { key: 'average', label: 'Média', width: 1 },
    { key: 'grade_count', label: 'Notas', width: 1 },
    { key: 'approval_rate', label: 'Aprovação (%)', width: 1.3 },
    { key: 'attendance_percentage', label: 'Frequência (%)', width: 1.3 }
];
const flatAllocations = items => items.flatMap(teacher => teacher.allocations.map(allocation => ({
    teacher_name: teacher.teacher_name ?? `#${teacher.teacher_id}`,
    ...allocation
})));
const TEACHER_ALLOCATION_COLUMNS = [{ key: 'teacher_name', label: 'Professor', width: 2.5 }, ...ALLOCATION_COLUMNS];

function teachersCsv(items) {
    return exporter.csvSections([
        { title: 'Professores', columns: TEACHER_COLUMNS, rows: items },
        { title: 'Turmas e disciplinas', columns: TEACHER_ALLOCATION_COLUMNS, rows: flatAllocations(items) }
    ]);
}

function teachersPdf(items, year) {
    const doc = exporter.createPdf({
        title: `Relatório de professores - ano letivo ${year}`,
        subtitle: emitted(),
        landscape: true
    });
    exporter.drawTable(doc, TEACHER_COLUMNS, items);
    exporter.heading(doc, 'Turmas e disciplinas');
    exporter.drawTable(doc, TEACHER_ALLOCATION_COLUMNS, flatAllocations(items));
    return doc;
}

function teacherPdf(item, year) {
    const doc = exporter.createPdf({
        title: `Relatório do professor - ${item.teacher_name ?? `#${item.teacher_id}`}`,
        subtitle: `Ano letivo ${year} - ${emitted()}`,
        landscape: true
    });
    exporter.paragraph(doc, `E-mail: ${item.email ?? '-'}`);
    exporter.paragraph(doc, `Turmas: ${item.classes_count} | Alunos: ${item.students_count}`
        + ` | Notas: ${item.grades_posted} | Média: ${exporter.pdfText(item.average)}`
        + ` | Aprovação: ${exporter.pdfText(item.approval_rate)}%`
        + ` | Frequência: ${exporter.pdfText(item.attendance_percentage)}%`);
    exporter.paragraph(doc, `Disciplinas: ${exporter.pdfText(item.subjects)}`);
    doc.moveDown(0.5);
    exporter.drawTable(doc, ALLOCATION_COLUMNS, item.allocations, { fontSize: 9 });
    return doc;
}

module.exports = {
    overviewCsv,
    overviewPdf,
    attendanceCsv,
    attendancePdf,
    teachersCsv,
    teachersPdf,
    teacherCsv: item => teachersCsv([item]),
    teacherPdf
};
