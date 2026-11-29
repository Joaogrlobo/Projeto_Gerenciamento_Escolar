// Geração de CSV para Excel pt-BR: BOM UTF-8, separador ';' e proteção contra injeção de fórmulas.
const BOM = '\uFEFF';
const SEPARATOR = ';';
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCell(value) {
    if (value === null || value === undefined) return '';
    let text = String(value);
    // Células iniciadas por = + - @ seriam interpretadas como fórmula pela planilha.
    if (FORMULA_PREFIX.test(text)) text = `'${text}`;
    if (/[";\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
}

function buildCsv(headers, rows) {
    const lines = [headers, ...rows].map(row => row.map(escapeCell).join(SEPARATOR));
    return `${BOM}${lines.join('\r\n')}\r\n`;
}

module.exports = { escapeCell, buildCsv };
