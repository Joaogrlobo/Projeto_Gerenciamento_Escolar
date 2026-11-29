// Validações e cálculos acadêmicos compartilhados (ids, datas, ano letivo, frequência e médias).
const config = require('../config/env');
const { BadRequestError } = require('../errors/AppError');

const MIN_ATTENDANCE = 75;
const MIN_AVERAGE = 6;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validId(value) {
    return /^\d+$/.test(String(value))
        && Number(value) > 0
        && Number(value) <= 2147483647;
}

function validDate(value) {
    if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Data de hoje (AAAA-MM-DD) no fuso da escola, para não virar o dia às 21h no Brasil.
function today() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: config.schoolTimezone }).format(new Date());
}

function currentYear() {
    return Number(today().slice(0, 4));
}

// academic_year=AAAA; ausente devolve o fallback (undefined = sem filtro).
function parseAcademicYear(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    if (!/^\d{4}$/.test(String(value)) || Number(value) < 1900 || Number(value) > 2999) {
        throw new BadRequestError('academic_year inválido');
    }
    return Number(value);
}

function round2(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
}

// Mesma regra do resumo existente: (presenças + atrasos) / (total - justificadas).
function attendancePercentage({ total = 0, present = 0, late = 0, excused = 0 }) {
    const counted = Number(total) - Number(excused);
    return counted > 0 ? round2((Number(present) + Number(late)) * 100 / counted) : 0;
}

function attendanceSummary(row = {}) {
    const summary = {
        total: Number(row.total || 0),
        present: Number(row.present || 0),
        absent: Number(row.absent || 0),
        late: Number(row.late || 0),
        excused: Number(row.excused || 0)
    };
    summary.attendance_percentage = attendancePercentage(summary);
    summary.below_minimum = summary.total - summary.excused > 0
        && summary.attendance_percentage < MIN_ATTENDANCE;
    return summary;
}

function mean(values) {
    const valid = values.filter(value => value !== null && value !== undefined).map(Number);
    return valid.length ? round2(valid.reduce((sum, value) => sum + value, 0) / valid.length) : null;
}

module.exports = {
    MIN_ATTENDANCE,
    MIN_AVERAGE,
    validId,
    validDate,
    today,
    currentYear,
    parseAcademicYear,
    round2,
    attendancePercentage,
    attendanceSummary,
    mean
};
