// Testes dos relatórios: escopo do professor, degradação de nomes e frequência.
const assert = require('node:assert/strict');
const test = require('node:test');
const dependencies = require('../src/clients/dependencies.client');
const repository = require('../src/repositories/reports.repository');
const reports = require('../src/services/reports.service');
const { ServiceUnavailableError } = require('../src/errors/AppError');

const TEACHERS = [
    { id: 5, name: 'Ana Souza', email: 'Ana.Souza@Escola.com', active: true },
    { id: 6, name: 'Bruno Lima', email: 'bruno@escola.com', active: true }
];
const ALLOCATIONS = [
    { teacher_id: 5, class_id: 10, class_name: '1A', subject_name: 'Matemática' },
    { teacher_id: 5, class_id: 10, class_name: '1A', subject_name: 'Matemática' },
    { teacher_id: 6, class_id: 11, class_name: '1B', subject_name: 'História' }
];

function stubTeacherData(t) {
    t.mock.method(dependencies, 'listTeachers', async () => TEACHERS);
    const allocations = t.mock.method(dependencies, 'listAllocations', async filters => ALLOCATIONS
        .filter(item => filters.teacher_id === undefined || item.teacher_id === Number(filters.teacher_id)));
    t.mock.method(repository, 'allocationStats', async (year, classIds, subjects) => classIds.map((id, index) => ({
        class_id: id,
        subject_key: subjects[index],
        average: '7.00',
        grade_count: 4,
        graded_students: 4,
        approved: 3,
        students: 5,
        total: 10,
        present: 8,
        absent: 2,
        late: 0,
        excused: 0
    })));
    t.mock.method(repository, 'teacherStudentCounts', async (year, teacherIds) => teacherIds
        .map(id => ({ teacher_id: id, students: 5 })));
    return allocations;
}

const teacher = email => ({ role: 'teacher', email });

test('teacher only sees the own report, matched by e-mail without case', async t => {
    const allocations = stubTeacherData(t);
    const report = await reports.teachersReport({ academic_year: '2026' }, teacher('ana.souza@escola.COM'), 'B');
    assert.deepEqual(report.items.map(item => item.teacher_id), [5]);
    assert.deepEqual(allocations.mock.calls[0].arguments[0], { school_year: 2026, teacher_id: 5 });
    const [item] = report.items;
    assert.equal(item.allocations.length, 1, 'alocações repetidas por dia da semana viram uma');
    assert.deepEqual(item.subjects, ['Matemática']);
    assert.equal(item.approval_rate, 75);
    assert.equal(item.attendance_percentage, 80);
    assert.equal(item.grades_posted, 4);
    assert.equal(repository.allocationStats.mock.calls[0].arguments[2][0], 'matemática');
});

test('teacher without a matching employee gets an empty list', async t => {
    const allocations = stubTeacherData(t);
    const report = await reports.teachersReport({}, teacher('outra@escola.com'), 'B');
    assert.deepEqual(report.items, []);
    assert.equal(allocations.mock.callCount(), 0);
});

test('teacher asking for another teacher gets 403', async t => {
    stubTeacherData(t);
    await assert.rejects(
        reports.teacherReport('6', {}, teacher('ana.souza@escola.com'), 'B'),
        { statusCode: 403 }
    );
    await assert.rejects(reports.teacherReport('6', {}, teacher('ninguem@escola.com'), 'B'), { statusCode: 403 });
    const own = await reports.teacherReport('5', { academic_year: '2026' }, teacher('ana.souza@escola.com'), 'B');
    assert.equal(own.item.teacher_name, 'Ana Souza');
});

test('teacher scope fails closed when staff-service is down', async t => {
    stubTeacherData(t);
    dependencies.listTeachers.mock.mockImplementation(async () => { throw new ServiceUnavailableError(); });
    await assert.rejects(reports.teachersReport({}, teacher('ana.souza@escola.com'), 'B'), { statusCode: 503 });
});

test('admin sees every teacher; staff-service outage only drops names', async t => {
    stubTeacherData(t);
    const all = await reports.teachersReport({ academic_year: '2026' }, { role: 'admin' }, 'B');
    assert.deepEqual(all.items.map(item => item.teacher_name), ['Ana Souza', 'Bruno Lima']);

    dependencies.listTeachers.mock.mockImplementation(async () => { throw new ServiceUnavailableError(); });
    t.mock.method(console, 'warn', () => {});
    const degraded = await reports.teachersReport({ academic_year: '2026' }, { role: 'staff' }, 'B');
    assert.deepEqual(degraded.items.map(item => [item.teacher_id, item.teacher_name]), [[5, null], [6, null]]);
});

test('unknown teacher id returns 404 for admin', async t => {
    stubTeacherData(t);
    await assert.rejects(reports.teacherReport('99', {}, { role: 'admin' }, 'B'), { statusCode: 404 });
});

test('attendance report keeps rows with null names when student-service is down', async t => {
    t.mock.method(repository, 'attendanceRows', async () => [
        { student_id: 1, course_id: 10, total: 4, present: 2, absent: 2, late: 0, excused: 0,
            absence_dates: ['2026-03-01', '2026-03-02'] },
        { student_id: 2, course_id: 10, total: 4, present: 4, absent: 0, late: 0, excused: 0, absence_dates: [] }
    ]);
    t.mock.method(dependencies, 'getStudentsByIds', async () => { throw new ServiceUnavailableError(); });
    t.mock.method(dependencies, 'listClasses', async () => [{ id: 10, name: '1A' }]);
    t.mock.method(console, 'warn', () => {});
    const report = await reports.attendance({ academic_year: '2026', only_below_minimum: 'true' }, 'B');
    assert.equal(report.rows.length, 1);
    assert.equal(report.rows[0].student_name, null);
    assert.equal(report.rows[0].class_name, '1A');
    assert.equal(report.rows[0].below_minimum, true);
    assert.deepEqual(report.totals, {
        total: 4, present: 2, absent: 2, late: 0, excused: 0,
        attendance_percentage: 50, students: 1, below_minimum: 1
    });
    assert.equal(report.minimum, 75);
});

test('attendance report validates filters', () => {
    assert.throws(() => reports.attendanceFilters({ academic_year: '20x6' }), { statusCode: 400 });
    assert.throws(() => reports.attendanceFilters({ course_id: '0' }), { statusCode: 400 });
    assert.throws(() => reports.attendanceFilters({ only_below_minimum: 'talvez' }), { statusCode: 400 });
    assert.throws(() => reports.attendanceFilters({ start_date: '2026-02-01', end_date: '2026-01-01' }), {
        statusCode: 400
    });
    const filters = reports.attendanceFilters({ start_date: '2026-01-01' });
    assert.equal(filters.academic_year, null, 'período explícito não força o ano atual');
});
