// Upload de planilhas .xlsx em memória (multer), com limite de 2 MB e checagem da assinatura ZIP.
const multer = require('multer');
const { AppError, BadRequestError } = require('../errors/AppError');

const MAX_XLSX_BYTES = 2 * 1024 * 1024;
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_XLSX_BYTES, files: 1, fields: 10, parts: 12 },
    fileFilter(req, file, callback) {
        if (!/\.xlsx$/i.test(file.originalname || '')) {
            return callback(new BadRequestError('envie uma planilha no formato .xlsx'));
        }
        callback(null, true);
    }
});

const isXlsx = buffer => Buffer.isBuffer(buffer) && buffer.length > 4
    && buffer.subarray(0, 4).equals(ZIP_SIGNATURE);

// Recebe o campo "file"; erros do multer seguem para o error-handler, que os converte em 4xx.
function singleXlsx(field = 'file') {
    const handler = upload.single(field);
    return (req, res, next) => {
        if (!req.is('multipart/form-data')) {
            return next(new BadRequestError('envie o arquivo como multipart/form-data no campo "file"'));
        }
        handler(req, res, error => {
            if (error) {
                // Erros do busboy (multipart malformado) não são MulterError, mas são falha do cliente.
                const clientError = error instanceof multer.MulterError || error instanceof AppError;
                return next(clientError ? error : new BadRequestError('requisição multipart inválida'));
            }
            if (!req.file) return next(new BadRequestError('arquivo .xlsx é obrigatório no campo "file"'));
            if (!isXlsx(req.file.buffer)) return next(new BadRequestError('o arquivo enviado não é uma planilha .xlsx válida'));
            next();
        });
    };
}

module.exports = { singleXlsx, isXlsx, MAX_XLSX_BYTES };
