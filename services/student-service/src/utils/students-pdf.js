// Relatório PDF (pdfkit) da relação de alunos em tabela, com quebra de página e cabeçalho repetido.
const PDFDocument = require('pdfkit');
const { formatDateBR, dateTimeBR } = require('./format');

const MARGIN = 36;
const PADDING = 4;
const FONT_SIZE = 9;
const COLUMNS = [
    { header: 'Matrícula', width: 90, value: s => s.registration },
    { header: 'Nome', width: 210, value: s => s.name },
    { header: 'Nascimento', width: 75, value: s => formatDateBR(s.birth_date) },
    { header: 'Turma', width: 95, value: s => s.class_name },
    { header: 'Contato', width: 130, value: s => s.contact },
    { header: 'E-mail', width: 170, value: s => s.email }
];

function rowHeight(doc, cells) {
    const heights = cells.map((text, index) =>
        doc.heightOfString(text || ' ', { width: COLUMNS[index].width - PADDING * 2 }));
    return Math.max(...heights) + PADDING * 2;
}

function drawRow(doc, cells, y, { header = false, shaded = false } = {}) {
    const height = rowHeight(doc, cells);
    let x = MARGIN;
    if (header || shaded) {
        const width = COLUMNS.reduce((sum, column) => sum + column.width, 0);
        doc.save().rect(MARGIN, y, width, height).fill(header ? '#dfe5ec' : '#f5f7f9').restore();
    }
    cells.forEach((text, index) => {
        doc.fillColor('#1f2933').text(text || '', x + PADDING, y + PADDING, {
            width: COLUMNS[index].width - PADDING * 2,
            lineBreak: true
        });
        x += COLUMNS[index].width;
    });
    return height;
}

function drawHeader(doc, y) {
    doc.font('Helvetica-Bold').fontSize(FONT_SIZE);
    const height = drawRow(doc, COLUMNS.map(column => column.header), y, { header: true });
    doc.font('Helvetica').fontSize(FONT_SIZE);
    return y + height;
}

function buildStudentsPdf(students, { generatedAt = new Date() } = {}) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: 'A4',
            layout: 'landscape',
            margin: MARGIN,
            bufferPages: true,
            info: { Title: 'Relação de alunos', Creator: 'SchoolFlow' }
        });
        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        doc.font('Helvetica-Bold').fontSize(16).fillColor('#1f2933').text('Relação de alunos', MARGIN, MARGIN);
        doc.font('Helvetica').fontSize(9).fillColor('#52606d')
            .text(`Gerado em ${dateTimeBR(generatedAt)} - ${students.length} aluno(s)`);
        let y = doc.y + 10;

        const bottom = () => doc.page.height - MARGIN - 14;
        y = drawHeader(doc, y);
        if (!students.length) {
            doc.text('Nenhum aluno encontrado.', MARGIN + PADDING, y + PADDING);
        }
        students.forEach((student, index) => {
            const cells = COLUMNS.map(column => {
                const value = column.value(student);
                return value === null || value === undefined ? '' : String(value);
            });
            if (y + rowHeight(doc, cells) > bottom()) {
                doc.addPage();
                y = drawHeader(doc, MARGIN);
            }
            y += drawRow(doc, cells, y, { shaded: index % 2 === 1 });
        });

        // Rodapé com numeração; margem inferior zerada para não abrir página nova.
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
            doc.switchToPage(i);
            const bottomMargin = doc.page.margins.bottom;
            doc.page.margins.bottom = 0;
            doc.font('Helvetica').fontSize(8).fillColor('#7b8794')
                .text(`Página ${i + 1} de ${range.count}`, MARGIN, doc.page.height - MARGIN, {
                    width: doc.page.width - MARGIN * 2,
                    align: 'right',
                    lineBreak: false
                });
            doc.page.margins.bottom = bottomMargin;
        }
        doc.end();
    });
}

module.exports = { buildStudentsPdf };
