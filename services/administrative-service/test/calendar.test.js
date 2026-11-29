// Testes do calendário escolar: validação, resumo de dias letivos, rotas e feriados idempotentes.
process.env.JWT_SECRET = 'administrative-service-test-secret';

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const calendar = require('../src/services/calendar.service');
const repository = require('../src/repositories/calendar.repository');
const { BadRequestError } = require('../src/errors/AppError');

const valid = { title: 'Prova bimestral', type: 'exam', start_date: '2026-04-10' };
const tokenFor = role => `Bearer ${jwt.sign({ sub: 1, role }, process.env.JWT_SECRET)}`;

async function listen(t) {
    const server = app.listen(0);
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
}

test('defaults end_date and school_year from start_date', () => {
    const item = calendar.validateCalendarEvent(valid);
    assert.equal(item.end_date, '2026-04-10');
    assert.equal(item.school_year, 2026);
    assert.equal(item.class_id, null);
    assert.equal(item.description, null);
});

test('rejects end_date before start_date and unknown types', () => {
    assert.throws(
        () => calendar.validateCalendarEvent({ ...valid, end_date: '2026-04-09' }),
        error => error instanceof BadRequestError && /end_date/.test(error.message)
    );
    assert.throws(
        () => calendar.validateCalendarEvent({ ...valid, type: 'party' }),
        error => error instanceof BadRequestError && /type/.test(error.message)
    );
    assert.throws(
        () => calendar.validateCalendarEvent({ ...valid, start_date: '2026-02-30' }),
        error => error instanceof BadRequestError && /start_date/.test(error.message)
    );
    assert.throws(() => calendar.validateCalendarEvent({ ...valid, class_id: 2147483648 }), BadRequestError);
    assert.throws(() => calendar.parseFilters({ from: '2026-05-01', to: '2026-04-01' }), BadRequestError);
});

test('summary counts weekdays in the term minus holiday and recess days', () => {
    const events = [
        { type: 'term_start', start_date: '2026-03-02', end_date: '2026-03-02' },
        { type: 'term_end', start_date: '2026-03-13', end_date: '2026-03-13' },
        { type: 'holiday', start_date: '2026-03-04', end_date: '2026-03-04' },
        { type: 'holiday', start_date: '2026-03-07', end_date: '2026-03-07' }, // sábado
        { type: 'holiday', start_date: '2026-03-10', end_date: '2026-03-10' },
        { type: 'recess', start_date: '2026-03-09', end_date: '2026-03-15' },
        { type: 'exam', start_date: '2026-03-05', end_date: '2026-03-05' }
    ];
    const summary = calendar.computeSummary(2026, events);
    assert.equal(summary.term_start, '2026-03-02');
    assert.equal(summary.term_end, '2026-03-13');
    assert.equal(summary.assumed_term, false);
    assert.equal(summary.holidays, 2);
    assert.equal(summary.recess_days, 4);
    assert.equal(summary.school_days, 10 - 2 - 4);
    assert.equal(summary.events, 7);
    assert.equal(summary.by_type.exam, 1);
});

test('summary falls back to Feb 1 - Dec 15 when there are no term events', () => {
    const summary = calendar.computeSummary(2026, []);
    assert.equal(summary.assumed_term, true);
    assert.equal(summary.term_start, '2026-02-01');
    assert.equal(summary.term_end, '2026-12-15');
    // 2026-02-02 (seg) a 2026-12-15 (ter): 227 dias úteis.
    assert.equal(summary.school_days, 227);
});

test('every authenticated role can read, only admin and staff can write', async t => {
    const url = await listen(t);
    let filters;
    t.mock.method(repository, 'list', async received => { filters = received; return []; });

    for (const role of ['admin', 'staff', 'teacher', 'student', 'parent']) {
        const response = await fetch(`${url}/calendar?school_year=2026&class_id=3`, {
            headers: { Authorization: tokenFor(role) }
        });
        assert.equal(response.status, 200, role);
    }
    assert.deepEqual(filters, { school_year: 2026, class_id: 3 });

    const summary = await fetch(`${url}/calendar/summary?school_year=2026`, {
        headers: { Authorization: tokenFor('parent') }
    });
    assert.equal(summary.status, 200);
    assert.equal((await summary.json()).school_year, 2026);
    assert.deepEqual(filters, { school_year: 2026, general_only: true });

    const forbidden = await fetch(`${url}/calendar`, {
        method: 'POST',
        headers: { Authorization: tokenFor('teacher'), 'Content-Type': 'application/json' },
        body: JSON.stringify(valid)
    });
    assert.equal(forbidden.status, 403);

    const invalid = await fetch(`${url}/calendar`, {
        method: 'POST',
        headers: { Authorization: tokenFor('staff'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...valid, end_date: '2026-01-01' })
    });
    assert.equal(invalid.status, 400);
    assert.match((await invalid.json()).error, /end_date/);

    const badType = await fetch(`${url}/calendar?type=festa`, { headers: { Authorization: tokenFor('student') } });
    assert.equal(badType.status, 400);
});

function fakeClient() {
    const queries = [];
    const client = {
        queries,
        async query(sql, params) {
            queries.push([sql, params]);
            return { rows: [], rowCount: 0 };
        },
        release() {}
    };
    return client;
}

test('creating an event publishes calendar.updated in the same transaction', async t => {
    const client = fakeClient();
    t.mock.method(pool, 'connect', async () => client);
    t.mock.method(repository, 'create', async item => ({ id: 9, ...item }));
    await calendar.createEvent(valid);
    const sql = client.queries.map(([text]) => text);
    assert.equal(sql[0], 'BEGIN');
    const outbox = client.queries.find(([text]) => /INSERT INTO outbox_events/.test(text));
    assert.equal(outbox[1][1], 'calendar.updated');
    assert.deepEqual(JSON.parse(outbox[1][2]).data, {
        eventId: 9, change: 'created', title: 'Prova bimestral', type: 'exam', start_date: '2026-04-10'
    });
    assert.equal(sql.at(-1), 'COMMIT');
});

test('national holidays are idempotent', async t => {
    const client = fakeClient();
    t.mock.method(pool, 'connect', async () => client);
    const stored = new Map();
    t.mock.method(repository, 'createNational', async item => {
        const key = `${item.start_date}|${item.title}`;
        if (stored.has(key)) return undefined;
        const row = { id: stored.size + 1, ...item, source: 'national' };
        stored.set(key, row);
        return row;
    });
    t.mock.method(repository, 'listNational', async () => [...stored.values()]);

    const first = await calendar.createNationalHolidays({ year: 2026 });
    assert.equal(first.created, 13);
    assert.equal(first.skipped, 0);
    assert.equal(first.events.length, 13);
    const second = await calendar.createNationalHolidays({ year: '2026' });
    assert.equal(second.created, 0);
    assert.equal(second.skipped, 13);
    const outbox = client.queries.filter(([text]) => /INSERT INTO outbox_events/.test(text));
    assert.equal(outbox.length, 1);
    await assert.rejects(calendar.createNationalHolidays({ year: 'abc' }), BadRequestError);
});
