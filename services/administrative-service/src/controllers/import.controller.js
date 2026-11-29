// Controlador HTTP da importação de planilhas e do modelo .xlsx.
const service = require('../services/import.service');
const { buildTemplate } = require('../services/spreadsheet');

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function template(req, res) {
    const buffer = await buildTemplate();
    res.set({
        'Content-Type': XLSX_TYPE,
        'Content-Disposition': 'attachment; filename="modelo-importacao.xlsx"',
        'Content-Length': buffer.length
    });
    res.send(buffer);
}

async function importFile(req, res) {
    const dryRun = service.parseDryRun(req.query.dry_run);
    res.json(await service.importWorkbook(req.file.buffer, {
        dryRun,
        authorization: req.headers.authorization
    }));
}

module.exports = { template, importFile };
