// Relatórios gerenciais: visão geral, frequência detalhada e desempenho por professor.
const repository = require('../repositories/reports.repository');
const dependencies = require('../clients/dependencies.client');
const lookups = require('./lookups.service');
const { BadRequestError, ForbiddenError, NotFoundError } = require('../errors/AppError');
const {
    MIN_ATTENDANCE,
    MIN_AVERAGE,
    validId,
    validDate,
    parseAcademicYear,
    currentYear,
    attendanceSummary,
    round2,
    mean
} = require('../utils/academic');

const COUNT_FIELDS = ['total', 'present', 'absent', 'late', 'excused'];

function byText(field) {
    return (a, b) => String(a[field] ?? '￿').localeCompare(String(b[field] ?? '￿'), 'pt-BR');
}

function sumCounts(rows) {
    const totals = Object.fromEntries(COUNT_FIELDS.map(field => [field, 0]));
    for (const row of rows) for (const field of COUNT_FIELDS) totals[field] += Number(row[field] || 0);
    return totals;
}

function studentName(students, id) {
    const student = students.get(Number(id));
    return {
        student_name: student?.name ?? null,
        registration: student?.registration ?? null,
        student_class_name: student?.class_name ?? null
    };
}

async function overview(query, authorization) {
    const year = parseAcademicYear(query.academic_year, currentYear());
    const [totals, classRows, subjectRows, studentRows] = await Promise.all([
        repository.overviewTotals(year),
        repository.classesSummary(year),
        repository.subjectsSummary(year),
        repository.studentsSummary(year)
    ]);
    const risky = studentRows.map(row => {
        const average = round2(row.average);
        const attendance = attendanceSummary(row);
        const reasons = [];
        if (average !== null && average < MIN_AVERAGE) reasons.push('média abaixo de 6,0');
        if (attendance.below_minimum) reasons.push(`frequência abaixo de ${MIN_ATTENDANCE}%`);
        return { row, average, attendance, reasons };
    }).filter(item => item.reasons.length);

    const [classes, students] = await Promise.all([
        lookups.classNames(authorization),
        lookups.studentsByIds(risky.map(item => Number(item.row.student_id)), authorization)
    ]);
    const attendanceTotals = attendanceSummary(totals);
    return {
        academic_year: year,
        totals: {
            students: Number(totals.students || 0),
            active_enrollments: Number(totals.active_enrollments || 0),
            grades: Number(totals.grades || 0),
            attendance_records: attendanceTotals.total
        },
        overall_average: round2(totals.overall_average),
        attendance_percentage: attendanceTotals.attendance_percentage,
        classes: classRows.map(row => ({
            class_id: Number(row.class_id),
            class_name: classes.get(Number(row.class_id)) ?? null,
            enrolled: Number(row.enrolled || 0),
            average: round2(row.average),
            attendance_percentage: Number(row.total || 0) ? attendanceSummary(row).attendance_percentage : null
        })).sort(byText('class_name')),
        subjects: subjectRows.map(row => ({
            subject: row.subject,
            average: round2(row.average),
            grade_count: Number(row.grade_count || 0)
        })),
        at_risk: risky.map(({ row, average, attendance, reasons }) => {
            const names = studentName(students, row.student_id);
            return {
                student_id: Number(row.student_id),
                student_name: names.student_name,
                registration: names.registration,
                class_name: classes.get(Number(row.course_id)) ?? names.student_class_name,
                average,
                attendance_percentage: attendance.total ? attendance.attendance_percentage : null,
                reasons
            };
        }).sort((a, b) => b.reasons.length - a.reasons.length
            || (a.average ?? 11) - (b.average ?? 11)
            || String(a.student_name ?? '').localeCompare(String(b.student_name ?? ''), 'pt-BR'))
    };
}

function parseBoolean(value, field) {
    if (value === undefined || value === '') return false;
    if (['true', '1'].includes(String(value))) return true;
    if (['false', '0'].includes(String(value))) return false;
    throw new BadRequestError(`${field} inválido`);
}

function attendanceFilters(query) {
    const courseId = query.course_id ?? query.class_id;
    if (courseId !== undefined && !validId(courseId)) throw new BadRequestError('course_id inválido');
    for (const field of ['start_date', 'end_date']) {
        if (query[field] !== undefined && !validDate(query[field])) throw new BadRequestError(`${field} inválida`);
    }
    if (query.start_date && query.end_date && query.start_date > query.end_date) {
        throw new BadRequestError('start_date deve ser anterior ou igual a end_date');
    }
    // Sem período explícito, o relatório cobre o ano letivo atual.
    const hasPeriod = query.start_date !== undefined || query.end_date !== undefined;
    return {
        academic_year: parseAcademicYear(query.academic_year, hasPeriod ? undefined : currentYear()) ?? null,
        course_id: courseId === undefined ? null : Number(courseId),
        start_date: query.start_date ?? null,
        end_date: query.end_date ?? null,
        only_below_minimum: parseBoolean(query.only_below_minimum, 'only_below_minimum')
    };
}

async function attendance(query, authorization) {
    const filters = attendanceFilters(query);
    const records = await repository.attendanceRows({
        academic_year: filters.academic_year ?? undefined,
        course_id: filters.course_id ?? undefined,
        start_date: filters.start_date ?? undefined,
        end_date: filters.end_date ?? undefined
    });
    const hasClasses = records.some(row => Number(row.course_id) > 0);
    const [classes, students] = await Promise.all([
        hasClasses ? lookups.classNames(authorization) : new Map(),
        lookups.studentsByIds(records.map(row => Number(row.student_id)), authorization)
    ]);
    const rows = records.map(row => {
        const summary = attendanceSummary(row);
        const names = studentName(students, row.student_id);
        const courseId = Number(row.course_id) || null;
        return {
            student_id: Number(row.student_id),
            student_name: names.student_name,
            registration: names.registration,
            course_id: courseId,
            class_name: (courseId && classes.get(courseId)) ?? names.student_class_name,
            ...summary,
            absence_dates: row.absence_dates || []
        };
    }).filter(row => !filters.only_below_minimum || row.below_minimum)
        .sort((a, b) => byText('class_name')(a, b) || byText('student_name')(a, b));
    const totals = sumCounts(rows);
    return {
        filters,
        minimum: MIN_ATTENDANCE,
        rows,
        totals: {
            ...totals,
            attendance_percentage: attendanceSummary(totals).attendance_percentage,
            students: new Set(rows.map(row => row.student_id)).size,
            below_minimum: rows.filter(row => row.below_minimum).length
        }
    };
}

const normalizeEmail = value => String(value ?? '').trim().toLowerCase();
const subjectKey = value => String(value ?? '').trim().toLowerCase();

// Professor só enxerga o próprio relatório: casa o e-mail do JWT com employees.email (sem caixa).
// Para o perfil teacher a consulta ao staff-service é obrigatória (falha fechada).
async function teacherScope(user, authorization) {
    if (user.role === 'teacher') {
        const teachers = await dependencies.listTeachers(authorization);
        const email = normalizeEmail(user.email);
        const own = email ? teachers.find(teacher => normalizeEmail(teacher.email) === email) : null;
        return { teachers: own ? [own] : [], ownId: own ? Number(own.id) : null, restricted: true };
    }
    const teachers = await lookups.optional(() => dependencies.listTeachers(authorization), null, 'professores');
    return { teachers, ownId: null, restricted: false };
}

function teacherItem(teacher, allocations, stats, studentCounts) {
    const items = allocations.map(allocation => {
        const stat = stats.get(`${allocation.class_id}:${allocation.subject_key}`) || {};
        const graded = Number(stat.graded_students || 0);
        return {
            class_id: allocation.class_id,
            class_name: allocation.class_name,
            subject: allocation.subject,
            students: Number(stat.students || 0),
            average: round2(stat.average),
            grade_count: Number(stat.grade_count || 0),
            approval_rate: graded ? round2(Number(stat.approved) * 100 / graded) : null,
            attendance_percentage: Number(stat.total || 0) ? attendanceSummary(stat).attendance_percentage : null,
            graded,
            approved: Number(stat.approved || 0),
            counts: stat
        };
    }).sort((a, b) => byText('class_name')(a, b) || byText('subject')(a, b));
    const classIds = [...new Set(items.map(item => item.class_id))];
    const attendanceCounts = sumCounts(classIds.map(id => items.find(item => item.class_id === id).counts));
    const graded = items.reduce((sum, item) => sum + item.graded, 0);
    const approved = items.reduce((sum, item) => sum + item.approved, 0);
    return {
        teacher_id: Number(teacher.id),
        teacher_name: teacher.name ?? null,
        email: teacher.email ?? null,
        classes_count: classIds.length,
        subjects: [...new Set(items.map(item => item.subject))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
        students_count: Number(studentCounts.get(Number(teacher.id)) || 0),
        grades_posted: items.reduce((sum, item) => sum + item.grade_count, 0),
        average: mean(items.map(item => item.average)),
        approval_rate: graded ? round2(approved * 100 / graded) : null,
        attendance_percentage: attendanceCounts.total ? attendanceSummary(attendanceCounts).attendance_percentage : null,
        allocations: items.map(({ graded: _graded, approved: _approved, counts: _counts, ...item }) => item)
    };
}

async function buildTeachers(year, teachers, allocationRows) {
    const unique = new Map();
    for (const row of allocationRows) {
        const key = subjectKey(row.subject_name ?? row.subject);
        const id = `${row.teacher_id}:${row.class_id}:${key}`;
        if (!unique.has(id)) {
            unique.set(id, {
                teacher_id: Number(row.teacher_id),
                class_id: Number(row.class_id),
                class_name: row.class_name ?? null,
                subject: row.subject_name ?? row.subject ?? null,
                subject_key: key
            });
        }
    }
    const allocations = [...unique.values()];
    const pairs = [...new Map(allocations.map(item => [`${item.class_id}:${item.subject_key}`, item])).values()];
    const teacherClasses = [...new Map(allocations.map(item => [`${item.teacher_id}:${item.class_id}`, item])).values()];
    const [statRows, countRows] = await Promise.all([
        repository.allocationStats(year, pairs.map(item => item.class_id), pairs.map(item => item.subject_key)),
        repository.teacherStudentCounts(
            year,
            teacherClasses.map(item => item.teacher_id),
            teacherClasses.map(item => item.class_id)
        )
    ]);
    const stats = new Map(statRows.map(row => [`${Number(row.class_id)}:${row.subject_key}`, row]));
    const studentCounts = new Map(countRows.map(row => [Number(row.teacher_id), row.students]));
    return teachers.map(teacher => teacherItem(
        teacher,
        allocations.filter(item => item.teacher_id === Number(teacher.id)),
        stats,
        studentCounts
    )).sort(byText('teacher_name'));
}

async function teachersReport(query, user, authorization) {
    const year = parseAcademicYear(query.academic_year, currentYear());
    const scope = await teacherScope(user, authorization);
    if (scope.restricted && scope.ownId === null) return { academic_year: year, items: [] };
    const allocations = await dependencies.listAllocations({
        school_year: year,
        teacher_id: scope.ownId ?? undefined
    }, authorization);
    // Sem staff-service (admin/staff), os professores saem das alocações, com nome e e-mail nulos.
    const teachers = scope.teachers
        ? scope.teachers.filter(teacher => teacher.active !== false || scope.restricted)
        : [...new Set(allocations.map(item => Number(item.teacher_id)))].map(id => ({ id }));
    return { academic_year: year, items: await buildTeachers(year, teachers, allocations) };
}

async function teacherReport(teacherId, query, user, authorization) {
    if (!validId(teacherId)) throw new BadRequestError('teacher_id inválido');
    const year = parseAcademicYear(query.academic_year, currentYear());
    const id = Number(teacherId);
    const scope = await teacherScope(user, authorization);
    if (scope.restricted && scope.ownId !== id) {
        throw new ForbiddenError('professores só podem ver o próprio relatório');
    }
    const teacher = scope.teachers ? scope.teachers.find(item => Number(item.id) === id) : { id };
    if (!teacher) throw new NotFoundError('professor não encontrado');
    const allocations = await dependencies.listAllocations({ school_year: year, teacher_id: id }, authorization);
    const [item] = await buildTeachers(year, [teacher], allocations);
    return { academic_year: year, item };
}

module.exports = { overview, attendance, attendanceFilters, teachersReport, teacherReport };
