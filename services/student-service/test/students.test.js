// Testes HTTP de alunos: paginação, filtros, exportação, /me, ordem das rotas e eventos.
const assert = require('node:assert/strict');
const test = require('node:test');
const { installFakeDb, startServer, authHeader, outboxEvents } = require('./fake-db');

const ana = { id: 1, registration: 'R1', name: 'Ana', class_name: '5A', email: 'ana@escola.com', active: true };

function studentsDb({ students = [ana], total = students.length, guardians = [] } = {}) {
    return sql => {
        if (/count\(\*\)/.test(sql)) return { rows: [{ total }] };
        if (/FROM student_guardians WHERE student_id/.test(sql)) return { rows: guardians };
        if (/FROM students/.test(sql)) return { rows: students };
        if (/^(INSERT INTO students|UPDATE students)/.test(sql)) return { rows: [students[0]], rowCount: 1 };
        return undefined;
    };
}

test('list returns paginated shape with defaults', async t => {
    const calls = installFakeDb(t, studentsDb({ total: 45 }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students`, { headers: authHeader() });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { items: [ana], total: 45, page: 1, page_size: 20, total_pages: 3 });
    const select = calls.find(call => /LIMIT/.test(call.sql));
    assert.match(select.sql, /ORDER BY name/);
    assert.deepEqual(select.params.slice(-2), [20, 0]);
});

test('list applies page, page_size, q, class_name and ids filters', async t => {
    const calls = installFakeDb(t, studentsDb({ total: 7 }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students?page=2&page_size=5&q=an%25&class_name=5A&ids=3,1,3`, { headers: authHeader() });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.page, 2);
    assert.equal(body.page_size, 5);
    assert.equal(body.total_pages, 2);
    const select = calls.find(call => /LIMIT/.test(call.sql));
    assert.deepEqual(select.params, ['%an\\%%', '5A', [3, 1], 5, 5]);
    assert.match(select.sql, /id = ANY\(\$3::int\[\]\)/);
});

test('list rejects invalid pagination and ids', async t => {
    const calls = installFakeDb(t, studentsDb());
    const url = await startServer(t);
    const invalid = [
        'page=0', 'page=abc', 'page=-1', 'page_size=0', 'page_size=101', 'page_size=1.5',
        'ids=1,abc', 'ids=0', 'ids=1,,2', 'ids=2147483648', 'q=a&q=b',
        `ids=${Array.from({ length: 201 }, (_, i) => i + 1).join(',')}`
    ];
    for (const query of invalid) {
        const response = await fetch(`${url}/students?${query}`, { headers: authHeader() });
        assert.equal(response.status, 400, query);
        assert.ok((await response.json()).error, query);
    }
    assert.equal(calls.length, 0);
});

test('list accepts 200 ids and is forbidden for student role', async t => {
    installFakeDb(t, studentsDb());
    const url = await startServer(t);
    const ids = Array.from({ length: 200 }, (_, i) => i + 1).join(',');
    assert.equal((await fetch(`${url}/students?ids=${ids}`, { headers: authHeader({ role: 'teacher' }) })).status, 200);
    assert.equal((await fetch(`${url}/students`, { headers: authHeader({ role: 'student' }) })).status, 403);
});

test('/export and /me are not captured by /:id', async t => {
    installFakeDb(t, studentsDb());
    const url = await startServer(t);
    const exported = await fetch(`${url}/students/export`, { headers: authHeader() });
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-type'), /text\/csv/);
    const mine = await fetch(`${url}/students/me`, {
        headers: authHeader({ role: 'student', email: 'ana@escola.com', email_verified: true })
    });
    assert.equal(mine.status, 200);
    assert.ok(Array.isArray(await mine.json()));
});

test('export csv has BOM, ; separator, neutralized formulas and attachment filename', async t => {
    const students = [
        { ...ana, birth_date: new Date(2012, 2, 9), contact: '+55 11 9999', address: 'Rua A; 10' },
        { id: 2, registration: '=1+1', name: 'Bia "B"', class_name: null, email: null, active: false }
    ];
    const calls = installFakeDb(t, studentsDb({ students }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/export?format=csv&class_name=5A`, { headers: authHeader({ role: 'staff' }) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /^attachment; filename="alunos-\d{4}-\d{2}-\d{2}\.csv"/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const lines = bytes.toString('utf8').slice(1).split('\r\n');
    assert.equal(lines[0], 'Matrícula;Nome;Nascimento;Turma;Contato;E-mail;Endereço;Situação');
    assert.equal(lines[1], "R1;Ana;09/03/2012;5A;'+55 11 9999;ana@escola.com;\"Rua A; 10\";Ativo");
    assert.equal(lines[2], "'=1+1;\"Bia \"\"B\"\"\";;;;;;Inativo");
    const select = calls.find(call => /LIMIT/.test(call.sql));
    assert.deepEqual(select.params, ['5A', 5000, 0]);
});

test('export pdf returns a PDF attachment', async t => {
    installFakeDb(t, studentsDb());
    const url = await startServer(t);
    const response = await fetch(`${url}/students/export?format=pdf`, { headers: authHeader() });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.match(response.headers.get('content-disposition'), /filename="alunos-\d{4}-\d{2}-\d{2}\.pdf"/);
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
});

test('export rejects unknown format and teacher role', async t => {
    installFakeDb(t, studentsDb());
    const url = await startServer(t);
    assert.equal((await fetch(`${url}/students/export?format=xls`, { headers: authHeader() })).status, 400);
    assert.equal((await fetch(`${url}/students/export`, { headers: authHeader({ role: 'teacher' }) })).status, 403);
});

test('/me requires verified e-mail', async t => {
    const calls = installFakeDb(t, studentsDb());
    const url = await startServer(t);
    for (const payload of [
        { role: 'student', email: 'ana@escola.com', email_verified: false },
        { role: 'parent', email: 'mae@escola.com' },
        { role: 'parent', email: 'mae@escola.com', email_verified: 'true' }
    ]) {
        const response = await fetch(`${url}/students/me`, { headers: authHeader(payload) });
        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { error: 'confirme seu e-mail para acessar os dados do aluno' });
    }
    assert.equal(calls.length, 0);
});

test('/me is only for student and parent roles', async t => {
    installFakeDb(t, studentsDb());
    const url = await startServer(t);
    for (const role of ['admin', 'teacher', 'staff']) {
        const response = await fetch(`${url}/students/me`, { headers: authHeader({ role, email: 'x@y.com', email_verified: true }) });
        assert.equal(response.status, 403, role);
    }
});

test('/me for parent finds students by guardian e-mail and includes guardians', async t => {
    const guardian = { id: 9, student_id: 1, name: 'Mãe', email: 'mae@escola.com' };
    const calls = installFakeDb(t, studentsDb({ guardians: [guardian] }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/me`, {
        headers: authHeader({ role: 'parent', email: 'Mae@Escola.com', email_verified: true })
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [{ ...ana, guardians: [guardian] }]);
    const lookup = calls[0];
    assert.match(lookup.sql, /lower\(g\.email\) = lower\(\$1\)/);
    assert.deepEqual(lookup.params, ['Mae@Escola.com']);
});

test('get student includes guardians', async t => {
    const guardian = { id: 9, student_id: 1, name: 'Pai', email: 'pai@escola.com' };
    installFakeDb(t, studentsDb({ guardians: [guardian] }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1`, { headers: authHeader() });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ...ana, guardians: [guardian] });
});

test('create publishes student.created and student.contacts_updated in the transaction', async t => {
    const calls = installFakeDb(t, studentsDb());
    const url = await startServer(t);
    const response = await fetch(`${url}/students`, {
        method: 'POST',
        headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ registration: 'R1', name: 'Ana', email: 'ANA@escola.com' })
    });
    assert.equal(response.status, 201);
    const insert = calls.find(call => /INSERT INTO students/.test(call.sql));
    assert.equal(insert.params[6], 'ana@escola.com');
    const events = outboxEvents(calls);
    assert.deepEqual(events.map(event => event.type), ['student.created', 'student.contacts_updated']);
    assert.deepEqual(events[1].data, {
        studentId: 1, name: 'Ana', registration: 'R1', className: '5A', email: 'ana@escola.com', guardians: []
    });
    assert.equal(calls.at(-1).sql, 'COMMIT');
});

test('create rejects invalid e-mail', async t => {
    installFakeDb(t, studentsDb());
    const url = await startServer(t);
    const response = await fetch(`${url}/students`, {
        method: 'POST',
        headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ registration: 'R1', name: 'Ana', email: 'não-é-email' })
    });
    assert.equal(response.status, 400);
});

test('update publishes contacts with current guardians', async t => {
    const guardian = { id: 9, student_id: 1, name: 'Pai', email: 'pai@escola.com' };
    const calls = installFakeDb(t, studentsDb({ guardians: [guardian] }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1`, {
        method: 'PUT',
        headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Ana' })
    });
    assert.equal(response.status, 200);
    const update = calls.find(call => /UPDATE students/.test(call.sql));
    assert.equal(update.params[7], false, 'email não enviado não deve ser alterado');
    const events = outboxEvents(calls);
    assert.deepEqual(events.map(event => event.type), ['student.updated', 'student.contacts_updated']);
    assert.deepEqual(events[1].data.guardians, [{ name: 'Pai', email: 'pai@escola.com' }]);
});

test('delete publishes only student.deleted', async t => {
    const calls = installFakeDb(t, sql => (/DELETE FROM students/.test(sql) ? { rows: [], rowCount: 1 } : undefined));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/5`, { method: 'DELETE', headers: authHeader() });
    assert.equal(response.status, 204);
    const events = outboxEvents(calls);
    assert.deepEqual(events.map(event => [event.type, event.data]), [['student.deleted', { studentId: 5 }]]);
});
