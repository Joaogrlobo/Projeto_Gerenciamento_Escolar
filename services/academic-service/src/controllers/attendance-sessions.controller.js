// Adaptadores HTTP da chamada por QR Code.
const service = require('../services/attendance-sessions.service');

async function create(req, res) {
    res.status(201).json(await service.create(req.body || {}, req.user, req.headers.authorization));
}

async function get(req, res) {
    res.json(await service.get(req.params.id));
}

async function close(req, res) {
    res.json(await service.close(req.params.id, req.body || {}));
}

async function checkin(req, res) {
    res.json(await service.checkin(req.body || {}, req));
}

module.exports = { create, get, close, checkin };
