// Testes da LGPD nas notificações: a anonimização feita no student-service e no user-service chega por evento.
process.env.JWT_SECRET = 'privacy-test-secret';

const assert = require('node:assert/strict');
const test = require('node:test');
const db = require('../src/config/db');
const notificationsRepository = require('../src/repositories/notifications.repository');
const contactsRepository = require('../src/repositories/student-contacts.repository');
const personalRepository = require('../src/repositories/personal-notifications.repository');
const service = require('../src/services/notifications.service');
const { rolesFor } = require('../src/services/audience');

function mockStore(t) {
    const client = { tag: 'tx' };
    t.mock.method(db, 'withTransaction', async operation => operation(client));
    t.mock.method(notificationsRepository, 'insert', async event => ({ event_id: event.eventId, type: event.type, message: event.message, audience: event.audience }));
    return {
        client,
        removeContact: t.mock.method(contactsRepository, 'remove', async () => undefined),
        removePersonal: t.mock.method(personalRepository, 'removeByStudent', async () => undefined),
        redact: t.mock.method(notificationsRepository, 'redactStudent', async () => undefined),
        removeCursor: t.mock.method(notificationsRepository, 'removeCursor', async () => undefined)
    };
}

test('student.anonymized removes the contact copy and personal notifications and redacts the event history', async t => {
    const store = mockStore(t);
    const row = await service.recordEvent({ id: 'anon-1', type: 'student.anonymized', data: { studentId: 10 } });
    assert.equal(row.message, 'Aluno anonimizado (LGPD): #10');
    assert.deepEqual(row.audience, ['admin', 'staff']);
    assert.deepEqual(store.removeContact.mock.calls[0].arguments, [10, store.client]);
    assert.deepEqual(store.removePersonal.mock.calls[0].arguments, [10, store.client]);
    assert.deepEqual(store.redact.mock.calls[0].arguments, [10, 'anon-1', store.client]);
});

test('student.anonymized without a valid id changes nothing', async t => {
    const store = mockStore(t);
    await service.recordEvent({ id: 'anon-2', type: 'student.anonymized', data: { studentId: 'x' } });
    assert.equal(store.removeContact.mock.callCount(), 0);
    assert.equal(store.redact.mock.callCount(), 0);
});

test('user.anonymized drops the notification cursor and is shown only to admin', async t => {
    const store = mockStore(t);
    const row = await service.recordEvent({ id: 'user-anon-1', type: 'user.anonymized', data: { userId: 7, role: 'parent' } });
    assert.equal(row.message, 'Conta excluída a pedido do titular (LGPD): perfil parent');
    assert.deepEqual(rolesFor('user.anonymized'), ['admin']);
    assert.deepEqual(store.removeCursor.mock.calls[0].arguments, [7, store.client]);
});

test('redactStudent rewrites message and payload of every event that names the student except the anonymization itself', async t => {
    const query = t.mock.method(db.pool, 'query', async () => ({ rows: [] }));
    await notificationsRepository.redactStudent(10, 'anon-1');
    const [sql, params] = query.mock.calls[0].arguments;
    assert.match(sql, /UPDATE event_log/);
    assert.match(sql, /payload->>'studentId' = \$1::text OR payload->>'student_id' = \$1::text/);
    assert.match(sql, /jsonb_build_object\('studentId', \$1::integer, 'anonymized', true\)/);
    assert.match(sql, /event_id <> \$2/);
    assert.deepEqual(params, [10, 'anon-1']);
});

test('removeByStudent deletes personal notifications of the student', async t => {
    const query = t.mock.method(db.pool, 'query', async () => ({ rows: [] }));
    await personalRepository.removeByStudent(10);
    assert.deepEqual(query.mock.calls[0].arguments, ['DELETE FROM personal_notifications WHERE student_id = $1', [10]]);
});
