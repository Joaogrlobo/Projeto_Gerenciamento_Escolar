// Testes da chamada por QR Code: sessão, check-in, fechamento e ordem das rotas.
process.env.JWT_SECRET = 'test';
process.env.STUDENT_SERVICE_URL = 'http://student.test';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { pool } = require('../src/config/db');
const dependencies = require('../src/clients/dependencies.client');
const repository = require('../src/repositories/attendance-sessions.repository');
const sessions = require('../src/services/attendance-sessions.service');
const app = require('../src/app');

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const TOKEN = crypto.randomBytes(32).toString('base64url');
const OPEN_SESSION = {
    id: 4, course_id: 10, attendance_date: '2026-03-03', subject: 'Matemática', status: 'open'
};

function studentRequest() {
    return {
        user: { sub: 3, role: 'student', email: 'aluno@escola.com', email_verified: true },
        headers: { authorization: 'Bearer aluno' }
    };
}

function fakeClient(handler = () => ({ rows: [], rowCount: 0 })) {
    const queries = [];
    return {
        queries,
        async query(sql, params) {
            queries.push([sql, params]);
            return handler(sql, params) || { rows: [], rowCount: 0 };
        },
        release() {}
    };
}

const sqlOf = client => client.queries.map(([sql]) => sql);
const indexOf = (client, pattern) => sqlOf(client).findIndex(sql => pattern.test(sql));
const outboxEvents = client => client.queries
    .filter(([sql]) => /INSERT INTO outbox_events/.test(sql))
    .map(([, params]) => JSON.parse(params[2]));

test('creating a session returns the token once and stores only its sha256', async t => {
    t.mock.method(dependencies, 'getCourse', async () => ({ id: 10 }));
    const create = t.mock.method(repository, 'create', async session => ({
        id: 1, course_id: session.course_id, attendance_date: session.attendance_date,
        subject: session.subject, expires_at: '2026-03-03T12:15:00.000Z', status: 'open'
    }));
    const result = await sessions.create(
        { course_id: '10', date: '2026-03-03', subject: ' Matemática ' },
        { sub: 2, role: 'teacher' },
        'Bearer prof'
    );
    assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
    const [stored] = create.mock.calls[0].arguments;
    assert.equal(stored.token_hash, sha256(result.token));
    assert.equal(Object.values(stored).includes(result.token), false, 'token puro não vai ao banco');
    assert.equal(stored.ttl_minutes, 15);
    assert.equal(stored.created_by, 2);
    assert.deepEqual(Object.keys(result).sort(), ['attendance_date', 'course_id', 'expires_at', 'id', 'subject', 'token']);
    assert.equal(result.subject, 'Matemática');
});

test('session creation validates course, date and ttl', async t => {
    t.mock.method(dependencies, 'getCourse', async () => ({ id: 10 }));
    const create = t.mock.method(repository, 'create', async () => ({}));
    for (const input of [
        { course_id: 0 },
        { course_id: 10, date: '2026-02-30' },
        { course_id: 10, ttl_minutes: 0 },
        { course_id: 10, ttl_minutes: 121 },
        { course_id: 10, ttl_minutes: 1.5 }
    ]) {
        await assert.rejects(sessions.create(input, { sub: 1 }, 'B'), { statusCode: 400 });
    }
    assert.equal(create.mock.callCount(), 0);
});

test('check-in rejects unknown, closed and expired tokens', async t => {
    const mine = t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 1 }]);
    const lookup = t.mock.method(repository, 'findByTokenHash', async () => null);
    await assert.rejects(sessions.checkin({ token: TOKEN }, studentRequest()), { statusCode: 404 });
    assert.equal(lookup.mock.calls[0].arguments[0], sha256(TOKEN));

    lookup.mock.mockImplementation(async () => ({ ...OPEN_SESSION, status: 'closed' }));
    await assert.rejects(sessions.checkin({ token: TOKEN }, studentRequest()), {
        statusCode: 409, message: 'chamada encerrada'
    });
    lookup.mock.mockImplementation(async () => ({ ...OPEN_SESSION, status: 'expired' }));
    await assert.rejects(sessions.checkin({ token: TOKEN }, studentRequest()), {
        statusCode: 409, message: 'QR Code expirado'
    });
    await assert.rejects(sessions.checkin({ token: 'curto' }, studentRequest()), { statusCode: 400 });
    assert.equal(mine.mock.callCount(), 0);
});

test('check-in rejects a student without active enrollment in the class', async t => {
    const client = fakeClient();
    t.mock.method(pool, 'connect', async () => client);
    t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 1 }]);
    t.mock.method(repository, 'findByTokenHash', async () => OPEN_SESSION);
    const enrollment = t.mock.method(repository, 'findActiveEnrollment', async () => null);
    await assert.rejects(sessions.checkin({ token: TOKEN }, studentRequest()), { statusCode: 403 });
    assert.deepEqual(enrollment.mock.calls[0].arguments, [10, [1]]);
    assert.equal(indexOf(client, /INSERT INTO academic_attendance/), -1);
    assert.equal(sqlOf(client).at(-1), 'ROLLBACK');
});

test('check-in refuses when the user has no linked student', async t => {
    t.mock.method(dependencies, 'getMyStudents', async () => []);
    t.mock.method(repository, 'findByTokenHash', async () => OPEN_SESSION);
    await assert.rejects(sessions.checkin({ token: TOKEN }, studentRequest()), { statusCode: 403 });
});

test('check-in upserts present and publishes attendance.recorded in the same transaction', async t => {
    const client = fakeClient(sql => (/INSERT INTO academic_attendance/.test(sql)
        ? { rows: [{ id: 30, student_id: 1, course_id: 10, attendance_date: '2026-03-03', status: 'present' }] }
        : null));
    t.mock.method(pool, 'connect', async () => client);
    t.mock.method(dependencies, 'getMyStudents', async () => [{ id: 1 }, { id: 'x' }]);
    const lookup = t.mock.method(repository, 'findByTokenHash', async () => OPEN_SESSION);
    t.mock.method(repository, 'findActiveEnrollment', async () => ({ id: 9, student_id: 1 }));

    const result = await sessions.checkin({ token: TOKEN }, studentRequest());

    assert.deepEqual(result, { student_id: 1, course_id: 10, attendance_date: '2026-03-03', status: 'present' });
    assert.deepEqual(lookup.mock.calls[1].arguments.slice(1), [client, { lock: true }], 'revalida a sessão na transação');
    const upsert = client.queries[indexOf(client, /INSERT INTO academic_attendance/)];
    assert.match(upsert[0], /'present'/);
    assert.match(upsert[0], /ON CONFLICT \(student_id, course_id, attendance_date\)/);
    assert.deepEqual(upsert[1], [1, 10, '2026-03-03']);
    const [event] = outboxEvents(client);
    assert.equal(event.type, 'attendance.recorded');
    assert.equal(event.data.method, 'qr');
    assert.equal(event.data.sessionId, 4);
    assert.equal(event.data.status, 'present');
    assert.equal(event.data.studentId, 1);
    assert.ok(indexOf(client, /INSERT INTO outbox_events/) < indexOf(client, /^COMMIT$/));
    assert.equal(sqlOf(client)[0], 'BEGIN');
});

test('closing with mark_absent marks missing enrolled students absent', async t => {
    const absentRows = [
        { id: 40, student_id: 2, course_id: 10, attendance_date: '2026-03-03', status: 'absent' },
        { id: 41, student_id: 3, course_id: 10, attendance_date: '2026-03-03', status: 'absent' }
    ];
    const client = fakeClient(sql => {
        if (/^\s*UPDATE academic_attendance_sessions/.test(sql)) return { rows: [{ ...OPEN_SESSION, status: 'closed' }] };
        if (/INSERT INTO academic_attendance /.test(sql)) return { rows: absentRows };
        return null;
    });
    t.mock.method(pool, 'connect', async () => client);
    t.mock.method(repository, 'findById', async () => OPEN_SESSION);
    t.mock.method(repository, 'listCheckins', async () => []);
    t.mock.method(repository, 'countActiveEnrolled', async () => 3);

    const result = await sessions.close('4', { mark_absent: true });

    assert.equal(result.marked_absent, 2);
    assert.equal(result.enrolled, 3);
    assert.equal(result.token_hash, undefined);
    assert.ok(indexOf(client, /UPDATE academic_attendance_sessions SET closed_at/) > 0);
    const insert = client.queries[indexOf(client, /INSERT INTO academic_attendance /)];
    assert.match(insert[0], /'absent'/);
    assert.match(insert[0], /e\.status = 'active'/);
    assert.match(insert[0], /DO NOTHING/);
    assert.deepEqual(insert[1], [10, '2026-03-03']);
    const events = outboxEvents(client);
    assert.deepEqual(events.map(event => [event.data.studentId, event.data.status, event.data.method]), [
        [2, 'absent', 'qr'],
        [3, 'absent', 'qr']
    ]);
    assert.equal(sqlOf(client).at(-1), 'COMMIT');
});

test('closing without mark_absent records nothing', async t => {
    const client = fakeClient();
    t.mock.method(pool, 'connect', async () => client);
    t.mock.method(repository, 'findById', async () => OPEN_SESSION);
    t.mock.method(repository, 'listCheckins', async () => []);
    t.mock.method(repository, 'countActiveEnrolled', async () => 0);
    const result = await sessions.close('4', {});
    assert.equal(result.marked_absent, 0);
    assert.equal(indexOf(client, /INSERT INTO/), -1);
    await assert.rejects(sessions.close('4', { mark_absent: 'sim' }), { statusCode: 400 });
});

async function post(t, path, role, body) {
    const server = app.listen(0);
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once('listening', resolve));
    const token = jwt.sign({ sub: 1, role, email: 'x@escola.com', email_verified: true }, 'test');
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
}

test('POST /attendance/checkin is not swallowed by the bulk attendance route', async t => {
    const student = await post(t, '/academic/attendance/checkin', 'student', { token: 'x' });
    assert.deepEqual(student, { status: 400, body: { error: 'token inválido' } });
    const teacher = await post(t, '/attendance/checkin', 'teacher', { token: 'x' });
    assert.equal(teacher.status, 403);
    const bulk = await post(t, '/academic/attendance', 'student', {});
    assert.equal(bulk.status, 403, 'aluno não acessa o lançamento em lote');
    const create = await post(t, '/academic/attendance/sessions', 'student', { course_id: 1 });
    assert.equal(create.status, 403);
});
