// Adaptador HTTP dos documentos de alunos (upload multipart e download binário).
const documentsService = require('../services/documents.service');
const { contentDisposition } = require('../utils/format');

async function list(req, res) {
    res.json(await documentsService.listDocuments(req.params.id));
}

async function upload(req, res) {
    const document = await documentsService.uploadDocument(req.params.id, {
        file: req.file,
        kind: req.body?.kind,
        user: req.user
    });
    res.status(201).json(document);
}

async function download(req, res) {
    const document = await documentsService.getDocumentContent(req.params.id, req.params.docId, req.user);
    res.set({
        'Content-Type': document.mime_type,
        'Content-Length': String(document.content.length),
        'Content-Disposition': contentDisposition(document.original_name),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store'
    });
    res.end(document.content);
}

async function remove(req, res) {
    await documentsService.deleteDocument(req.params.id, req.params.docId, req.user);
    res.status(204).end();
}

module.exports = { list, upload, download, remove };
