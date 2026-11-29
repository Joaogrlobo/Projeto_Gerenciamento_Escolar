// Testes dos utilitários de exportação CSV e PDF.
const assert = require('node:assert/strict');
const test = require('node:test');
const exporter = require('../src/utils/export');

test('csvCell quotes separators, quotes and line breaks', () => {
    assert.equal(exporter.csvCell('a;b'), '"a;b"');
    assert.equal(exporter.csvCell('diz "oi"'), '"diz ""oi"""');
    assert.equal(exporter.csvCell('linha 1\nlinha 2'), '"linha 1\nlinha 2"');
    assert.equal(exporter.csvCell(' espaço'), '" espaço"');
    assert.equal(exporter.csvCell('simples'), 'simples');
    assert.equal(exporter.csvCell(null), '');
    assert.equal(exporter.csvCell(undefined), '');
});

test('csvCell neutralizes spreadsheet formulas in text', () => {
    assert.equal(exporter.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(exporter.csvCell('+55 11'), "'+55 11");
    assert.equal(exporter.csvCell('-1+1'), "'-1+1");
    assert.equal(exporter.csvCell('@cmd'), "'@cmd");
    assert.equal(exporter.csvCell('\tx'), "'\tx");
    assert.equal(exporter.csvCell('=HYPERLINK("x";"y")'), '"\'=HYPERLINK(""x"";""y"")"');
    assert.equal(exporter.csvCell(['=1', 'b']), "'=1, b");
});

test('csvCell formats numbers with decimal comma without neutralizing negatives', () => {
    assert.equal(exporter.csvCell(7.25), '7,25');
    assert.equal(exporter.csvCell(10), '10');
    assert.equal(exporter.csvCell(-3.5), '-3,5');
    assert.equal(exporter.csvCell(true), 'sim');
    assert.equal(exporter.csvCell(Number.NaN), '');
});

test('toCsv writes UTF-8 BOM, ";" separator and CRLF lines', () => {
    const csv = exporter.toCsv(
        [{ key: 'name', label: 'Nome' }, { key: 'average', label: 'Média' }, { label: 'Calc', value: row => row.n * 2 }],
        [{ name: 'Ana; Maria', average: 7.5, n: 2 }]
    );
    assert.ok(csv.startsWith('﻿'));
    assert.equal(csv, '﻿Nome;Média;Calc\r\n"Ana; Maria";7,5;4\r\n');
});

test('csvSections separates titled tables with a blank line', () => {
    const csv = exporter.csvSections([
        { title: 'A', columns: [{ key: 'x', label: 'X' }], rows: [{ x: 1 }] },
        { title: 'B', columns: [{ key: 'y', label: 'Y' }], rows: [] }
    ]);
    assert.equal(csv, '﻿A\r\nX\r\n1\r\n\r\nB\r\nY\r\n');
});

test('parseFormat defaults to json and rejects unknown formats', () => {
    assert.equal(exporter.parseFormat(undefined), 'json');
    assert.equal(exporter.parseFormat('CSV'), 'csv');
    assert.throws(() => exporter.parseFormat('xlsx'), { statusCode: 400 });
    assert.throws(() => exporter.parseFormat('csv', ['json', 'pdf']), { statusCode: 400 });
});

test('drawTable breaks pages and produces a valid PDF', async () => {
    const doc = exporter.createPdf({ title: 'Relatório', subtitle: 'teste', landscape: true });
    const rows = Array.from({ length: 150 }, (_, index) => ({ name: `Aluno ${index} com nome bem comprido`, value: index }));
    exporter.drawTable(doc, [{ key: 'name', label: 'Nome', width: 1 }, { key: 'value', label: 'Valor', width: 1 }], rows);
    const buffer = await exporter.pdfToBuffer(doc);
    assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
    const pages = buffer.toString('latin1').match(/\/Type \/Page\b/g) || [];
    assert.ok(pages.length > 1, `esperava mais de uma página, veio ${pages.length}`);
});

test('pdfText renders empty values as dash and decimals with comma', () => {
    assert.equal(exporter.pdfText(null), '-');
    assert.equal(exporter.pdfText(6.5), '6,5');
    assert.equal(exporter.pdfText([]), '-');
    assert.equal(exporter.pdfText(['a', 'b']), 'a, b');
});
