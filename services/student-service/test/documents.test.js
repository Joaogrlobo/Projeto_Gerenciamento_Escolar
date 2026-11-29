// Testes de documentos: assinatura do arquivo, limite de tamanho, download seguro e permissões.
const assert = require('node:assert/strict');
const test = require('node:test');
const { installFakeDb, startServer, authHeader } = require('./fake-db');
const { detectFileType } = require('../src/services/documents.service');

const PDF = Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'latin1');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function documentsDb({ found = true, document } = {}) {
    return (sql, params) => {
        if (/FROM students WHERE id=\$1/.test(sql)) return { rows: found ? [{ id: Number(params[0]), name: 'Ana' }] : [] };
        if (/INSERT INTO student_documents/.test(sql)) {
            const [student_id, kind, original_name, mime_type, size_bytes, , uploaded_by] = params;
            return { rows: [{ id: 10, student_id, kind, original_name, mime_type, size_bytes, uploaded_by }] };
        }
        if (/^DELETE FROM student_documents/.test(sql)) return { rows: [], rowCount: 1 };
        if (/FROM student_documents WHERE id=\$1/.test(sql)) return { rows: document ? [document] : [] };
        return undefined;
    };
}

function upload(url, { content, filename = 'arquivo.pdf', type = 'application/pdf', kind = 'rg', role = 'staff' }) {
    const form = new FormData();
    if (kind !== null) form.append('kind', kind);
    if (content) form.append('file', new Blob([content], { type }), filename);
    return fetch(`${url}/students/1/documents`, { method: 'POST', headers: authHeader({ role, sub: 7 }), body: form });
}

test('detectFileType uses magic bytes', () => {
    assert.equal(detectFileType(PDF).mime, 'application/pdf');
    assert.equal(detectFileType(PNG).mime, 'image/png');
    assert.equal(detectFileType(JPEG).mime, 'image/jpeg');
    assert.equal(detectFileType(Buffer.from('<html>')), null);
    assert.equal(detectFileType(Buffer.alloc(0)), null);
});

test('upload accepts a tiny PDF and stores detected mime, size and uploader', async t => {
    const calls = installFakeDb(t, documentsDb());
    const url = await startServer(t);
    const response = await upload(url, { content: PDF, filename: 'certidão.pdf', type: 'text/plain', kind: 'certidao_nascimento' });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.mime_type, 'application/pdf');
    assert.equal(body.original_name, 'certidão.pdf');
    assert.equal(body.size_bytes, PDF.length);
    assert.equal(body.uploaded_by, 7);
    assert.equal(body.content, undefined);
    const insert = calls.find(call => /INSERT INTO student_documents/.test(call.sql));
    assert.ok(Buffer.isBuffer(insert.params[5]));
    assert.ok(insert.params[5].equals(PDF));
});

test('upload accepts a PNG', async t => {
    installFakeDb(t, documentsDb());
    const url = await startServer(t);
    const response = await upload(url, { content: PNG, filename: 'foto.png', type: 'image/png', kind: 'foto' });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).mime_type, 'image/png');
});

test('upload rejects content whose signature is not PDF/PNG/JPEG', async t => {
    const calls = installFakeDb(t, documentsDb());
    const url = await startServer(t);
    const response = await upload(url, { content: Buffer.from('<script>alert(1)</script>'), filename: 'x.pdf' });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /PDF, PNG ou JPEG/);
    assert.equal(calls.length, 0);
});

test('upload validates kind and file presence', async t => {
    installFakeDb(t, documentsDb());
    const url = await startServer(t);
    assert.equal((await upload(url, { content: PDF, kind: 'passaporte' })).status, 400);
    assert.equal((await upload(url, { content: PDF, kind: null })).status, 400);
    assert.equal((await upload(url, { content: null })).status, 400);
});

test('upload over 5 MB is rejected with 413', async t => {
    const calls = installFakeDb(t, documentsDb());
    const url = await startServer(t);
    const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);
    const response = await upload(url, { content: big });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'arquivo excede o limite de 5 MB' });
    assert.equal(calls.length, 0);
});

test('upload with unexpected file field returns 400', async t => {
    installFakeDb(t, documentsDb());
    const url = await startServer(t);
    const form = new FormData();
    form.append('kind', 'rg');
    form.append('outro', new Blob([PDF]), 'a.pdf');
    const response = await fetch(`${url}/students/1/documents`, { method: 'POST', headers: authHeader(), body: form });
    assert.equal(response.status, 400);
});

test('upload to unknown student returns 404', async t => {
    installFakeDb(t, documentsDb({ found: false }));
    const url = await startServer(t);
    assert.equal((await upload(url, { content: PDF })).status, 404);
});

test('download sends content with safe headers', async t => {
    installFakeDb(t, documentsDb({
        document: { id: 10, student_id: 1, mime_type: 'image/png', original_name: 'foto ção.png', content: PNG }
    }));
    const url = await startServer(t);
    const response = await fetch(`${url}/students/1/documents/10/download`, { headers: authHeader() });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('content-disposition'),
        'attachment; filename="foto cao.png"; filename*=UTF-8\'\'foto%20%C3%A7%C3%A3o.png');
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(PNG));
});

test('download of missing document returns 404 and delete returns 204', async t => {
    installFakeDb(t, documentsDb());
    const url = await startServer(t);
    assert.equal((await fetch(`${url}/students/1/documents/10/download`, { headers: authHeader() })).status, 404);
    assert.equal((await fetch(`${url}/students/1/documents/10`, { method: 'DELETE', headers: authHeader() })).status, 204);
    assert.equal((await fetch(`${url}/students/1/documents/x`, { method: 'DELETE', headers: authHeader() })).status, 400);
});

test('teacher cannot access documents', async t => {
    installFakeDb(t, documentsDb());
    const url = await startServer(t);
    assert.equal((await fetch(`${url}/students/1/documents`, { headers: authHeader({ role: 'teacher' }) })).status, 403);
    assert.equal((await upload(url, { content: PDF, role: 'teacher' })).status, 403);
});
