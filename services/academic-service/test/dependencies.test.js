// Testes das novas consultas a outros serviços (lotes de ids, URLs e propagação de 403).
process.env.STUDENT_SERVICE_URL = 'http://student.test/';
process.env.ADMINISTRATIVE_SERVICE_URL = 'http://administrative.test';
delete process.env.STAFF_SERVICE_URL;

const assert = require('node:assert/strict');
const test = require('node:test');
const dependencies = require('../src/clients/dependencies.client');
const { circuitStates } = require('../src/resilience/resilient-call');

function json(status, body) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('getStudentsByIds queries in batches of 100 and returns a map', async t => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async url => {
        const ids = new URL(url).searchParams.get('ids').split(',').map(Number);
        return json(200, { items: ids.map(id => ({ id, name: `Aluno ${id}` })), total: ids.length, page: 1 });
    });
    const ids = [...Array.from({ length: 250 }, (_, index) => index + 1), 3, 'x', 0];
    const students = await dependencies.getStudentsByIds(ids, 'Bearer x');
    assert.equal(fetchMock.mock.callCount(), 3);
    for (const call of fetchMock.mock.calls) {
        const url = new URL(call.arguments[0]);
        assert.equal(url.origin + url.pathname, 'http://student.test/students');
        assert.equal(url.searchParams.get('page_size'), '100');
        assert.ok(url.searchParams.get('ids').split(',').length <= 100);
        assert.equal(call.arguments[1].headers.authorization, 'Bearer x');
    }
    assert.equal(students.size, 250);
    assert.equal(students.get(250).name, 'Aluno 250');
});

test('getMyStudents surfaces upstream 403 message and accepts arrays', async t => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json(403, { error: 'confirme seu e-mail' }));
    await assert.rejects(dependencies.getMyStudents('Bearer x'), { statusCode: 403, message: 'confirme seu e-mail' });
    fetchMock.mock.mockImplementation(async () => json(200, [{ id: 1 }]));
    assert.deepEqual(await dependencies.getMyStudents('Bearer x'), [{ id: 1 }]);
});

test('listTeachers calls staff-service with the default URL and its own circuit', async t => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json(200, [{ id: 5, email: 'a@b.c' }]));
    assert.deepEqual(await dependencies.listTeachers('Bearer x'), [{ id: 5, email: 'a@b.c' }]);
    assert.equal(fetchMock.mock.calls[0].arguments[0], 'http://staff-service:3003/employees?type=teacher');
    assert.equal(circuitStates()['staff-service'], 'CLOSED');
});

test('listAllocations forwards teacher and school year filters', async t => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => json(200, []));
    await dependencies.listAllocations({ teacher_id: 5, school_year: 2026 }, 'Bearer x');
    assert.equal(
        fetchMock.mock.calls[0].arguments[0],
        'http://administrative.test/allocations?teacher_id=5&school_year=2026'
    );
});

test('malformed list responses count as unavailable', async t => {
    t.mock.method(globalThis, 'fetch', async () => json(200, { nada: true }));
    await assert.rejects(dependencies.listClasses('Bearer x'), { statusCode: 503 });
});
