// Upload multipart em memória (campo "file", até 5 MB) usado só na rota de documentos.
const multer = require('multer');
const { BadRequestError } = require('../errors/AppError');
const { MAX_DOCUMENT_BYTES } = require('../services/documents.service');

const upload = multer({
    storage: multer.memoryStorage(),
    defParamCharset: 'utf8',
    limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 5, fieldSize: 1024 }
}).single('file');

// Erros do multer seguem para o error handler; falhas de parsing do multipart viram 400.
function uploadDocumentFile(req, res, next) {
    upload(req, res, error => {
        if (!error) return next();
        if (error instanceof multer.MulterError) return next(error);
        next(new BadRequestError('envio de arquivo inválido'));
    });
}

module.exports = { uploadDocumentFile };
