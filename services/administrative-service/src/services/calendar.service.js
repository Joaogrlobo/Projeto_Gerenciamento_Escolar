// Regras do calendário escolar: eventos, feriados nacionais e resumo de dias letivos.
const repository = require('../repositories/calendar.repository');
const classesRepository = require('../repositories/classes.repository');
const { BadRequestError, NotFoundError } = require('../errors/AppError');
const { publishEvent } = require('../messaging/publisher');
const { withTransaction } = require('../config/db');
const { nationalHolidays } = require('./holidays');
const { requireDate, requireId, requireObject, requireText } = require('./validation');

const TYPES = ['holiday', 'recess', 'event', 'exam', 'term_start', 'term_end', 'meeting'];
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

function parseYear(value, label) {
    const year = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
    if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
        throw new BadRequestError(`${label} deve ser um inteiro entre ${MIN_YEAR} e ${MAX_YEAR}`);
    }
    return year;
}

function validateType(value) {
    if (!TYPES.includes(value)) throw new BadRequestError(`type deve ser um destes: ${TYPES.join(', ')}`);
    return value;
}

// Valida um evento completo (na atualização, o controller mescla com o registro atual antes).
function validateCalendarEvent(input) {
    requireObject(input);
    const startDate = requireDate(input.start_date, 'start_date');
    const endDate = input.end_date == null || input.end_date === ''
        ? startDate
        : requireDate(input.end_date, 'end_date');
    if (endDate < startDate) throw new BadRequestError('end_date não pode ser anterior a start_date');
    let description = null;
    if (input.description != null && input.description !== '') {
        if (typeof input.description !== 'string' || input.description.length > 2000) {
            throw new BadRequestError('description deve ser um texto de até 2000 caracteres');
        }
        description = input.description.trim() || null;
    }
    return {
        title: requireText(input.title, 'title', 160),
        description,
        type: validateType(input.type),
        start_date: startDate,
        end_date: endDate,
        school_year: input.school_year == null
            ? Number(startDate.slice(0, 4))
            : parseYear(input.school_year, 'school_year'),
        class_id: input.class_id == null ? null : requireId(input.class_id, 'class_id')
    };
}

function parseFilters(query = {}) {
    const filters = {};
    if (query.school_year !== undefined) filters.school_year = parseYear(query.school_year, 'school_year');
    if (query.type !== undefined) filters.type = validateType(query.type);
    if (query.from !== undefined) filters.from = requireDate(query.from, 'from');
    if (query.to !== undefined) filters.to = requireDate(query.to, 'to');
    if (filters.from && filters.to && filters.to < filters.from) {
        throw new BadRequestError('to não pode ser anterior a from');
    }
    if (query.class_id !== undefined) filters.class_id = requireId(query.class_id, 'class_id');
    return filters;
}

async function ensureClass(classId) {
    if (classId != null && !await classesRepository.findById(classId)) {
        throw new NotFoundError('turma não encontrada');
    }
}

const eventData = (event, change) => ({
    eventId: event.id,
    change,
    title: event.title,
    type: event.type,
    start_date: event.start_date
});

async function listEvents(query) {
    return repository.list(parseFilters(query));
}

async function getEvent(idValue) {
    const item = await repository.findById(requireId(idValue));
    if (!item) throw new NotFoundError('evento não encontrado');
    return item;
}

async function createEvent(input, { source } = {}) {
    const item = validateCalendarEvent(input);
    await ensureClass(item.class_id);
    return withTransaction(async client => {
        const created = await repository.create({ ...item, source }, client);
        await publishEvent('calendar.updated', eventData(created, 'created'), client);
        return created;
    });
}

async function updateEvent(idValue, input) {
    const id = requireId(idValue);
    requireObject(input);
    const existing = await repository.findById(id);
    if (!existing) throw new NotFoundError('evento não encontrado');
    const merged = { ...existing, ...input };
    // Sem ano informado, o ano letivo acompanha a nova data de início.
    if (input.school_year === undefined && input.start_date !== undefined) merged.school_year = undefined;
    const item = validateCalendarEvent(merged);
    await ensureClass(item.class_id);
    return withTransaction(async client => {
        const updated = await repository.update(id, item, client);
        if (!updated) throw new NotFoundError('evento não encontrado');
        await publishEvent('calendar.updated', eventData(updated, 'updated'), client);
        return updated;
    });
}

async function deleteEvent(idValue) {
    const id = requireId(idValue);
    await withTransaction(async client => {
        const removed = await repository.remove(id, client);
        if (!removed) throw new NotFoundError('evento não encontrado');
        await publishEvent('calendar.updated', eventData(removed, 'deleted'), client);
    });
}

async function createNationalHolidays(input) {
    requireObject(input);
    const year = parseYear(input.year, 'year');
    return withTransaction(async client => {
        let created = 0;
        for (const holiday of nationalHolidays(year)) {
            if (await repository.createNational(holiday, client)) created += 1;
        }
        const events = await repository.listNational(year, client);
        if (created > 0) {
            // Um único evento resume a carga, em vez de um por feriado.
            await publishEvent('calendar.updated', {
                eventId: null,
                change: 'national_holidays',
                title: `Feriados nacionais de ${year}`,
                type: 'holiday',
                start_date: `${year}-01-01`,
                count: created
            }, client);
        }
        return { year, created, skipped: nationalHolidays(year).length - created, events };
    });
}

const toTime = text => Date.UTC(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)));
const DAY_MS = 86400000;
const isoOf = time => new Date(time).toISOString().slice(0, 10);

function weekdaysBetween(start, end) {
    const days = [];
    for (let time = toTime(start); time <= toTime(end); time += DAY_MS) {
        const weekday = new Date(time).getUTCDay();
        if (weekday >= 1 && weekday <= 5) days.push(isoOf(time));
    }
    return days;
}

// Função pura: calcula o resumo do ano a partir da lista de eventos.
function computeSummary(schoolYear, events) {
    const termStarts = events.filter(event => event.type === 'term_start').map(event => event.start_date).sort();
    const termEnds = events.filter(event => event.type === 'term_end').map(event => event.end_date).sort();
    const assumedTerm = !termStarts.length || !termEnds.length;
    const termStart = termStarts[0] ?? `${schoolYear}-02-01`;
    const termEnd = termEnds.at(-1) ?? `${schoolYear}-12-15`;

    const holidayDays = new Set();
    const recessDays = new Set();
    for (const event of events) {
        if (event.type !== 'holiday' && event.type !== 'recess') continue;
        const from = event.start_date > termStart ? event.start_date : termStart;
        const to = event.end_date < termEnd ? event.end_date : termEnd;
        if (from > to) continue;
        const target = event.type === 'holiday' ? holidayDays : recessDays;
        for (const day of weekdaysBetween(from, to)) target.add(day);
    }
    for (const day of holidayDays) recessDays.delete(day);

    const weekdays = termStart <= termEnd ? weekdaysBetween(termStart, termEnd).length : 0;
    const byType = Object.fromEntries(TYPES.map(type => [type, 0]));
    for (const event of events) byType[event.type] = (byType[event.type] ?? 0) + 1;
    return {
        school_year: schoolYear,
        term_start: termStart,
        term_end: termEnd,
        assumed_term: assumedTerm,
        school_days: Math.max(0, weekdays - holidayDays.size - recessDays.size),
        holidays: holidayDays.size,
        recess_days: recessDays.size,
        events: events.length,
        by_type: byType
    };
}

async function getSummary(query = {}) {
    const schoolYear = query.school_year === undefined
        ? new Date().getFullYear()
        : parseYear(query.school_year, 'school_year');
    const filters = { school_year: schoolYear };
    if (query.class_id !== undefined) filters.class_id = requireId(query.class_id, 'class_id');
    else filters.general_only = true;
    return computeSummary(schoolYear, await repository.list(filters));
}

module.exports = {
    TYPES,
    validateCalendarEvent,
    parseFilters,
    listEvents,
    getEvent,
    createEvent,
    updateEvent,
    deleteEvent,
    createNationalHolidays,
    computeSummary,
    getSummary
};
