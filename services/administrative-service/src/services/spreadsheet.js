// Leitura, normalização de células e modelo (.xlsx) da importação de planilhas.
const ExcelJS = require('exceljs');
const { BadRequestError } = require('../errors/AppError');
const { isValidDate } = require('./validation');

// Remove acentos, caixa e pontuação: "Ano Letivo" -> "ano_letivo".
function normalizeToken(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

const SHEETS = {
    classes: {
        name: 'Turmas',
        columns: [
            { key: 'nome', width: 22, example: '6º Ano A', note: 'Nome da turma (até 80 caracteres)' },
            { key: 'ano_letivo', width: 12, example: 2026 },
            { key: 'turno', width: 14, example: 'manhã', note: 'manhã, tarde ou noite (ou morning, afternoon, evening)' },
            { key: 'capacidade', width: 12, example: 30 }
        ],
        required: ['nome', 'ano_letivo', 'turno', 'capacidade']
    },
    subjects: {
        name: 'Disciplinas',
        columns: [
            { key: 'nome', width: 28, example: 'Matemática' },
            { key: 'carga_horaria', width: 15, example: 80, note: 'Carga horária em horas (inteiro positivo)' }
        ],
        required: ['nome', 'carga_horaria']
    },
    allocations: {
        name: 'Horarios',
        columns: [
            { key: 'turma', width: 22, example: '6º Ano A' },
            { key: 'ano_letivo', width: 12, example: 2026 },
            { key: 'disciplina', width: 24, example: 'Matemática' },
            { key: 'professor_id', width: 14, example: null, note: 'Informe professor_id OU professor_email' },
            { key: 'professor_email', width: 30, example: 'professor@escola.com' },
            { key: 'dia_semana', width: 14, example: 'segunda', note: '1 a 5 ou segunda, terça, quarta, quinta, sexta' },
            { key: 'inicio', width: 10, example: '07:30', note: 'HH:MM' },
            { key: 'fim', width: 10, example: '08:20', note: 'HH:MM' },
            { key: 'sala', width: 14, example: 'Sala 1' }
        ],
        required: ['turma', 'ano_letivo', 'disciplina', 'dia_semana', 'inicio', 'fim']
    },
    calendar: {
        name: 'Calendario',
        columns: [
            { key: 'titulo', width: 32, example: 'Início do ano letivo' },
            {
                key: 'tipo',
                width: 16,
                example: 'term_start',
                note: 'holiday (feriado), recess (recesso), event (evento), exam (prova), '
                    + 'term_start (início letivo), term_end (fim letivo), meeting (reunião)'
            },
            { key: 'data_inicio', width: 14, example: '2026-02-02', note: 'AAAA-MM-DD, DD/MM/AAAA ou data do Excel' },
            { key: 'data_fim', width: 14, example: '2026-02-02', note: 'Opcional; padrão = data_inicio' },
            { key: 'descricao', width: 40, example: 'Primeiro dia de aula' }
        ],
        required: ['titulo', 'tipo', 'data_inicio']
    }
};

const HEADER_ALIASES = {
    professor_e_mail: 'professor_email',
    email_professor: 'professor_email',
    email_do_professor: 'professor_email',
    e_mail_do_professor: 'professor_email',
    ano: 'ano_letivo',
    carga: 'carga_horaria',
    dia: 'dia_semana',
    dia_da_semana: 'dia_semana',
    hora_inicio: 'inicio',
    horario_inicio: 'inicio',
    hora_fim: 'fim',
    horario_fim: 'fim',
    termino: 'fim',
    data: 'data_inicio',
    descricao_do_evento: 'descricao'
};

const normalizeHeader = value => {
    const token = normalizeToken(cellToValue(value));
    return HEADER_ALIASES[token] ?? token;
};

const SHEET_BY_TOKEN = Object.fromEntries(
    Object.entries(SHEETS).map(([key, sheet]) => [normalizeToken(sheet.name), key])
);

// Converte o valor bruto do exceljs (número, data, rich text, fórmula, hiperlink) em valor simples.
function cellToValue(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value === 'object') {
        if (Array.isArray(value.richText)) return cellToValue(value.richText.map(part => part.text ?? '').join(''));
        if ('formula' in value || 'sharedFormula' in value) return cellToValue(value.result);
        if ('error' in value) return null;
        if ('text' in value) return cellToValue(value.text);
        if ('result' in value) return cellToValue(value.result);
    }
    return null;
}

const pad = number => String(number).padStart(2, '0');
const isoFromUtc = date => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

function parseText(value, column, maxLength) {
    let text = value;
    if (value instanceof Date) text = isoFromUtc(value);
    else if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
    if (typeof text !== 'string' || !text.trim()) throw new BadRequestError(`${column} é obrigatório`);
    if (text.trim().length > maxLength) throw new BadRequestError(`${column} deve ter até ${maxLength} caracteres`);
    return text.trim();
}

function parseInteger(value, column) {
    const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    if (!Number.isInteger(number) || number < 1) throw new BadRequestError(`${column} deve ser um inteiro positivo`);
    return number;
}

const EXCEL_EPOCH_OFFSET = 25569; // dias entre 1899-12-30 e 1970-01-01

function parseDate(value, column) {
    if (value instanceof Date) return isoFromUtc(value);
    if (typeof value === 'number' && value >= 1 && value < 2958466) {
        return isoFromUtc(new Date(Math.round((value - EXCEL_EPOCH_OFFSET) * 86400000)));
    }
    if (typeof value === 'string') {
        if (isValidDate(value)) return value;
        const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (match) {
            const iso = `${match[3]}-${pad(match[2])}-${pad(match[1])}`;
            if (isValidDate(iso)) return iso;
        }
    }
    throw new BadRequestError(`${column} deve ser uma data válida (AAAA-MM-DD, DD/MM/AAAA ou data do Excel)`);
}

function parseTime(value, column) {
    if (value instanceof Date) return `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}`;
    if (typeof value === 'number' && value >= 0 && value < 1) {
        const minutes = Math.round(value * 1440);
        return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    }
    if (typeof value === 'string') {
        const match = value.match(/^(\d{1,2})\s*[:hH]\s*(\d{2})(?::(\d{2}))?$/);
        if (match) return `${pad(match[1])}:${match[2]}${match[3] ? `:${match[3]}` : ''}`;
    }
    throw new BadRequestError(`${column} deve estar no formato HH:MM`);
}

const SHIFTS = {
    manha: 'morning', matutino: 'morning', morning: 'morning',
    tarde: 'afternoon', vespertino: 'afternoon', afternoon: 'afternoon',
    noite: 'evening', noturno: 'evening', evening: 'evening'
};

function parseShift(value, column = 'turno') {
    const shift = SHIFTS[normalizeToken(cellToValue(value))];
    if (!shift) throw new BadRequestError(`${column} deve ser manhã, tarde ou noite`);
    return shift;
}

const WEEKDAYS = {
    segunda: 1, segunda_feira: 1, seg: 1, monday: 1,
    terca: 2, terca_feira: 2, ter: 2, tuesday: 2,
    quarta: 3, quarta_feira: 3, qua: 3, wednesday: 3,
    quinta: 4, quinta_feira: 4, qui: 4, thursday: 4,
    sexta: 5, sexta_feira: 5, sex: 5, friday: 5
};

function parseWeekday(value, column = 'dia_semana') {
    const token = normalizeToken(cellToValue(value));
    const weekday = /^[1-5]$/.test(token) ? Number(token) : WEEKDAYS[token];
    if (!weekday) throw new BadRequestError(`${column} deve ser de 1 a 5 ou segunda a sexta`);
    return weekday;
}

const CALENDAR_TYPES = {
    holiday: 'holiday', feriado: 'holiday',
    recess: 'recess', recesso: 'recess', ferias: 'recess',
    event: 'event', evento: 'event',
    exam: 'exam', prova: 'exam', avaliacao: 'exam', exame: 'exam',
    term_start: 'term_start', inicio_letivo: 'term_start', inicio_do_ano_letivo: 'term_start',
    inicio_das_aulas: 'term_start', inicio_periodo: 'term_start',
    term_end: 'term_end', fim_letivo: 'term_end', fim_do_ano_letivo: 'term_end',
    fim_das_aulas: 'term_end', fim_periodo: 'term_end',
    meeting: 'meeting', reuniao: 'meeting'
};

function parseCalendarType(value, column = 'tipo') {
    const type = CALENDAR_TYPES[normalizeToken(cellToValue(value))];
    if (!type) {
        throw new BadRequestError(`${column} deve ser feriado, recesso, evento, prova, inicio_letivo, fim_letivo ou reuniao`);
    }
    return type;
}

// Lê o arquivo e devolve, por aba reconhecida, os cabeçalhos normalizados e as linhas não vazias.
async function readWorkbook(buffer) {
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer);
    } catch {
        throw new BadRequestError('não foi possível ler a planilha .xlsx');
    }
    const sheets = {};
    for (const worksheet of workbook.worksheets) {
        const key = SHEET_BY_TOKEN[normalizeToken(worksheet.name)];
        if (!key || sheets[key]) continue;
        const headers = new Map();
        worksheet.getRow(1).eachCell({ includeEmpty: false }, (cell, column) => {
            const header = normalizeHeader(cell.value);
            if (header && ![...headers.values()].includes(header)) headers.set(column, header);
        });
        const rows = [];
        worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (rowNumber === 1) return;
            const values = {};
            let filled = false;
            for (const [column, header] of headers) {
                const value = cellToValue(row.getCell(column).value);
                values[header] = value;
                if (value !== null) filled = true;
            }
            if (filled) rows.push({ row: rowNumber, values });
        });
        sheets[key] = { name: worksheet.name, headers: [...headers.values()], rows };
    }
    return sheets;
}

// Monta o modelo com as quatro abas, cabeçalho estilizado e uma linha de exemplo.
async function buildTemplate() {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SchoolFlow';
    workbook.created = new Date();
    for (const sheet of Object.values(SHEETS)) {
        const worksheet = workbook.addWorksheet(sheet.name, { views: [{ state: 'frozen', ySplit: 1 }] });
        worksheet.columns = sheet.columns.map(column => ({ header: column.key, key: column.key, width: column.width }));
        const header = worksheet.getRow(1);
        header.height = 20;
        header.eachCell((cell, index) => {
            const column = sheet.columns[index - 1];
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            cell.border = { bottom: { style: 'thin', color: { argb: 'FF0B2540' } } };
            const required = sheet.required.includes(column.key) ? 'Obrigatório. ' : 'Opcional. ';
            const note = `${required}${column.note ?? ''}`.trim();
            if (note) cell.note = note;
        });
        worksheet.addRow(Object.fromEntries(sheet.columns.map(column => [column.key, column.example])));
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
}

module.exports = {
    SHEETS,
    normalizeToken,
    normalizeHeader,
    cellToValue,
    parseText,
    parseInteger,
    parseDate,
    parseTime,
    parseShift,
    parseWeekday,
    parseCalendarType,
    readWorkbook,
    buildTemplate
};
