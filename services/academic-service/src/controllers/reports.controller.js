// Adaptadores HTTP dos relatórios em JSON, CSV e PDF.
const service = require('../services/reports.service');
const documents = require('../services/report-documents.service');
const exporter = require('../utils/export');
const { today } = require('../utils/academic');

async function respond(res, format, { json, filename, csv, pdf }) {
    if (format === 'csv') return exporter.sendCsv(res, `${filename}.csv`, csv());
    if (format === 'pdf') return exporter.sendPdf(res, `${filename}.pdf`, pdf());
    return res.json(json);
}

async function overview(req, res) {
    const format = exporter.parseFormat(req.query.format);
    const report = await service.overview(req.query, req.headers.authorization);
    return respond(res, format, {
        json: report,
        filename: `relatorio-geral-${report.academic_year}`,
        csv: () => documents.overviewCsv(report),
        pdf: () => documents.overviewPdf(report)
    });
}

async function attendance(req, res) {
    const format = exporter.parseFormat(req.query.format);
    const report = await service.attendance(req.query, req.headers.authorization);
    return respond(res, format, {
        json: report,
        filename: `relatorio-frequencia-${report.filters.academic_year ?? today()}`,
        csv: () => documents.attendanceCsv(report),
        pdf: () => documents.attendancePdf(report)
    });
}

async function teachers(req, res) {
    const format = exporter.parseFormat(req.query.format);
    const report = await service.teachersReport(req.query, req.user, req.headers.authorization);
    return respond(res, format, {
        json: report.items,
        filename: `relatorio-professores-${report.academic_year}`,
        csv: () => documents.teachersCsv(report.items),
        pdf: () => documents.teachersPdf(report.items, report.academic_year)
    });
}

async function teacher(req, res) {
    const format = exporter.parseFormat(req.query.format);
    const report = await service.teacherReport(req.params.teacherId, req.query, req.user, req.headers.authorization);
    return respond(res, format, {
        json: report.item,
        filename: `relatorio-professor-${report.item.teacher_id}-${report.academic_year}`,
        csv: () => documents.teacherCsv(report.item),
        pdf: () => documents.teacherPdf(report.item, report.academic_year)
    });
}

module.exports = { overview, attendance, teachers, teacher };
