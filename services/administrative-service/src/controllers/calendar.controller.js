// Controlador HTTP do calendário escolar.
const service = require('../services/calendar.service');

async function list(req, res) {
    res.json(await service.listEvents(req.query));
}

async function get(req, res) {
    res.json(await service.getEvent(req.params.id));
}

async function summary(req, res) {
    res.json(await service.getSummary(req.query));
}

async function create(req, res) {
    res.status(201).json(await service.createEvent(req.body));
}

async function update(req, res) {
    res.json(await service.updateEvent(req.params.id, req.body));
}

async function remove(req, res) {
    await service.deleteEvent(req.params.id);
    res.status(204).end();
}

async function nationalHolidays(req, res) {
    const result = await service.createNationalHolidays(req.body ?? {});
    res.status(result.created > 0 ? 201 : 200).json(result);
}

module.exports = { list, get, summary, create, update, remove, nationalHolidays };
