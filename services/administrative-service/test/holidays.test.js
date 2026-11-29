// Testes do gerador de feriados nacionais (Páscoa pelo algoritmo de Meeus).
const assert = require('node:assert/strict');
const test = require('node:test');
const { easterDate, nationalHolidays } = require('../src/services/holidays');

const datesOf = (holidays, title) => holidays.filter(item => item.title === title).map(item => item.start_date);

test('easter dates match the Gregorian calendar', () => {
    assert.equal(easterDate(2026), '2026-04-05');
    assert.equal(easterDate(2025), '2025-04-20');
    assert.equal(easterDate(2024), '2024-03-31');
    assert.equal(easterDate(2019), '2019-04-21');
});

test('2026 has 13 national holidays with the movable dates derived from Easter', () => {
    const holidays = nationalHolidays(2026);
    assert.equal(holidays.length, 13);
    assert.deepEqual(datesOf(holidays, 'Carnaval'), ['2026-02-16', '2026-02-17']);
    assert.deepEqual(datesOf(holidays, 'Sexta-feira Santa'), ['2026-04-03']);
    assert.deepEqual(datesOf(holidays, 'Corpus Christi'), ['2026-06-04']);
    assert.deepEqual(datesOf(holidays, 'Tiradentes'), ['2026-04-21']);
    assert.deepEqual(datesOf(holidays, 'Dia Nacional de Zumbi e da Consciência Negra'), ['2026-11-20']);
    assert.ok(holidays.every(item => item.type === 'holiday' && item.school_year === 2026
        && item.start_date === item.end_date));
    const sorted = [...holidays].sort((a, b) => a.start_date.localeCompare(b.start_date));
    assert.deepEqual(holidays, sorted);
});

test('carnaval and corpus christi are marked as ponto facultativo', () => {
    const holidays = nationalHolidays(2025);
    assert.deepEqual(datesOf(holidays, 'Carnaval'), ['2025-03-03', '2025-03-04']);
    assert.deepEqual(datesOf(holidays, 'Sexta-feira Santa'), ['2025-04-18']);
    assert.deepEqual(datesOf(holidays, 'Corpus Christi'), ['2025-06-19']);
    for (const item of holidays.filter(h => ['Carnaval', 'Corpus Christi'].includes(h.title))) {
        assert.equal(item.description, 'Ponto facultativo');
    }
    assert.equal(holidays.find(h => h.title === 'Natal').description, 'Feriado nacional');
});

test('consciência negra only becomes a national holiday from 2024 on', () => {
    assert.equal(nationalHolidays(2023).length, 12);
    assert.equal(nationalHolidays(2024).length, 13);
});
