// Geração de CSV (BOM UTF-8, ";", proteção contra fórmulas) e PDF em tabela (pdfkit) para relatórios.
const PDFDocument = require('pdfkit');
const { BadRequestError } = require('../errors/AppError');

const BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;

function parseFormat(value, allowed = ['json', 'csv', 'pdf']) {
    if (value === undefined || value === null || value === '') return 'json';
    const format = String(value).toLowerCase();
    if (!allowed.includes(format)) throw new BadRequestError(`format deve ser ${allowed.join(', ')}`);
    return format;
}

function decimal(value) {
    return Number.isInteger(value) ? String(value) : String(value).replace('.', ',');
}

// Texto que começa com = + - @ vira literal no Excel/LibreOffice (CSV injection).
function neutralize(text) {
    return FORMULA_START.test(text) ? `'${text}` : text;
}

function csvCell(value) {
    if (value === null || value === undefined) return '';
    let text;
    if (typeof value === 'number') text = Number.isFinite(value) ? decimal(value) : '';
    else if (typeof value === 'boolean') text = value ? 'sim' : 'não';
    else if (value instanceof Date) text = value.toISOString();
    else if (Array.isArray(value)) text = neutralize(value.map(item => String(item ?? '')).join(', '));
    else text = neutralize(String(value));
    return /[;"\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvLines(columns, rows) {
    return [
        columns.map(column => csvCell(column.label)).join(';'),
        ...rows.map(row => columns.map(column => csvCell(
            column.value ? column.value(row) : row[column.key]
        )).join(';'))
    ];
}

function toCsv(columns, rows) {
    return BOM + csvLines(columns, rows).join('\r\n') + '\r\n';
}

// Várias tabelas no mesmo arquivo, cada uma precedida pelo título e separada por linha vazia.
function csvSections(sections) {
    const lines = [];
    sections.forEach((section, index) => {
        if (index > 0) lines.push('');
        lines.push(csvCell(section.title));
        lines.push(...csvLines(section.columns, section.rows));
    });
    return BOM + lines.join('\r\n') + '\r\n';
}

function pdfText(value) {
    if (value === null || value === undefined || value === '') return '-';
    if (typeof value === 'number') return Number.isFinite(value) ? decimal(value) : '-';
    if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
    if (Array.isArray(value)) return value.length ? value.join(', ') : '-';
    return String(value);
}

function createPdf({ title, subtitle, landscape = false }) {
    const doc = new PDFDocument({
        size: 'A4',
        layout: landscape ? 'landscape' : 'portrait',
        margin: 36,
        info: { Title: title, Author: 'SchoolFlow' }
    });
    doc.font('Helvetica-Bold').fontSize(16).text(title);
    if (subtitle) doc.font('Helvetica').fontSize(9).fillColor('#555555').text(subtitle);
    doc.fillColor('black').moveDown();
    return doc;
}

function bottomLimit(doc) {
    return doc.page.height - doc.page.margins.bottom;
}

function ensureSpace(doc, height) {
    if (doc.y + height <= bottomLimit(doc)) return false;
    doc.addPage();
    return true;
}

function heading(doc, text, size = 11) {
    ensureSpace(doc, size * 4);
    doc.x = doc.page.margins.left;
    doc.font('Helvetica-Bold').fontSize(size).fillColor('black').text(text);
    doc.moveDown(0.3);
}

function paragraph(doc, text, size = 9) {
    ensureSpace(doc, size * 2);
    doc.x = doc.page.margins.left;
    doc.font('Helvetica').fontSize(size).fillColor('black').text(text);
}

function fit(doc, text, width) {
    if (doc.widthOfString(text) <= width) return text;
    let end = text.length;
    while (end > 0 && doc.widthOfString(`${text.slice(0, end)}…`) > width) end -= 1;
    return `${text.slice(0, end)}…`;
}

// Tabela com cabeçalho repetido a cada quebra de página e células truncadas na largura da coluna.
function drawTable(doc, columns, rows, { fontSize = 8 } = {}) {
    const left = doc.page.margins.left;
    const available = doc.page.width - left - doc.page.margins.right;
    const totalWeight = columns.reduce((sum, column) => sum + (column.width || 1), 0);
    const widths = columns.map(column => available * (column.width || 1) / totalWeight);
    const rowHeight = fontSize + 7;
    const padding = 3;

    function drawRow(values, { bold = false, fill = null } = {}) {
        const y = doc.y;
        if (fill) doc.rect(left, y, available, rowHeight).fill(fill);
        doc.fillColor('black').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
        let x = left;
        values.forEach((value, index) => {
            const width = widths[index] - padding * 2;
            doc.text(fit(doc, pdfText(value), width), x + padding, y + 4, { width, lineBreak: false });
            x += widths[index];
        });
        doc.y = y + rowHeight;
    }

    const header = () => drawRow(columns.map(column => column.label), { bold: true, fill: '#e5e7eb' });
    ensureSpace(doc, rowHeight * 2);
    header();
    rows.forEach((row, index) => {
        if (ensureSpace(doc, rowHeight)) header();
        drawRow(
            columns.map(column => (column.value ? column.value(row) : row[column.key])),
            { fill: index % 2 ? '#f8fafc' : null }
        );
    });
    if (!rows.length) {
        doc.font('Helvetica-Oblique').fontSize(fontSize).text('Nenhum registro.', left, doc.y + 3);
    }
    doc.x = left;
    doc.y += 8;
}

function pdfToBuffer(doc) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
        doc.end();
    });
}

function sendFile(res, { filename, contentType, body }) {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
    res.send(body);
}

function sendCsv(res, filename, content) {
    sendFile(res, { filename, contentType: 'text/csv; charset=utf-8', body: content });
}

async function sendPdf(res, filename, doc) {
    sendFile(res, { filename, contentType: 'application/pdf', body: await pdfToBuffer(doc) });
}

module.exports = {
    parseFormat,
    csvCell,
    toCsv,
    csvSections,
    pdfText,
    createPdf,
    heading,
    paragraph,
    drawTable,
    ensureSpace,
    pdfToBuffer,
    sendCsv,
    sendPdf
};
