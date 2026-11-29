// Testes unitários do CSV (escape e fórmulas), datas e Content-Disposition.
const assert = require('node:assert/strict');
const test = require('node:test');
const { escapeCell, buildCsv } = require('../src/utils/csv');
const { formatDateBR, contentDisposition } = require('../src/utils/format');
const { buildStudentsPdf } = require('../src/utils/students-pdf');

test('escapeCell quotes separators, quotes and line breaks', () => {
    assert.equal(escapeCell('simples'), 'simples');
    assert.equal(escapeCell('a;b'), '"a;b"');
    assert.equal(escapeCell('diz "oi"'), '"diz ""oi"""');
    assert.equal(escapeCell('linha1\nlinha2'), '"linha1\nlinha2"');
    assert.equal(escapeCell(null), '');
    assert.equal(escapeCell(undefined), '');
    assert.equal(escapeCell(42), '42');
});

test('escapeCell neutralizes spreadsheet formulas', () => {
    assert.equal(escapeCell('=1+1'), "'=1+1");
    assert.equal(escapeCell('+5511999'), "'+5511999");
    assert.equal(escapeCell('-2'), "'-2");
    assert.equal(escapeCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(escapeCell('=HYPERLINK("x";"y")'), '"\'=HYPERLINK(""x"";""y"")"');
    assert.equal(escapeCell('a=b'), 'a=b');
});

test('buildCsv starts with BOM and uses ; and CRLF', () => {
    const csv = buildCsv(['Nome', 'Turma'], [['Ana', '1A'], ['João; Silva', '=cmd']]);
    assert.ok(csv.startsWith('﻿'));
    assert.equal(csv, '﻿Nome;Turma\r\nAna;1A\r\n"João; Silva";\'=cmd\r\n');
});

test('formatDateBR handles pg DATE values and strings', () => {
    assert.equal(formatDateBR(new Date(2010, 4, 3)), '03/05/2010');
    assert.equal(formatDateBR('2010-05-03'), '03/05/2010');
    assert.equal(formatDateBR(null), '');
});

test('contentDisposition sends ASCII fallback and RFC 5987 filename', () => {
    const header = contentDisposition('certidão (1).pdf');
    assert.equal(header, 'attachment; filename="certidao (1).pdf"; filename*=UTF-8\'\'certid%C3%A3o%20%281%29.pdf');
    assert.match(contentDisposition('a"b.pdf'), /filename="a_b\.pdf"/);
});

test('buildStudentsPdf generates a multi-page PDF', async () => {
    const students = Array.from({ length: 120 }, (_, i) => ({
        registration: `R${i}`, name: `Aluno ${i} com nome um pouco maior`, birth_date: new Date(2012, 0, 15),
        class_name: '5A', contact: '(11) 99999-0000', email: `aluno${i}@escola.com`
    }));
    const pdf = await buildStudentsPdf(students);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g) || [];
    assert.ok(pages.length > 1, `esperava várias páginas, obteve ${pages.length}`);
});
