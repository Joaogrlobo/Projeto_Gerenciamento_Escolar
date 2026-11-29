// Converte erros de aplicação, de upload e do PostgreSQL em respostas HTTP sem expor detalhes internos.
const { MulterError } = require('multer');
const { AppError } = require('../errors/AppError');

// Valor com formato inválido (id não numérico, data inválida, texto longo demais).
const INVALID_INPUT_CODES = new Set(['22P02', '22007', '22008', '22001', '22003']);

const MULTER_MESSAGES = {
    LIMIT_FILE_SIZE: 'arquivo excede o limite de 5 MB',
    LIMIT_FILE_COUNT: 'envie apenas um arquivo',
    LIMIT_UNEXPECTED_FILE: 'campo de arquivo inesperado: use "file"'
};

module.exports = (error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof AppError) {
        return res.status(error.statusCode).json({ error: error.message });
    }
    if (error instanceof MulterError) {
        const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return res.status(status).json({ error: MULTER_MESSAGES[error.code] || 'envio de arquivo inválido' });
    }
    if (error.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'JSON inválido' });
    }
    if (error.type === 'entity.too.large') {
        return res.status(413).json({ error: 'corpo da requisição muito grande' });
    }
    if (error.code === '23505') {
        return res.status(409).json({ error: 'matrícula já cadastrada' });
    }
    // Única FK do serviço aponta para students: o aluno foi removido durante a operação.
    if (error.code === '23503') {
        return res.status(404).json({ error: 'aluno não encontrado' });
    }
    if (INVALID_INPUT_CODES.has(error.code)) {
        return res.status(400).json({ error: 'dados inválidos' });
    }
    console.error(error);
    return res.status(500).json({ error: 'erro interno' });
};
