// Testes da LGPD no student-service: minimização por perfil, registro de acessos e anonimização.
const assert = require('node:assert/strict');
const test = require('node:test');
const { installFakeDb, startServer, authHeader, outboxEvents } = require('./fake-db');
const { maskEmail, maskPhone } = require('../src/utils/privacy');

const ana = {
    id: 1, registration: 'R1', name: 'Ana Souza', birth_date: '2012-03-04', address: 'Rua A, 10',
    contact: '(11) 98765-4321', class_name: '5A', email: 'ana.souza@escola.com', active: true, anonymized_at: null
};
const guardian = { id: 3, student_id: 1, name: 'Pai', email: 'pai@escola.com', phone: '11 91234-5678', relationship: 'pai' };

const accessLogInserts = calls => calls
    .filter(call => /INSERT INTO personal_data_access_log/.test(call.sql))
    .map(call => ({ studentId: call.params[0], actorId: call.params[1], role: call.params[2], action: call.params[3], details: JSON.parse(call.params[4]) }));

function db({ student = ana, anonymized, logRows = [], logTotal = logRows.length } = {}) {
    return sql => {
        if (/FROM personal_data_access_log/.test(sql)) {
            return /count\(\*\)/.test(sql) ? { rows: [{ total: logTotal }] } : { rows: logRows };
        }
        if (/^UPDATE students SET\s+registration = 'ANON-'/.test(sql)) return { rows: anonymized ? [anonymized] : [] };
        if (/count\(\*\)/.test(sql)) return { rows: [{ total: student ? 1 : 0 }] };
        if (/FROM student_guardians WHERE student_id/.test(sql)) return { rows: [guardian] };
        if (/FROM students/.test(sql)) return { rows: student ? [student] : [] };
        if (/^UPDATE students/.test(sql)) return { rows: [student], rowCount: 1 };
        if (/^DELETE/.test(sql)) return { rows: [], rowCount: 1 };
        return undefined;
    };
}

test('maskEmail and maskPhone keep only a hint of the original value', () => {
    assert.equal(maskEmail('ana.souza@escola.com'), 'a***@escola.com');
    assert.equal(maskEmail(null), null);
    assert.equal(maskPhone('(11) 98765-4321'), '***4321');
    assert.equal(maskPhone('12'), '***');
    assert.equal(maskPhone(null), null);
});

test('teacher gets minimized student data in the list; secretaria gets the full record', async t => {
    installFakeDb(t, db());
    const url = await startServer(t);
    const teacher = await (await fetch(`${url}/students`, { headers: authHeader({ role: 'teacher' }) })).json();
    assert.deepEqual(teacher.items[0], {
        ...ana, birth_date: null, address: null, contact: '***4321', email: 'a***@escola.com', data_minimized: true
    });
    const staff = await (await fetch(`${url}/students`, { headers: authHeader({ role: 'staff' }) })).json();
    assert.deepEqual(staff.items[0], ana);
});

test('viewing a student is recorded with who viewed it; teacher view hides guardian contacts', async t => {
    const calls = installFakeDb(t, db());
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1`, { headers: authHeader({ role: 'teacher', sub: 42 }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.address, null);
    assert.deepEqual(body.guardians, [{ ...guardian, email: 'p***@escola.com', phone: '***5678' }]);
    assert.deepEqual(accessLogInserts(calls), [{ studentId: 1, actorId: 42, role: 'teacher', action: 'view', details: {} }]);
});

test('export is recorded with format, filters and number of students', async t => {
    const calls = installFakeDb(t, db());
    const url = await startServer(t);
    const response = await fetch(`${url}/students/export?format=csv&q=ana&class_name=5A`, { headers: authHeader({ role: 'staff', sub: 5 }) });
    assert.equal(response.status, 200);
    assert.deepEqual(accessLogInserts(calls), [{
        studentId: null, actorId: 5, role: 'staff', action: 'export', details: { format: 'csv', q: 'ana', class_name: '5A', count: 1 }
    }]);
});

test('update is recorded with the changed field names only', async t => {
    const calls = installFakeDb(t, db());
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1`, {
        method: 'PUT',
        headers: { ...authHeader({ role: 'staff', sub: 5 }), 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: 'Rua Nova, 20', contact: '11 90000-0000' })
    });
    assert.equal(response.status, 200);
    const [entry] = accessLogInserts(calls);
    assert.equal(entry.action, 'update');
    assert.deepEqual(entry.details, { fields: ['address', 'contact'] });
    assert.ok(!JSON.stringify(entry).includes('Rua Nova'), 'o registro não guarda os valores');
});

test('document download is recorded', async t => {
    const content = Buffer.from('%PDF-1.4\n');
    const calls = installFakeDb(t, sql => {
        if (/FROM student_documents WHERE id=\$1/.test(sql)) {
            return { rows: [{ id: 10, student_id: 1, kind: 'rg', original_name: 'rg.pdf', mime_type: 'application/pdf', content }] };
        }
        return undefined;
    });
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1/documents/10/download`, { headers: authHeader({ role: 'staff', sub: 5 }) });
    assert.equal(response.status, 200);
    assert.deepEqual(accessLogInserts(calls), [{ studentId: 1, actorId: 5, role: 'staff', action: 'document_download', details: { document_id: 10, kind: 'rg' } }]);
});

test('access log is admin only and paginated', async t => {
    const row = { id: 1, student_id: 1, actor_id: 5, actor_role: 'staff', action: 'view', details: {}, created_at: '2026-11-29T10:00:00Z' };
    const calls = installFakeDb(t, db({ logRows: [row], logTotal: 51 }));
    const url = await startServer(t);
    for (const role of ['staff', 'teacher', 'student']) {
        assert.equal((await fetch(`${url}/students/access-log`, { headers: authHeader({ role }) })).status, 403, role);
    }
    const response = await fetch(`${url}/students/access-log?student_id=1&action=view`, { headers: authHeader() });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { items: [row], total: 51, page: 1, page_size: 50, total_pages: 2 });
    const select = calls.find(call => /FROM personal_data_access_log/.test(call.sql) && /LIMIT/.test(call.sql));
    assert.deepEqual(select.params, [1, 'view', 50, 0]);
});

test('access log rejects an unknown action filter', async t => {
    installFakeDb(t, db());
    const url = await startServer(t);
    assert.equal((await fetch(`${url}/students/access-log?action=hack`, { headers: authHeader() })).status, 400);
});

test('anonymize is admin only', async t => {
    installFakeDb(t, db());
    const url = await startServer(t);
    for (const role of ['staff', 'teacher']) {
        const response = await fetch(`${url}/students/1/anonymize`, { method: 'POST', headers: authHeader({ role }) });
        assert.equal(response.status, 403, role);
    }
});

test('anonymize replaces personal data, removes guardians and documents, logs it and publishes student.anonymized', async t => {
    const anonymized = { ...ana, registration: 'ANON-1', name: 'Aluno anonimizado #1', birth_date: null, address: null, contact: null, email: null, active: false, anonymized_at: '2026-11-29T10:00:00Z' };
    const calls = installFakeDb(t, db({ anonymized }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1/anonymize`, { method: 'POST', headers: authHeader({ sub: 1 }) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ...anonymized, guardians: [] });
    const sql = calls.map(call => call.sql);
    assert.equal(sql[0], 'BEGIN');
    assert.ok(sql.some(text => /WHERE id = \$1 AND anonymized_at IS NULL/.test(text)));
    assert.ok(sql.includes('DELETE FROM student_guardians WHERE student_id=$1'));
    assert.ok(sql.includes('DELETE FROM student_documents WHERE student_id=$1'));
    assert.deepEqual(accessLogInserts(calls).map(entry => entry.action), ['anonymize']);
    const events = outboxEvents(calls);
    assert.deepEqual(events.map(event => event.type), ['student.anonymized']);
    assert.deepEqual(events[0].data, { studentId: 1 });
    assert.equal(sql.at(-1), 'COMMIT');
});

test('anonymize returns 404 for unknown student and 409 when already anonymized', async t => {
    installFakeDb(t, db({ student: null }));
    const url = await startServer(t);
    assert.equal((await fetch(`${url}/students/9/anonymize`, { method: 'POST', headers: authHeader() })).status, 404);
});

test('anonymize twice returns 409', async t => {
    installFakeDb(t, db({ student: { ...ana, anonymized_at: '2026-11-29T10:00:00Z' } }));
    const url = await startServer(t);
    assert.equal((await fetch(`${url}/students/1/anonymize`, { method: 'POST', headers: authHeader() })).status, 409);
});

test('an anonymized student cannot get personal data back (update, guardian or document)', async t => {
    installFakeDb(t, db({ student: { ...ana, anonymized_at: '2026-11-29T10:00:00Z' } }));
    const url = await startServer(t);
    const headers = { ...authHeader(), 'Content-Type': 'application/json' };
    const update = await fetch(`${url}/students/1`, { method: 'PUT', headers, body: JSON.stringify({ address: 'Rua B' }) });
    assert.equal(update.status, 409);
    const guardianResponse = await fetch(`${url}/students/1/guardians`, { method: 'POST', headers, body: JSON.stringify({ name: 'Mãe', email: 'mae@escola.com' }) });
    assert.equal(guardianResponse.status, 409);
    const form = new FormData();
    form.append('kind', 'rg');
    form.append('file', new Blob([Buffer.from('%PDF-1.4\n')], { type: 'application/pdf' }), 'rg.pdf');
    const documentResponse = await fetch(`${url}/students/1/documents`, { method: 'POST', headers: authHeader(), body: form });
    assert.equal(documentResponse.status, 409);
});
