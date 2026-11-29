// Converte erros conhecidos (AppError, PostgreSQL, multer, JSON) em respostas HTTP em pt-BR.
const { MulterError } = require('multer');
const { AppError } = require('../errors/AppError');

const MULTER_MESSAGES = {
    LIMIT_FILE_SIZE: [413, 'arquivo excede o limite de 2 MB'],
    LIMIT_FILE_COUNT: [400, 'envie apenas um arquivo'],
    LIMIT_UNEXPECTED_FILE: [400, 'campo de arquivo inesperado; use o campo "file"'],
    LIMIT_PART_COUNT: [400, 'formulário com partes demais'],
    LIMIT_FIELD_COUNT: [400, 'formulário com campos demais'],
    LIMIT_FIELD_KEY: [400, 'nome de campo muito longo'],
    LIMIT_FIELD_VALUE: [400, 'valor de campo muito longo'],
    MISSING_FIELD_NAME: [400, 'campo sem nome no formulário']
};

module.exports = (error, req, res, next) => {
    if (error instanceof AppError) {
        return res.status(error.statusCode).json({ error: error.message });
    }
    if (error instanceof MulterError) {
        const [status, message] = MULTER_MESSAGES[error.code] ?? [400, 'falha no envio do arquivo'];
        return res.status(status).json({ error: message });
    }
    if (error.code === '23505') {
        return res.status(409).json({ error: 'já existe um registro com esses dados exclusivos' });
    }
    if (error.code === '23503') {
        return res.status(404).json({ error: 'turma ou disciplina não encontrada' });
    }
    if (error.code === '23514') {
        return res.status(400).json({ error: 'dados inválidos para o recurso' });
    }
    if (error.code === '23502') {
        return res.status(400).json({ error: 'campo obrigatório ausente' });
    }
    if (error.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'corpo JSON inválido' });
    }
    console.error(error);
    res.status(500).json({ error: 'erro interno' });
};
