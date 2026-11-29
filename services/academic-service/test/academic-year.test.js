// Testes do filtro academic_year em frequência e notas.
const assert = require('node:assert/strict');
const test = require('node:test');
const { pool } = require('../src/config/db');
const { parseAcademicYear } = require('../src/utils/academic');
const attendance = require('../src/services/attendance.service');
const attendanceRepository = require('../src/repositories/attendance.repository');
const grades = require('../src/services/grades.service');
const dependencies = require('../src/clients/dependencies.client');

test('parseAcademicYear accepts AAAA and rejects anything else', () => {
    assert.equal(parseAcademicYear('2026'), 2026);
    assert.equal(parseAcademicYear(undefined), undefined);
    assert.equal(parseAcademicYear('', 2025), 2025);
    for (const value of ['26', '20261', '2026-1', 'abcd', '0999', ' 2026', '2026.0']) {
        assert.throws(() => parseAcademicYear(value), { statusCode: 400, message: 'academic_year inválido' });
    }
});

test('attendance list rejects invalid academic_year before querying', async t => {
    const query = t.mock.method(pool, 'query', async () => ({ rows: [] }));
    await assert.rejects(attendance.list({ academic_year: '26' }), { statusCode: 400 });
    assert.equal(query.mock.callCount(), 0);
});

test('attendance list filters by year of attendance_date', async t => {
    const query = t.mock.method(pool, 'query', async () => ({ rows: [] }));
    await attendance.list({ academic_year: '2026', class_id: '3' });
    const [sql, params] = query.mock.calls[0].arguments;
    assert.match(sql, /EXTRACT\(YEAR FROM attendance_date\) = \$2/);
    assert.deepEqual(params, ['3', 2026]);
});

test('attendance summary and student attendance accept academic_year', async t => {
    t.mock.method(dependencies, 'getStudent', async () => ({ id: 1 }));
    const query = t.mock.method(pool, 'query', async () => ({
        rows: [{ total: 4, present: 2, absent: 1, late: 1, excused: 0 }]
    }));
    const summary = await attendance.summarizeStudent('1', { academic_year: '2025' }, 'Bearer x');
    assert.equal(summary.attendance_percentage, 75);
    const [sql, params] = query.mock.calls[0].arguments;
    assert.match(sql, /EXTRACT\(YEAR FROM attendance_date\)/);
    assert.deepEqual(params, ['1', 2025]);
    await assert.rejects(
        attendance.summarize({ course_id: '1', academic_year: 'x' }, 'Bearer x'),
        { statusCode: 400 }
    );
    assert.ok(attendanceRepository.summarize);
});

test('grades list uses enrollment year, falling back to created_at', async t => {
    const query = t.mock.method(pool, 'query', async () => ({ rows: [] }));
    await grades.list({ academic_year: '2026', student_id: '9' });
    const [sql, params] = query.mock.calls[0].arguments;
    assert.match(sql, /LEFT JOIN academic_enrollments e ON e\.id = g\.enrollment_id/);
    assert.match(sql, /COALESCE\(substring\(e\.academic_year/);
    assert.match(sql, /EXTRACT\(YEAR FROM g\.created_at\)/);
    assert.deepEqual(params, ['9', 2026]);
    await assert.rejects(grades.list({ academic_year: '2026a' }), { statusCode: 400 });
});
