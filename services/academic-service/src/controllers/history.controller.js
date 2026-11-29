// Adaptador HTTP do histórico escolar (JSON ou PDF).
const service = require('../services/history.service');
const exporter = require('../utils/export');

async function get(req, res) {
    const format = exporter.parseFormat(req.query.format, ['json', 'pdf']);
    const history = await service.getHistory(req, req.params.id);
    if (format === 'pdf') {
        return exporter.sendPdf(res, `historico-escolar-${history.student.id}.pdf`, service.historyPdf(history));
    }
    return res.json(history);
}

module.exports = { get };
