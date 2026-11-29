// Testes de acesso ao histórico escolar e ao portal (vínculo aluno/responsável com falha fechada).
process.env.STUDENT_SERVICE_URL = 'http://student.test';
process.env.ADMINISTRATIVE_SERVICE_URL = 'http://administrative.test';

const assert = require('node:assert/strict');
const test = require('node:test');
const dependencies = require('../src/clients/dependencies.client');
const repository = require('../src/repositories/history.repository');
const history = require('../src/services/history.service');
const portal = require('../src/services/portal.service');
const { UNVERIFIED_MESSAGE } = require('../src/services/linked-students.service');

function request(role, extra = {}) {
    return {
        user: { sub: 1, role, email: 'pessoa@escola.com', email_verified: true, ...extra },
        headers: { authorization: 'Bearer token-do-usuario' },
        query: {}
    };
}

function emptyRepository(t) {
    t.mock.method(repository, 'enrollmentsByStudent', async () => []);
    t.mock.method(repository, 'gradesByStudent', async () => []);
    t.mock.method(repository, 'attendanceByYear', async () => []);
}

function json(status, body) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('student sees history of a linked student', async t => {
    emptyRepository(t);
    const mine = t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 7, name: 'Bia' }]);
    const getStudent = t.mock.method(dependencies, 'getStudent', async () => ({ id: 7 }));
    const result = await history.getHistory(request('student'), '7');
    assert.deepEqual(result, { student: { id: 7, name: 'Bia' }, years: [] });
    assert.equal(mine.mock.calls[0].arguments[0], 'Bearer token-do-usuario');
    assert.equal(getStudent.mock.callCount(), 0);
});

test('parent gets 403 for a student outside the link', async t => {
    emptyRepository(t);
    t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 7 }]);
    await assert.rejects(history.getHistory(request('parent'), '8'), { statusCode: 403 });
    assert.equal(repository.gradesByStudent.mock.callCount(), 0);
});

test('unverified e-mail in the token is refused without calling student-service', async t => {
    const mine = t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 7 }]);
    await assert.rejects(
        history.getHistory(request('student', { email_verified: false }), '7'),
        { statusCode: 403, message: UNVERIFIED_MESSAGE }
    );
    assert.equal(mine.mock.callCount(), 0);
});

test('403 from /students/me reaches the client with the upstream message', async t => {
    emptyRepository(t);
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json(403, { error: UNVERIFIED_MESSAGE }));
    await assert.rejects(
        history.getHistory(request('parent'), '7'),
        { statusCode: 403, message: UNVERIFIED_MESSAGE }
    );
    assert.equal(fetchMock.mock.callCount(), 1, '403 não deve ser repetido');
    assert.match(String(fetchMock.mock.calls[0].arguments[0]), /\/students\/me$/);
    assert.equal(fetchMock.mock.calls[0].arguments[1].headers.authorization, 'Bearer token-do-usuario');
});

test('student-service outage denies access instead of granting it', async t => {
    emptyRepository(t);
    t.mock.method(globalThis, 'fetch', async () => json(503, {}));
    await assert.rejects(history.getHistory(request('student'), '7'), { statusCode: 503 });
    assert.equal(repository.gradesByStudent.mock.callCount(), 0);
});

test('staff profiles read history through GET /students/:id', async t => {
    emptyRepository(t);
    const mine = t.mock.method(dependencies, 'getMyStudents', async () => []);
    t.mock.method(dependencies, 'getStudent', async id => ({ id: Number(id), name: 'Caio' }));
    for (const role of ['admin', 'teacher', 'staff']) {
        const result = await history.getHistory(request(role), '9');
        assert.equal(result.student.name, 'Caio');
    }
    assert.equal(mine.mock.callCount(), 0);
});

test('history groups grades by year and decides the situation', async t => {
    t.mock.method(dependencies, 'getStudent', async () => ({ id: 1 }));
    t.mock.method(dependencies, 'listClasses', async () => { throw new Error('fora do ar'); });
    t.mock.method(console, 'warn', () => {});
    t.mock.method(repository, 'enrollmentsByStudent', async () => [
        { id: 1, course_id: 3, status: 'completed', enrollment_date: '2025-02-01', academic_year: 2025 },
        { id: 2, course_id: 4, status: 'active', enrollment_date: '2026-02-01', academic_year: 2026 }
    ]);
    t.mock.method(repository, 'gradesByStudent', async () => [
        { id: 1, subject: 'Matemática', value: '8', weight: '2', academic_year: 2025 },
        { id: 2, subject: 'Matemática', value: '5', weight: '1', academic_year: 2025 },
        { id: 3, subject: 'História', value: '4', weight: '1', academic_year: 2025 },
        { id: 4, subject: 'Artes', value: '9', weight: '1', academic_year: 2026 }
    ]);
    t.mock.method(repository, 'attendanceByYear', async () => [
        { academic_year: 2025, total: 10, present: 9, absent: 1, late: 0, excused: 0 }
    ]);
    const { years } = await history.getHistory(request('admin'), '1');
    assert.deepEqual(years.map(year => year.academic_year), [2025, 2026]);
    const [past, current] = years;
    assert.equal(past.enrollments[0].class_name, null, 'turma sem nome quando o serviço cai');
    assert.deepEqual(past.subjects.map(item => [item.subject, item.average, item.grade_count]), [
        ['História', 4, 1],
        ['Matemática', 7, 2]
    ]);
    assert.equal(past.overall_average, 5.5);
    assert.equal(past.attendance.attendance_percentage, 90);
    assert.equal(past.situation, 'reprovado');
    assert.equal(current.situation, 'em andamento');
});

test('history PDF is a valid document', async () => {
    const exporter = require('../src/utils/export');
    const doc = history.historyPdf({
        student: { id: 1, name: 'Ana', registration: 'R1' },
        years: [{
            academic_year: 2026,
            enrollments: [],
            subjects: [{ subject: 'Matemática', average: 7, grade_count: 2 }],
            attendance: { total: 0, present: 0, absent: 0, late: 0, excused: 0, attendance_percentage: 0 },
            overall_average: 7,
            situation: 'em andamento'
        }]
    });
    const buffer = await exporter.pdfToBuffer(doc);
    assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
});

test('portal detail returns 403 for a student outside the link', async t => {
    t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 2 }]);
    await assert.rejects(portal.getStudent(request('student'), '3'), { statusCode: 403 });
});

test('portal list summarizes only linked students', async t => {
    t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 2, name: 'Duda' }]);
    const averages = t.mock.method(repository, 'yearAverages', async () => [{ student_id: 2, average: '6.50' }]);
    t.mock.method(repository, 'yearAttendance', async () => [
        { student_id: 2, total: 4, present: 2, absent: 2, late: 0, excused: 0 }
    ]);
    const result = await portal.listStudents({ ...request('parent'), query: { academic_year: '2026' } });
    assert.deepEqual(averages.mock.calls[0].arguments, [[2], 2026]);
    assert.equal(result.length, 1);
    assert.equal(result[0].average, 6.5);
    assert.equal(result[0].attendance.attendance_percentage, 50);
    assert.equal(result[0].attendance.below_minimum, true);
});
