// Gera os feriados nacionais do Brasil de um ano (fixos e móveis a partir da Páscoa).

const pad = value => String(value).padStart(2, '0');
const isoDate = date => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

// Algoritmo anônimo gregoriano (Meeus/Jones/Butcher).
function easterDate(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return isoDate(new Date(Date.UTC(year, month - 1, day)));
}

function addDays(dateText, days) {
    const date = new Date(`${dateText}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return isoDate(date);
}

const FIXED = [
    ['01-01', 'Confraternização Universal'],
    ['04-21', 'Tiradentes'],
    ['05-01', 'Dia do Trabalho'],
    ['09-07', 'Independência do Brasil'],
    ['10-12', 'Nossa Senhora Aparecida'],
    ['11-02', 'Finados'],
    ['11-15', 'Proclamação da República'],
    // Feriado nacional desde a Lei 14.759/2023.
    ['11-20', 'Dia Nacional de Zumbi e da Consciência Negra', 2024],
    ['12-25', 'Natal']
];

const NATIONAL = 'Feriado nacional';
const OPTIONAL = 'Ponto facultativo';

function nationalHolidays(year) {
    const easter = easterDate(year);
    const fixed = FIXED
        .filter(([, , since]) => !since || year >= since)
        .map(([monthDay, title]) => ({ date: `${year}-${monthDay}`, title, description: NATIONAL }));
    const movable = [
        { date: addDays(easter, -48), title: 'Carnaval', description: OPTIONAL },
        { date: addDays(easter, -47), title: 'Carnaval', description: OPTIONAL },
        { date: addDays(easter, -2), title: 'Sexta-feira Santa', description: NATIONAL },
        { date: addDays(easter, 60), title: 'Corpus Christi', description: OPTIONAL }
    ];
    return [...fixed, ...movable]
        .map(holiday => ({
            title: holiday.title,
            description: holiday.description,
            type: 'holiday',
            start_date: holiday.date,
            end_date: holiday.date,
            school_year: year
        }))
        .sort((left, right) => left.start_date.localeCompare(right.start_date));
}

module.exports = { easterDate, nationalHolidays, addDays };
