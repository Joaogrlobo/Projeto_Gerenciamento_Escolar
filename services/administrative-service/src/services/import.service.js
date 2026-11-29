// Importação de Disciplinas, Turmas, Horários e Calendário a partir de planilha .xlsx.
const subjectsService = require('./subjects.service');
const classesService = require('./classes.service');
const allocationsService = require('./allocations.service');
const calendarService = require('./calendar.service');
const teachersService = require('./teachers.service');
const subjectsRepository = require('../repositories/subjects.repository');
const classesRepository = require('../repositories/classes.repository');
const allocationsRepository = require('../repositories/allocations.repository');
const calendarRepository = require('../repositories/calendar.repository');
const { AppError, BadRequestError, ConflictError, NotFoundError } = require('../errors/AppError');
const { MAX_ID, requireId } = require('./validation');
const {
    SHEETS,
    parseText,
    parseInteger,
    parseDate,
    parseTime,
    parseShift,
    parseWeekday,
    parseCalendarType,
    readWorkbook
} = require('./spreadsheet');

const MAX_ROWS = 2000;
// Id provisório para turma/disciplina que só existirá depois da importação (apenas na simulação).
const PENDING_ID = MAX_ID;
const ORDER = ['subjects', 'classes', 'allocations', 'calendar'];

// Traduz os nomes de campo da API para os nomes de coluna da planilha nas mensagens de erro.
const LABELS = {
    subjects: { name: 'nome', workload_hours: 'carga_horaria' },
    classes: { name: 'nome', school_year: 'ano_letivo', shift: 'turno', capacity: 'capacidade' },
    allocations: {
        class_id: 'turma', subject_id: 'disciplina', teacher_id: 'professor_id', weekday: 'dia_semana',
        start_time: 'inicio', end_time: 'fim', room: 'sala'
    },
    calendar: {
        title: 'titulo', type: 'tipo', start_date: 'data_inicio', end_date: 'data_fim',
        description: 'descricao', school_year: 'ano_letivo'
    }
};

function translate(entity, message) {
    const labels = LABELS[entity];
    return message.replace(/\b[a-z]+(?:_[a-z]+)*\b/g, word => labels[word] ?? word);
}

const lower = text => text.toLocaleLowerCase('pt-BR');
const optional = value => value === null || value === undefined;

function createContext({ dryRun, authorization }) {
    const summary = Object.fromEntries(ORDER.map(entity => [entity, { created: 0, skipped: 0, errors: 0, valid: 0 }]));
    return {
        dryRun,
        authorization,
        summary,
        rows: [],
        subjects: new Map(),
        classes: new Map(),
        allocations: [],
        calendar: new Set(),
        teachers: null
    };
}

function record(ctx, entity, sheet, row, status, message) {
    const key = status === 'error' ? 'errors' : status;
    ctx.summary[entity][key] += 1;
    ctx.rows.push({ sheet, row, status, message });
}

async function processRow(ctx, entity, sheet, row, handler) {
    try {
        const { status, message } = await handler();
        record(ctx, entity, sheet, row, status, message);
    } catch (error) {
        if (error?.code === '23505') {
            record(ctx, entity, sheet, row, 'skipped', 'registro já existe');
        } else if (error instanceof AppError) {
            record(ctx, entity, sheet, row, 'error', translate(entity, error.message));
        } else {
            console.error('Falha ao importar linha:', error);
            record(ctx, entity, sheet, row, 'error', 'erro inesperado ao processar a linha');
        }
    }
}

function missingColumns(entity, headers) {
    const missing = SHEETS[entity].required.filter(column => !headers.includes(column));
    if (entity === 'allocations' && !headers.includes('professor_id') && !headers.includes('professor_email')) {
        missing.push('professor_id ou professor_email');
    }
    return missing;
}

// ---- Disciplinas ----------------------------------------------------------------

async function importSubject(ctx, values) {
    const name = parseText(values.nome, 'nome', 120);
    const input = subjectsService.validateSubject({
        name,
        workload_hours: parseInteger(values.carga_horaria, 'carga_horaria')
    });
    const key = lower(input.name);
    if (ctx.subjects.has(key)) return { status: 'skipped', message: 'disciplina repetida na planilha' };
    const existing = await subjectsRepository.findByName(input.name);
    if (existing) {
        ctx.subjects.set(key, existing.id);
        return { status: 'skipped', message: `disciplina já cadastrada (id ${existing.id})` };
    }
    if (ctx.dryRun) {
        ctx.subjects.set(key, null);
        return { status: 'valid', message: 'disciplina será criada' };
    }
    const created = await subjectsService.createSubject(input);
    ctx.subjects.set(key, created.id);
    return { status: 'created', message: `disciplina criada (id ${created.id})` };
}

// ---- Turmas ---------------------------------------------------------------------

const classKey = (name, year) => `${lower(name)}|${year}`;

async function importClass(ctx, values) {
    const input = classesService.validateClass({
        name: parseText(values.nome, 'nome', 80),
        school_year: parseInteger(values.ano_letivo, 'ano_letivo'),
        shift: parseShift(values.turno),
        capacity: parseInteger(values.capacidade, 'capacidade')
    });
    const key = classKey(input.name, input.school_year);
    if (ctx.classes.has(key)) return { status: 'skipped', message: 'turma repetida na planilha' };
    const existing = await classesRepository.findByNameAndYear(input.name, input.school_year);
    if (existing) {
        ctx.classes.set(key, existing.id);
        return { status: 'skipped', message: `turma já cadastrada (id ${existing.id})` };
    }
    if (ctx.dryRun) {
        ctx.classes.set(key, null);
        return { status: 'valid', message: 'turma será criada' };
    }
    const created = await classesService.createClass(input);
    ctx.classes.set(key, created.id);
    return { status: 'created', message: `turma criada (id ${created.id})` };
}

// ---- Horários -------------------------------------------------------------------

// Devolve { id } da turma; id null significa "será criada por esta planilha" (só na simulação).
async function resolveClass(ctx, name, year) {
    const key = classKey(name, year);
    if (ctx.classes.has(key)) return { id: ctx.classes.get(key), key };
    const existing = await classesRepository.findByNameAndYear(name, year);
    if (!existing) throw new NotFoundError(`turma "${name}" de ${year} não encontrada`);
    ctx.classes.set(key, existing.id);
    return { id: existing.id, key };
}

async function resolveSubject(ctx, name) {
    const key = lower(name);
    if (ctx.subjects.has(key)) return { id: ctx.subjects.get(key), key };
    const existing = await subjectsRepository.findByName(name);
    if (!existing) throw new NotFoundError(`disciplina "${name}" não encontrada`);
    ctx.subjects.set(key, existing.id);
    return { id: existing.id, key };
}

async function resolveTeacher(ctx, values) {
    if (!optional(values.professor_id)) {
        return requireId(parseInteger(values.professor_id, 'professor_id'), 'professor_id');
    }
    if (optional(values.professor_email)) throw new BadRequestError('informe professor_id ou professor_email');
    const email = lower(parseText(values.professor_email, 'professor_email', 160));
    // Uma única consulta ao staff-service por importação (inclusive quando ela falha).
    ctx.teachers ??= teachersService.listTeachers(ctx.authorization);
    const teachers = await ctx.teachers;
    const teacher = teachers.find(item => typeof item.email === 'string' && lower(item.email.trim()) === email);
    if (!teacher) throw new NotFoundError(`professor com e-mail ${email} não encontrado`);
    return requireId(teacher.id, 'professor_id');
}

const overlaps = (left, right) => left.weekday === right.weekday
    && left.start_time < right.end_time && left.end_time > right.start_time;

// Conflitos entre linhas da própria planilha, que ainda não estão no banco durante a simulação.
function checkInFileConflicts(ctx, candidate) {
    for (const accepted of ctx.allocations) {
        if (accepted.school_year !== candidate.school_year || !overlaps(accepted, candidate)) continue;
        if (accepted.teacher_id === candidate.teacher_id) {
            throw new ConflictError(allocationsService.CONFLICT_MESSAGES.teacher);
        }
        if (accepted.class_key === candidate.class_key) {
            throw new ConflictError(allocationsService.CONFLICT_MESSAGES.class);
        }
        if (candidate.room != null && accepted.room === candidate.room) {
            throw new ConflictError(allocationsService.CONFLICT_MESSAGES.room);
        }
    }
}

const sameAllocation = (left, right) => left.class_key === right.class_key
    && left.subject_key === right.subject_key && left.teacher_id === right.teacher_id
    && left.weekday === right.weekday && left.start_time === right.start_time
    && left.end_time === right.end_time && left.room === right.room;

async function importAllocation(ctx, values) {
    const className = parseText(values.turma, 'turma', 80);
    const schoolYear = parseInteger(values.ano_letivo, 'ano_letivo');
    const subjectName = parseText(values.disciplina, 'disciplina', 120);
    const weekday = parseWeekday(values.dia_semana);
    const startTime = parseTime(values.inicio, 'inicio');
    const endTime = parseTime(values.fim, 'fim');
    const room = optional(values.sala) ? null : parseText(values.sala, 'sala', 80);
    const classRef = await resolveClass(ctx, className, schoolYear);
    const subjectRef = await resolveSubject(ctx, subjectName);
    const teacherId = await resolveTeacher(ctx, values);

    const input = {
        class_id: classRef.id ?? PENDING_ID,
        subject_id: subjectRef.id ?? PENDING_ID,
        teacher_id: teacherId,
        weekday,
        start_time: startTime,
        end_time: endTime,
        room
    };
    const item = allocationsService.validateAllocation(input);
    const candidate = { ...item, class_key: classRef.key, subject_key: subjectRef.key, school_year: schoolYear };

    if (ctx.allocations.some(accepted => sameAllocation(accepted, candidate))) {
        return { status: 'skipped', message: 'horário repetido na planilha' };
    }
    if (classRef.id && subjectRef.id && await allocationsRepository.findIdentical(item)) {
        return { status: 'skipped', message: 'horário já cadastrado' };
    }

    if (ctx.dryRun) {
        checkInFileConflicts(ctx, candidate);
        await allocationsService.checkAllocation(input, ctx.authorization, {
            classExists: classRef.id != null,
            subjectExists: subjectRef.id != null,
            schoolYear
        });
        ctx.allocations.push(candidate);
        return { status: 'valid', message: 'horário será criado' };
    }
    // Mesmo caminho de POST /allocations: professor ativo, conflitos sob lock e eventos na outbox.
    const created = await allocationsService.createAllocation(input, ctx.authorization);
    ctx.allocations.push(candidate);
    return { status: 'created', message: `horário criado (id ${created.id})` };
}

// ---- Calendário -----------------------------------------------------------------

async function importCalendarEvent(ctx, values) {
    const startDate = parseDate(values.data_inicio, 'data_inicio');
    const input = calendarService.validateCalendarEvent({
        title: parseText(values.titulo, 'titulo', 160),
        type: parseCalendarType(values.tipo),
        start_date: startDate,
        end_date: optional(values.data_fim) ? startDate : parseDate(values.data_fim, 'data_fim'),
        description: optional(values.descricao) ? null : parseText(values.descricao, 'descricao', 2000),
        school_year: optional(values.ano_letivo) ? undefined : parseInteger(values.ano_letivo, 'ano_letivo')
    });
    const key = `${lower(input.title)}|${input.start_date}`;
    if (ctx.calendar.has(key)) return { status: 'skipped', message: 'evento repetido na planilha' };
    const existing = await calendarRepository.findByTitleAndDate(input.title, input.start_date);
    if (existing) {
        ctx.calendar.add(key);
        return { status: 'skipped', message: `evento já cadastrado (id ${existing.id})` };
    }
    if (ctx.dryRun) {
        ctx.calendar.add(key);
        return { status: 'valid', message: 'evento será criado' };
    }
    const created = await calendarService.createEvent(input, { source: 'import' });
    ctx.calendar.add(key);
    return { status: 'created', message: `evento criado (id ${created.id})` };
}

const HANDLERS = {
    subjects: importSubject,
    classes: importClass,
    allocations: importAllocation,
    calendar: importCalendarEvent
};

function parseDryRun(value) {
    if (value === undefined || value === '') return false;
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    throw new BadRequestError('dry_run deve ser true ou false');
}

async function importWorkbook(buffer, { dryRun = false, authorization } = {}) {
    const sheets = await readWorkbook(buffer);
    const present = ORDER.filter(entity => sheets[entity]);
    if (!present.length) {
        throw new BadRequestError('a planilha não contém nenhuma das abas Turmas, Disciplinas, Horarios ou Calendario');
    }
    const total = present.reduce((sum, entity) => sum + sheets[entity].rows.length, 0);
    if (total > MAX_ROWS) {
        throw new BadRequestError(`a planilha excede o limite de ${MAX_ROWS} linhas de dados (${total})`);
    }

    const ctx = createContext({ dryRun, authorization });
    for (const entity of present) {
        const sheet = sheets[entity];
        const missing = missingColumns(entity, sheet.headers);
        if (missing.length) {
            record(ctx, entity, sheet.name, 1, 'error', `colunas obrigatórias ausentes: ${missing.join(', ')}`);
            continue;
        }
        // Sequencial: cada linha pode depender de uma anterior (turma criada, conflito de horário).
        for (const { row, values } of sheet.rows) {
            await processRow(ctx, entity, sheet.name, row, () => HANDLERS[entity](ctx, values));
        }
    }
    const { subjects, classes, allocations, calendar } = ctx.summary;
    return { dry_run: dryRun, summary: { subjects, classes, allocations, calendar }, rows: ctx.rows };
}

module.exports = { importWorkbook, parseDryRun, MAX_ROWS };
