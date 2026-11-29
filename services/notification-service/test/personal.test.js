// Testes da projeção de contatos, das notificações pessoais, do e-mail e das rotas /mine.
process.env.JWT_SECRET = 'personal-test-secret';

const assert = require('node:assert/strict');
const net = require('node:net');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const db = require('../src/config/db');
const config = require('../src/config/env');
const notificationsRepository = require('../src/repositories/notifications.repository');
const contactsRepository = require('../src/repositories/student-contacts.repository');
const personalRepository = require('../src/repositories/personal-notifications.repository');
const mailer = require('../src/mail/mailer');
const service = require('../src/services/notifications.service');
const { formatDate, formatNumber } = require('../src/services/personal');
const { rolesFor } = require('../src/services/audience');
const { handleMessage } = require('../src/messaging/consumer');
const app = require('../src/app');

// Banco em memória com as mesmas garantias de unicidade das tabelas reais.
function fakeStore(t, { emailEnabled = true, sendMail } = {}) {
    const store = { events: new Set(), contacts: new Map(), personal: [], emails: [], emailed: [], nextId: 1 };
    const client = { tag: 'tx' };
    t.mock.method(db, 'withTransaction', async operation => operation(client));
    t.mock.method(notificationsRepository, 'insert', async (event, executor) => {
        if (executor !== undefined) assert.equal(executor, client);
        if (store.events.has(event.eventId)) return null;
        store.events.add(event.eventId);
        return { event_id: event.eventId, type: event.type, message: event.message, occurred_at: null, received_at: 'agora', audience: event.audience };
    });
    t.mock.method(contactsRepository, 'upsert', async contact => {
        store.contacts.set(contact.studentId, {
            student_id: contact.studentId,
            name: contact.name,
            registration: contact.registration,
            class_name: contact.className,
            email: contact.email,
            guardian_emails: contact.guardianEmails
        });
    });
    t.mock.method(contactsRepository, 'remove', async studentId => { store.contacts.delete(studentId); });
    t.mock.method(contactsRepository, 'findById', async studentId => store.contacts.get(studentId) || null);
    t.mock.method(personalRepository, 'insertMany', async notification => {
        const created = [];
        for (const recipient of notification.recipients) {
            if (store.personal.some(row => row.event_id === notification.eventId && row.recipient_email === recipient)) continue;
            const row = {
                id: store.nextId++,
                event_id: notification.eventId,
                recipient_email: recipient,
                student_id: notification.studentId,
                type: notification.type,
                title: notification.title,
                message: notification.message,
                created_at: '2026-11-10T12:00:00.000Z'
            };
            store.personal.push(row);
            created.push(row);
        }
        return created;
    });
    t.mock.method(personalRepository, 'markEmailed', async id => { store.emailed.push(id); });
    t.mock.method(mailer, 'isEnabled', () => emailEnabled);
    t.mock.method(mailer, 'sendMail', sendMail || (async mail => { store.emails.push(mail); return true; }));
    return store;
}

const contactsEvent = (overrides = {}) => ({
    id: 'contacts-1',
    type: 'student.contacts_updated',
    occurredAt: '2026-11-01T10:00:00Z',
    data: {
        studentId: 10,
        name: 'Ana Souza',
        registration: '2026001',
        className: '1A',
        email: 'Ana@Escola.com ',
        guardians: [
            { name: 'Mãe', email: 'MAE@familia.com' },
            { name: 'Pai', email: 'pai@familia.com' },
            { name: 'Mãe de novo', email: 'mae@familia.com' }
        ],
        ...overrides
    }
});

const attendanceEvent = (id, status, extra = {}) => ({
    id,
    type: 'attendance.recorded',
    data: { attendanceId: 1, studentId: 10, courseId: 3, attendanceDate: '2026-11-09', date: '2026-11-09', status, ...extra }
});

test('student.contacts_updated is hidden from staff and calendar.updated goes to classroom roles', () => {
    assert.deepEqual(rolesFor('student.contacts_updated'), []);
    assert.deepEqual(rolesFor('calendar.updated'), ['admin', 'staff', 'teacher']);
    assert.deepEqual(rolesFor('student.deleted'), ['admin', 'staff']);
});

test('formats dates as DD/MM/AAAA and numbers with comma decimal', () => {
    assert.equal(formatDate('2026-11-09'), '09/11/2026');
    assert.equal(formatDate('2026-03-05T00:00:00.000Z'), '05/03/2026');
    assert.equal(formatDate('ontem'), null);
    assert.equal(formatNumber(7.5), '7,5');
    assert.equal(formatNumber('8.00'), '8');
    assert.equal(formatNumber(6.256), '6,26');
    assert.equal(formatNumber(null), null);
});

test('contacts_updated upserts the projection with lowercased unique emails and student.deleted removes it', async t => {
    const store = fakeStore(t);
    const result = await service.recordEvent(contactsEvent());
    assert.deepEqual(result.audience, []);
    assert.equal(result.personal, undefined);
    assert.deepEqual(store.contacts.get(10), {
        student_id: 10,
        name: 'Ana Souza',
        registration: '2026001',
        class_name: '1A',
        email: 'ana@escola.com',
        guardian_emails: ['mae@familia.com', 'pai@familia.com']
    });
    assert.equal(contactsRepository.upsert.mock.calls[0].arguments[0].updatedAt, '2026-11-01T10:00:00Z');

    await service.recordEvent({ id: 'deleted-1', type: 'student.deleted', data: { studentId: 10 } });
    assert.equal(store.contacts.has(10), false);
});

test('projection upsert keeps newer data and runs in the given transaction client', async t => {
    const query = t.mock.method(db.pool, 'query', async () => ({ rows: [] }));
    const client = { query: async (...args) => query(...args) };
    await contactsRepository.upsert({
        studentId: 1, name: 'A', registration: 'R', className: 'C', email: null, guardianEmails: [], updatedAt: null
    }, client);
    const [sql, params] = query.mock.calls[0].arguments;
    assert.match(sql, /ON CONFLICT\(student_id\) DO UPDATE/);
    assert.match(sql, /WHERE student_contacts\.updated_at <= EXCLUDED\.updated_at/);
    assert.deepEqual(params, [1, 'A', 'R', 'C', null, [], null]);
});

test('personal insert is idempotent per (event_id, recipient_email)', async t => {
    const query = t.mock.method(db.pool, 'query', async () => ({ rows: [{ id: '5', recipient_email: 'a@b.c' }] }));
    const rows = await personalRepository.insertMany({
        eventId: 'e', recipients: ['a@b.c'], studentId: 1, type: 't', title: 'T', message: 'M'
    });
    const [sql, params] = query.mock.calls[0].arguments;
    assert.match(sql, /unnest\(\$2::text\[\]\)/);
    assert.match(sql, /ON CONFLICT\(event_id, recipient_email\) DO NOTHING/);
    assert.deepEqual(params, ['e', ['a@b.c'], 1, 't', 'T', 'M']);
    assert.equal(rows[0].id, 5);
});

test('absence notifies guardians and the student, by e-mail too', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    const result = await service.recordEvent(attendanceEvent('att-1', 'absent'));

    assert.deepEqual(store.personal.map(row => row.recipient_email).sort(), ['ana@escola.com', 'mae@familia.com', 'pai@familia.com']);
    for (const row of store.personal) {
        assert.equal(row.title, 'Falta registrada');
        assert.equal(row.message, 'Falta registrada para Ana Souza em 09/11/2026.');
        assert.equal(row.student_id, 10);
        assert.equal(row.type, 'attendance.recorded');
    }
    assert.deepEqual(store.emails.map(mail => mail.to).sort(), ['ana@escola.com', 'mae@familia.com', 'pai@familia.com']);
    assert.match(store.emails[0].subject, /Falta registrada/);
    assert.deepEqual(store.emailed.sort(), store.personal.map(row => row.id).sort());

    assert.deepEqual(result.audience, ['admin', 'staff', 'teacher']);
    assert.equal(result.personal.length, 3);
    assert.deepEqual(Object.keys(result.personal[0].notification).sort(), ['created_at', 'id', 'message', 'student_id', 'title', 'type']);
    assert.equal(result.personal[0].recipients.length, 1);
});

test('presence creates no personal notification', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    const result = await service.recordEvent(attendanceEvent('att-2', 'present'));
    assert.equal(store.personal.length, 0);
    assert.equal(store.emails.length, 0);
    assert.equal(result.personal, undefined);
    assert.equal(db.withTransaction.mock.calls.length, 1, 'presence uses the plain insert path');
});

test('late arrival creates "Atraso registrado" with subject', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    await service.recordEvent(attendanceEvent('att-3', 'late', { subject: 'Matemática' }));
    assert.equal(store.personal.length, 3);
    assert.equal(store.personal[0].title, 'Atraso registrado');
    assert.equal(store.personal[0].message, 'Atraso registrado para Ana Souza em 09/11/2026 (Matemática).');
});

test('grade.posted formats subject and value with comma decimal', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    await service.recordEvent({
        id: 'grade-1',
        type: 'grade.posted',
        data: { gradeId: 4, studentId: 10, subject: 'Português', value: 7.5, score: 7.5, weight: 1 }
    });
    assert.equal(store.personal[0].title, 'Nova nota lançada');
    assert.equal(store.personal[0].message, 'Nova nota lançada para Ana Souza em Português: 7,5.');
});

test('average below 6 alerts and average of 6 or more does not', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    await service.recordEvent({ id: 'avg-1', type: 'average.calculated', data: { studentId: 10, subject: 'Física', average: '5.25' } });
    assert.equal(store.personal.length, 3);
    assert.equal(store.personal[0].title, 'Alerta de desempenho');
    assert.equal(store.personal[0].message, 'A média de Ana Souza em Física está em 5,25, abaixo do mínimo de 6,0.');

    await service.recordEvent({ id: 'avg-2', type: 'average.calculated', data: { studentId: 10, subject: 'Física', average: 6 } });
    await service.recordEvent({ id: 'avg-3', type: 'average.calculated', data: { studentId: 10, subject: 'Física', average: 8.5 } });
    assert.equal(store.personal.length, 3);
});

test('enrollment.status_changed notifies with translated status', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    await service.recordEvent({ id: 'enr-1', type: 'enrollment.status_changed', data: { enrollmentId: 2, studentId: 10, courseId: 3, status: 'completed' } });
    assert.equal(store.personal[0].title, 'Matrícula atualizada');
    assert.equal(store.personal[0].message, 'A matrícula de Ana Souza foi atualizada para: concluída.');
});

test('falls back to "aluno #id" when the projection has no name', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent({ name: '' }));
    await service.recordEvent(attendanceEvent('att-4', 'absent'));
    assert.equal(store.personal[0].message, 'Falta registrada para aluno #10 em 09/11/2026.');
});

test('student without contacts gets no personal notification', async t => {
    const store = fakeStore(t);
    const result = await service.recordEvent(attendanceEvent('att-5', 'absent'));
    assert.equal(store.personal.length, 0);
    assert.equal(result.event_id, 'att-5');
    assert.equal(result.personal, undefined);
});

test('redelivery creates no duplicate rows, e-mails or live pushes', async t => {
    const store = fakeStore(t);
    await service.recordEvent(contactsEvent());
    const channel = { acks: 0, ack() { this.acks += 1; }, nack() { throw new Error('nack inesperado'); }, sendToQueue() { throw new Error('retry inesperado'); } };
    const pushed = [];
    const message = { content: Buffer.from(JSON.stringify(attendanceEvent('att-6', 'absent'))) };

    await handleMessage(channel, message, live => pushed.push(live));
    await handleMessage(channel, message, live => pushed.push(live));

    assert.equal(channel.acks, 2);
    assert.equal(store.personal.length, 3);
    assert.equal(store.emails.length, 3);
    assert.equal(pushed.filter(live => live.kind === 'personal').length, 3);
    assert.equal(pushed.filter(live => !live.kind).length, 1);
    const personalLive = pushed.find(live => live.kind === 'personal');
    assert.deepEqual(personalLive.audience, []);
    assert.equal(personalLive.recipients.length, 1);
});

test('database failure while creating personal notifications goes to retry', async t => {
    fakeStore(t);
    t.mock.method(contactsRepository, 'findById', async () => { throw new Error('db down'); });
    const sent = [];
    const channel = { ack() {}, nack() { throw new Error('nack inesperado'); }, sendToQueue: (...args) => sent.push(args) };
    const original = console.error;
    console.error = () => {};
    try {
        await handleMessage(channel, { content: Buffer.from(JSON.stringify(attendanceEvent('att-7', 'absent'))) });
    } finally {
        console.error = original;
    }
    assert.equal(sent.length, 1);
    assert.equal(sent[0][2].headers['x-retry-count'], 1);
});

test('e-mail failure is only logged, without addresses, and leaves emailed_at unset', async t => {
    const store = fakeStore(t, {
        sendMail: async () => { throw Object.assign(new Error('falhou para mae@familia.com'), { code: 'ECONNREFUSED' }); }
    });
    await service.recordEvent(contactsEvent());
    const original = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args);
    let result;
    try {
        result = await service.recordEvent(attendanceEvent('att-8', 'absent'));
    } finally {
        console.error = original;
    }
    assert.equal(store.personal.length, 3);
    assert.equal(result.personal.length, 3);
    assert.equal(store.emailed.length, 0);
    assert.equal(errors.length, 3);
    assert.equal(errors[0][1].code, 'ECONNREFUSED');
    assert.doesNotMatch(JSON.stringify(errors), /@/);
});

test('without SMTP the e-mail is skipped silently', async t => {
    const store = fakeStore(t, { emailEnabled: false });
    await service.recordEvent(contactsEvent());
    await service.recordEvent(attendanceEvent('att-9', 'absent'));
    assert.equal(store.personal.length, 3);
    assert.equal(mailer.sendMail.mock.calls.length, 0);
    assert.equal(store.emailed.length, 0);
});

test('mailer gives up on a silent SMTP server after the timeout', async t => {
    const sockets = [];
    const server = net.createServer(socket => sockets.push(socket));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
        for (const socket of sockets) socket.destroy();
        return new Promise(resolve => server.close(resolve));
    });
    const previous = { ...config.smtp };
    Object.assign(config.smtp, { host: '127.0.0.1', port: server.address().port, timeoutMs: 100 });
    t.after(() => Object.assign(config.smtp, previous));

    const started = Date.now();
    await assert.rejects(mailer.sendMail({ to: 'a@b.c', subject: 's', text: 't' }));
    assert.ok(Date.now() - started < 2000);
});

async function withServer(t) {
    const server = app.listen(0);
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}/notifications`;
}

const bearer = claims => ({
    Authorization: `Bearer ${jwt.sign({ sub: 3, role: 'parent', ...claims }, process.env.JWT_SECRET)}`,
    'Content-Type': 'application/json'
});

test('/mine requires a verified e-mail', async t => {
    const list = t.mock.method(personalRepository, 'listByRecipient', async () => []);
    const url = await withServer(t);
    for (const claims of [{ email: 'mae@familia.com', email_verified: false }, { email_verified: true }, { email: 'mae@familia.com' }]) {
        const response = await fetch(`${url}/mine`, { headers: bearer(claims) });
        assert.equal(response.status, 403);
        assert.deepEqual(await response.json(), { error: 'confirme seu e-mail para acessar os dados do aluno' });
    }
    assert.equal((await fetch(`${url}/mine/unread-count`, { headers: bearer({ email_verified: false }) })).status, 403);
    assert.equal((await fetch(`${url}/mine/read`, { method: 'POST', headers: bearer({ email_verified: false }) })).status, 403);
    assert.equal((await fetch(`${url}/mine`)).status, 401);
    assert.equal(list.mock.calls.length, 0);
});

test('/mine lists by lowercased token e-mail for student and parent', async t => {
    const list = t.mock.method(personalRepository, 'listByRecipient', async () => [{ id: 1, title: 'Falta registrada' }]);
    const url = await withServer(t);
    const response = await fetch(`${url}/mine?limit=5`, { headers: bearer({ role: 'student', email: 'Ana@Escola.com', email_verified: true }) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), [{ id: 1, title: 'Falta registrada' }]);
    assert.deepEqual(list.mock.calls[0].arguments, ['ana@escola.com', 5]);

    assert.equal((await fetch(`${url}/mine?limit=0`, { headers: bearer({ email: 'a@b.c', email_verified: true }) })).status, 400);
});

test('/mine/unread-count and /mine/read use the token e-mail', async t => {
    const count = t.mock.method(personalRepository, 'countUnread', async () => 2);
    const read = t.mock.method(personalRepository, 'markRead', async () => {});
    const url = await withServer(t);
    const headers = bearer({ email: 'mae@familia.com', email_verified: true });

    const counted = await fetch(`${url}/mine/unread-count`, { headers });
    assert.deepEqual(await counted.json(), { count: 2 });
    assert.deepEqual(count.mock.calls[0].arguments, ['mae@familia.com']);

    assert.equal((await fetch(`${url}/mine/read`, { method: 'POST', headers })).status, 204);
    assert.deepEqual(read.mock.calls[0].arguments, ['mae@familia.com']);

    const some = await fetch(`${url}/mine/read`, { method: 'POST', headers, body: JSON.stringify({ ids: [3, '4', 3] }) });
    assert.equal(some.status, 204);
    assert.deepEqual(read.mock.calls[1].arguments, ['mae@familia.com', [3, 4]]);

    const invalid = await fetch(`${url}/mine/read`, { method: 'POST', headers, body: JSON.stringify({ ids: ['x'] }) });
    assert.equal(invalid.status, 400);
    assert.equal(read.mock.calls.length, 2);
});

test('staff routes stay restricted while /mine is open to parents', async t => {
    t.mock.method(personalRepository, 'listByRecipient', async () => []);
    const url = await withServer(t);
    const headers = bearer({ role: 'parent', email: 'mae@familia.com', email_verified: true });
    assert.equal((await fetch(url, { headers })).status, 403);
    assert.equal((await fetch(`${url}/unread-count`, { headers })).status, 403);
    assert.equal((await fetch(`${url}/seen`, { method: 'POST', headers })).status, 403);
    assert.equal((await fetch(`${url}/mine`, { headers })).status, 200);
});
