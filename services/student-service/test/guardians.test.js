// Testes HTTP de responsáveis: validação, duplicidade (409), remoção e eventos de contatos.
const assert = require('node:assert/strict');
const test = require('node:test');
const { installFakeDb, startServer, authHeader, outboxEvents } = require('./fake-db');

const student = { id: 1, registration: 'R1', name: 'Ana', class_name: '5A', email: null };
const existing = { id: 3, student_id: 1, name: 'Pai', email: 'pai@escola.com', phone: null, relationship: 'pai' };

function guardiansDb({ found = true, duplicate = false, removed = 1 } = {}) {
    return (sql, params) => {
        if (/FROM students WHERE id=\$1/.test(sql)) return { rows: found ? [student] : [] };
        if (/INSERT INTO student_guardians/.test(sql)) {
            if (duplicate) throw Object.assign(new Error('duplicate key'), { code: '23505' });
            return { rows: [{ id: 4, student_id: params[0], name: params[1], email: params[2], phone: params[3], relationship: params[4] }] };
        }
        if (/DELETE FROM student_guardians/.test(sql)) return { rows: [], rowCount: removed };
        if (/FROM student_guardians WHERE student_id/.test(sql)) return { rows: [existing] };
        return undefined;
    };
}

const post = (url, body, role = 'staff') => fetch(`${url}/students/1/guardians`, {
    method: 'POST',
    headers: { ...authHeader({ role }), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
});

test('add guardian returns 201 and publishes contacts_updated', async t => {
    const calls = installFakeDb(t, guardiansDb());
    const url = await startServer(t);
    const response = await post(url, { name: ' Mãe ', email: 'Mae@Escola.com', phone: '11 9999', relationship: 'mãe' });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.name, 'Mãe');
    assert.equal(body.email, 'mae@escola.com');
    const events = outboxEvents(calls);
    assert.deepEqual(events.map(event => event.type), ['student.contacts_updated']);
    assert.equal(events[0].data.studentId, 1);
    assert.equal(calls.at(-1).sql, 'COMMIT');
});

test('duplicate guardian e-mail returns 409 and rolls back', async t => {
    const calls = installFakeDb(t, guardiansDb({ duplicate: true }));
    const url = await startServer(t);
    const response = await post(url, { name: 'Pai', email: 'PAI@escola.com' });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'e-mail já cadastrado como responsável deste aluno' });
    assert.equal(calls.at(-1).sql, 'ROLLBACK');
    assert.equal(outboxEvents(calls).length, 0);
});

test('guardian validation', async t => {
    const calls = installFakeDb(t, guardiansDb());
    const url = await startServer(t);
    const invalid = [
        {},
        { email: 'a@b.com' },
        { name: 'x'.repeat(121), email: 'a@b.com' },
        { name: 'Ana', email: 'invalido' },
        { name: 'Ana', email: `${'a'.repeat(155)}@b.com` },
        { name: 'Ana', email: 'a@b.com', phone: '1'.repeat(31) },
        { name: 'Ana', email: 'a@b.com', relationship: 'r'.repeat(41) },
        { name: 123, email: 'a@b.com' }
    ];
    for (const body of invalid) {
        assert.equal((await post(url, body)).status, 400, JSON.stringify(body));
    }
    assert.equal(calls.length, 0);
});

test('add guardian to unknown student returns 404', async t => {
    installFakeDb(t, guardiansDb({ found: false }));
    const url = await startServer(t);
    assert.equal((await post(url, { name: 'Ana', email: 'a@b.com' })).status, 404);
});

test('teacher can list (with masked contacts) but not add guardians', async t => {
    installFakeDb(t, guardiansDb());
    const url = await startServer(t);
    const list = await fetch(`${url}/students/1/guardians`, { headers: authHeader({ role: 'teacher' }) });
    assert.equal(list.status, 200);
    assert.deepEqual(await list.json(), [{ ...existing, email: 'p***@escola.com' }]);
    assert.equal((await post(url, { name: 'Ana', email: 'a@b.com' }, 'teacher')).status, 403);
});

test('remove guardian returns 204 and publishes contacts_updated; 404 when missing', async t => {
    const calls = installFakeDb(t, guardiansDb());
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1/guardians/3`, { method: 'DELETE', headers: authHeader() });
    assert.equal(response.status, 204);
    assert.deepEqual(outboxEvents(calls).map(event => event.type), ['student.contacts_updated']);
    assert.equal((await fetch(`${url}/students/1/guardians/abc`, { method: 'DELETE', headers: authHeader() })).status, 400);
});

test('remove unknown guardian returns 404', async t => {
    installFakeDb(t, guardiansDb({ removed: 0 }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1/guardians/99`, { method: 'DELETE', headers: authHeader() });
    assert.equal(response.status, 404);
});
