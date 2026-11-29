// Testes da importação por planilha: normalização de células, simulação e upload HTTP.
process.env.JWT_SECRET = 'administrative-service-test-secret';
process.env.STAFF_SERVICE_URL = 'http://staff-service.test';

const assert = require('node:assert/strict');
const test = require('node:test');
const ExcelJS = require('exceljs');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const spreadsheet = require('../src/services/spreadsheet');
const importService = require('../src/services/import.service');
const subjectsService = require('../src/services/subjects.service');
const classesService = require('../src/services/classes.service');
const allocationsService = require('../src/services/allocations.service');
const calendarService = require('../src/services/calendar.service');
const teachersService = require('../src/services/teachers.service');
const subjectsRepository = require('../src/repositories/subjects.repository');
const classesRepository = require('../src/repositories/classes.repository');
const allocationsRepository = require('../src/repositories/allocations.repository');
const calendarRepository = require('../src/repositories/calendar.repository');
const { BadRequestError } = require('../src/errors/AppError');

const tokenFor = role => `Bearer ${jwt.sign({ sub: 1, role }, process.env.JWT_SECRET)}`;

async function workbookBuffer(sheets) {
    const workbook = new ExcelJS.Workbook();
    for (const [name, rows] of Object.entries(sheets)) {
        const worksheet = workbook.addWorksheet(name);
        for (const row of rows) worksheet.addRow(row);
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
}

// Banco e escrita proibidos: qualquer acesso direto ao pool ou criação falha o teste.
function forbidWrites(t) {
    const fail = name => async () => { throw new Error(`${name} não deveria ser chamado`); };
    t.mock.method(pool, 'connect', fail('pool.connect'));
    t.mock.method(pool, 'query', fail('pool.query'));
    t.mock.method(subjectsService, 'createSubject', fail('createSubject'));
    t.mock.method(classesService, 'createClass', fail('createClass'));
    t.mock.method(allocationsService, 'createAllocation', fail('createAllocation'));
    t.mock.method(calendarService, 'createEvent', fail('createEvent'));
}

function emptyDatabase(t) {
    t.mock.method(subjectsRepository, 'findByName', async () => undefined);
    t.mock.method(subjectsRepository, 'findById', async () => undefined);
    t.mock.method(classesRepository, 'findByNameAndYear', async () => undefined);
    t.mock.method(classesRepository, 'findById', async () => undefined);
    t.mock.method(allocationsRepository, 'findIdentical', async () => undefined);
    t.mock.method(allocationsRepository, 'findScheduleConflict', async () => undefined);
    t.mock.method(allocationsRepository, 'findScheduleConflictInYear', async () => undefined);
    t.mock.method(calendarRepository, 'findByTitleAndDate', async () => undefined);
}

test('headers are normalized ignoring case, accents and spaces', async () => {
    const buffer = await workbookBuffer({
        TURMAS: [['Nome', 'Ano Letivo', 'TURNO', 'Capacidade', 'Observação'], ['6A', 2026, 'Manhã', 30, 'x']],
        'Horários': [['Turma', 'Ano', 'Disciplina', 'Professor E-mail', 'Dia da Semana', 'Início', 'Fim']]
    });
    const sheets = await spreadsheet.readWorkbook(buffer);
    assert.deepEqual(sheets.classes.headers, ['nome', 'ano_letivo', 'turno', 'capacidade', 'observacao']);
    assert.deepEqual(sheets.classes.rows, [{
        row: 2,
        values: { nome: '6A', ano_letivo: 2026, turno: 'Manhã', capacidade: 30, observacao: 'x' }
    }]);
    assert.deepEqual(sheets.allocations.headers,
        ['turma', 'ano_letivo', 'disciplina', 'professor_email', 'dia_semana', 'inicio', 'fim']);
    assert.equal(sheets.allocations.rows.length, 0);
});

test('cell values from rich text, formulas and hyperlinks are flattened', () => {
    assert.equal(spreadsheet.cellToValue({ richText: [{ text: 'Mate' }, { text: 'mática ' }] }), 'Matemática');
    assert.equal(spreadsheet.cellToValue({ formula: 'A1*2', result: 60 }), 60);
    assert.equal(spreadsheet.cellToValue({ sharedFormula: 'A1', result: { richText: [{ text: 'x' }] } }), 'x');
    assert.equal(spreadsheet.cellToValue({ text: 'prof@escola.com', hyperlink: 'mailto:prof@escola.com' }), 'prof@escola.com');
    assert.equal(spreadsheet.cellToValue({ error: '#REF!' }), null);
    assert.equal(spreadsheet.cellToValue('   '), null);
});

test('shift, weekday, time and date parsing accept the spreadsheet formats', () => {
    assert.equal(spreadsheet.parseShift('Manhã'), 'morning');
    assert.equal(spreadsheet.parseShift('manha'), 'morning');
    assert.equal(spreadsheet.parseShift('TARDE'), 'afternoon');
    assert.equal(spreadsheet.parseShift('Noite'), 'evening');
    assert.equal(spreadsheet.parseShift('evening'), 'evening');
    assert.throws(() => spreadsheet.parseShift('madrugada'), BadRequestError);

    assert.equal(spreadsheet.parseWeekday('Segunda-feira'), 1);
    assert.equal(spreadsheet.parseWeekday('terça'), 2);
    assert.equal(spreadsheet.parseWeekday('QUARTA'), 3);
    assert.equal(spreadsheet.parseWeekday('sexta'), 5);
    assert.equal(spreadsheet.parseWeekday(4), 4);
    assert.throws(() => spreadsheet.parseWeekday(6), BadRequestError);
    assert.throws(() => spreadsheet.parseWeekday('sábado'), BadRequestError);

    assert.equal(spreadsheet.parseTime('7:30', 'inicio'), '07:30');
    assert.equal(spreadsheet.parseTime('08h20', 'fim'), '08:20');
    assert.equal(spreadsheet.parseTime(new Date(Date.UTC(1899, 11, 30, 13, 45)), 'inicio'), '13:45');
    assert.equal(spreadsheet.parseTime(0.3125, 'inicio'), '07:30');

    assert.equal(spreadsheet.parseDate('2026-03-01', 'data_inicio'), '2026-03-01');
    assert.equal(spreadsheet.parseDate('1/3/2026', 'data_inicio'), '2026-03-01');
    assert.equal(spreadsheet.parseDate(new Date(Date.UTC(2026, 2, 1)), 'data_inicio'), '2026-03-01');
    assert.equal(spreadsheet.parseDate(46082, 'data_inicio'), '2026-03-01');
    assert.throws(() => spreadsheet.parseDate('31/02/2026', 'data_inicio'), /data_inicio/);
    assert.equal(spreadsheet.parseCalendarType('Feriado'), 'holiday');
    assert.equal(spreadsheet.parseCalendarType('Reunião'), 'meeting');
});

test('dry run validates every sheet, reports row errors and writes nothing', async t => {
    forbidWrites(t);
    emptyDatabase(t);
    const listTeachers = t.mock.method(teachersService, 'listTeachers', async () => [
        { id: 7, type: 'teacher', email: 'Prof.Ana@Escola.com' }
    ]);
    const ensureTeacher = t.mock.method(teachersService, 'ensureTeacher', async id => ({ id, type: 'teacher' }));

    const buffer = await workbookBuffer({
        Disciplinas: [['Nome', 'Carga Horária'], ['Matemática', 80], ['História', 'muitas'], ['matemática', 80]],
        Turmas: [['nome', 'ano_letivo', 'turno', 'capacidade'], ['6A', 2026, 'Manhã', 30], ['6B', 2026, 'madrugada', 30]],
        Horarios: [
            ['turma', 'ano_letivo', 'disciplina', 'professor_email', 'dia_semana', 'inicio', 'fim', 'sala'],
            ['6A', 2026, 'Matemática', 'prof.ana@escola.com', 'Segunda', new Date(Date.UTC(1899, 11, 30, 7, 30)), '08:20', 'Sala 1'],
            ['6A', 2026, 'Matemática', 'PROF.ANA@ESCOLA.COM', 1, '08:00', '09:00', null],
            ['6A', 2026, 'Física', 'prof.ana@escola.com', 'terça', '07:30', '08:20', null],
            ['6A', 2026, 'Matemática', 'outro@escola.com', 'quarta', '07:30', '08:20', null],
            ['6A', 2026, 'Matemática', 'prof.ana@escola.com', 'sábado', '07:30', '08:20', null]
        ],
        Calendario: [
            ['Título', 'Tipo', 'Data Início', 'Data Fim', 'Descrição'],
            ['Início do ano letivo', 'term_start', '02/02/2026', null, null],
            ['Carnaval', 'Feriado', new Date(Date.UTC(2026, 1, 16)), '2026-02-17', 'Ponto facultativo'],
            ['Semana de provas', 'prova', '2026-04-10', '2026-04-01', null]
        ]
    });

    const result = await importService.importWorkbook(buffer, { dryRun: true, authorization: 'Bearer admin' });
    assert.equal(result.dry_run, true);
    assert.deepEqual(result.summary.subjects, { created: 0, skipped: 1, errors: 1, valid: 1 });
    assert.deepEqual(result.summary.classes, { created: 0, skipped: 0, errors: 1, valid: 1 });
    assert.deepEqual(result.summary.allocations, { created: 0, skipped: 0, errors: 4, valid: 1 });
    assert.deepEqual(result.summary.calendar, { created: 0, skipped: 0, errors: 1, valid: 2 });

    const byRow = sheet => Object.fromEntries(result.rows.filter(row => row.sheet === sheet)
        .map(row => [row.row, [row.status, row.message]]));
    const subjects = byRow('Disciplinas');
    assert.equal(subjects[3][0], 'error');
    assert.match(subjects[3][1], /carga_horaria/);
    assert.equal(subjects[4][0], 'skipped');
    assert.match(byRow('Turmas')[3][1], /turno/);

    const allocations = byRow('Horarios');
    assert.equal(allocations[2][0], 'valid');
    assert.match(allocations[3][1], /professor já possui/);
    assert.match(allocations[4][1], /disciplina "Física" não encontrada/);
    assert.match(allocations[5][1], /outro@escola\.com não encontrado/);
    assert.match(allocations[6][1], /dia_semana/);

    const events = byRow('Calendario');
    assert.equal(events[2][0], 'valid');
    assert.equal(events[3][0], 'valid');
    assert.equal(events[4][0], 'error');
    assert.match(events[4][1], /data_fim não pode ser anterior a data_inicio/);

    assert.equal(listTeachers.mock.callCount(), 1);
    assert.equal(listTeachers.mock.calls[0].arguments[0], 'Bearer admin');
    assert.ok(ensureTeacher.mock.calls.every(call => call.arguments[1] === 'Bearer admin'
        && call.arguments[2].requireActive === true));
});

test('write mode reuses the service functions and forwards the authorization', async t => {
    emptyDatabase(t);
    t.mock.method(subjectsRepository, 'findByName', async name => (name === 'Ciências' ? { id: 4 } : undefined));
    t.mock.method(calendarRepository, 'findByTitleAndDate', async () => ({ id: 50 }));
    t.mock.method(subjectsService, 'createSubject', async input => ({ id: 11, ...input }));
    t.mock.method(classesService, 'createClass', async input => ({ id: 21, ...input }));
    const createAllocation = t.mock.method(allocationsService, 'createAllocation', async () => ({ id: 31 }));
    const createEvent = t.mock.method(calendarService, 'createEvent', async () => ({ id: 41 }));

    const buffer = await workbookBuffer({
        Calendario: [['titulo', 'tipo', 'data_inicio'], ['Reunião de pais', 'reuniao', '2026-03-20']],
        Horarios: [
            ['turma', 'ano_letivo', 'disciplina', 'professor_id', 'dia_semana', 'inicio', 'fim'],
            ['7A', 2026, 'Matemática', 9, 'quinta', '10:00', '10:50']
        ],
        Disciplinas: [['nome', 'carga_horaria'], ['Matemática', 80], ['Ciências', 60]],
        Turmas: [['nome', 'ano_letivo', 'turno', 'capacidade'], ['7A', 2026, 'tarde', 35]]
    });
    const result = await importService.importWorkbook(buffer, { authorization: 'Bearer admin' });
    assert.equal(result.dry_run, false);
    assert.deepEqual(result.rows.map(row => [row.sheet, row.status]), [
        ['Disciplinas', 'created'], ['Disciplinas', 'skipped'], ['Turmas', 'created'],
        ['Horarios', 'created'], ['Calendario', 'skipped']
    ]);
    assert.deepEqual(createAllocation.mock.calls[0].arguments, [{
        class_id: 21, subject_id: 11, teacher_id: 9, weekday: 4,
        start_time: '10:00', end_time: '10:50', room: null
    }, 'Bearer admin']);
    assert.equal(createEvent.mock.callCount(), 0);
});

test('sheets without required columns are reported and the row limit is enforced', async t => {
    forbidWrites(t);
    emptyDatabase(t);
    const missing = await importService.importWorkbook(await workbookBuffer({
        Turmas: [['nome', 'capacidade'], ['6A', 30]]
    }), { dryRun: true });
    assert.equal(missing.rows[0].status, 'error');
    assert.match(missing.rows[0].message, /ano_letivo, turno/);

    const rows = [['nome', 'carga_horaria'], ...Array.from({ length: 2001 }, (_, i) => [`D${i}`, 10])];
    await assert.rejects(
        importService.importWorkbook(await workbookBuffer({ Disciplinas: rows }), { dryRun: true }),
        error => error instanceof BadRequestError && /2000/.test(error.message)
    );
    await assert.rejects(
        importService.importWorkbook(await workbookBuffer({ Outra: [['a']] }), { dryRun: true }),
        BadRequestError
    );
});

async function listen(t) {
    const server = app.listen(0);
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
}

function upload(url, { bytes, name = 'dados.xlsx', role = 'admin', query = '?dry_run=true' }) {
    const form = new FormData();
    form.append('file', new Blob([bytes]), name);
    return fetch(`${url}/import${query}`, { method: 'POST', headers: { Authorization: tokenFor(role) }, body: form });
}

test('template is an xlsx with the four sheets, styled header and an example row', async t => {
    const url = await listen(t);
    const forbidden = await fetch(`${url}/import/template`, { headers: { Authorization: tokenFor('staff') } });
    assert.equal(forbidden.status, 403);

    const response = await fetch(`${url}/import/template`, { headers: { Authorization: tokenFor('admin') } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /spreadsheetml/);
    assert.match(response.headers.get('content-disposition'), /attachment; filename="modelo-importacao\.xlsx"/);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ['Turmas', 'Disciplinas', 'Horarios', 'Calendario']);
    const horarios = workbook.getWorksheet('Horarios');
    assert.equal(horarios.getCell('A1').value, 'turma');
    assert.equal(horarios.getCell('A1').font.bold, true);
    assert.equal(horarios.getCell('A2').value, '6º Ano A');
    assert.ok(horarios.getColumn(5).width >= 20);

    // O próprio modelo é aceito pela importação.
    const sheets = await spreadsheet.readWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));
    assert.deepEqual(Object.keys(sheets).sort(), ['allocations', 'calendar', 'classes', 'subjects']);
    assert.ok(Object.values(sheets).every(sheet => sheet.rows.length === 1));
});

test('upload rejects non-xlsx files, oversized files and non-admin users', async t => {
    const url = await listen(t);
    const xlsx = await workbookBuffer({ Disciplinas: [['nome', 'carga_horaria']] });

    const wrongName = await upload(url, { bytes: xlsx, name: 'dados.csv' });
    assert.equal(wrongName.status, 400);
    assert.match((await wrongName.json()).error, /\.xlsx/);

    const fakeXlsx = await upload(url, { bytes: Buffer.from('nome;carga\nMat;80') });
    assert.equal(fakeXlsx.status, 400);
    assert.match((await fakeXlsx.json()).error, /não é uma planilha/);

    const tooBig = await upload(url, { bytes: Buffer.alloc(2 * 1024 * 1024 + 10, 0x50) });
    assert.equal(tooBig.status, 413);
    assert.match((await tooBig.json()).error, /2 MB/);

    const teacher = await upload(url, { bytes: xlsx, role: 'teacher' });
    assert.equal(teacher.status, 403);

    const badFlag = await upload(url, { bytes: xlsx, query: '?dry_run=talvez' });
    assert.equal(badFlag.status, 400);

    const noFile = await fetch(`${url}/import`, {
        method: 'POST',
        headers: { Authorization: tokenFor('admin'), 'Content-Type': 'application/json' },
        body: '{}'
    });
    assert.equal(noFile.status, 400);

    const ok = await upload(url, { bytes: xlsx });
    assert.equal(ok.status, 200);
    assert.deepEqual((await ok.json()).summary.subjects, { created: 0, skipped: 0, errors: 0, valid: 0 });
});
