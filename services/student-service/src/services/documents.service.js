// Regras dos documentos de alunos: tipo detectado pela assinatura do arquivo, não pelo mime informado.
const studentsRepository = require('../repositories/students.repository');
const documentsRepository = require('../repositories/documents.repository');
const { BadRequestError, ConflictError, NotFoundError } = require('../errors/AppError');
const { recordAccess } = require('./privacy.service');
const { ensureId, isValidId } = require('../utils/validation');

const DOCUMENT_KINDS = ['rg', 'cpf', 'certidao_nascimento', 'comprovante_residencia', 'historico_escolar', 'laudo', 'foto', 'outro'];
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const SIGNATURES = [
    { mime: 'application/pdf', extension: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
    { mime: 'image/png', extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    { mime: 'image/jpeg', extension: 'jpg', bytes: [0xff, 0xd8, 0xff] }
];

function detectFileType(buffer) {
    if (!Buffer.isBuffer(buffer)) return null;
    return SIGNATURES.find(signature =>
        buffer.length >= signature.bytes.length && signature.bytes.every((byte, index) => buffer[index] === byte)) ?? null;
}

// Remove caminho, caracteres de controle e limita a 255 caracteres.
function sanitizeFilename(name, extension) {
    const base = String(name || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return (base || `documento.${extension}`).slice(0, 255);
}

async function ensureStudent(studentId) {
    ensureId(studentId);
    const student = await studentsRepository.findById(studentId);
    if (!student) throw new NotFoundError('aluno não encontrado');
    return student;
}

async function listDocuments(studentId) {
    const student = await ensureStudent(studentId);
    return documentsRepository.listByStudent(student.id);
}

async function uploadDocument(studentId, { file, kind, user }) {
    ensureId(studentId);
    const normalizedKind = typeof kind === 'string' ? kind.trim().toLowerCase() : '';
    if (!DOCUMENT_KINDS.includes(normalizedKind)) {
        throw new BadRequestError(`kind deve ser um de: ${DOCUMENT_KINDS.join(', ')}`);
    }
    if (!file?.buffer?.length) throw new BadRequestError('arquivo é obrigatório (campo file)');
    if (file.buffer.length > MAX_DOCUMENT_BYTES) throw new BadRequestError('arquivo excede o limite de 5 MB');
    const type = detectFileType(file.buffer);
    if (!type) throw new BadRequestError('tipo de arquivo não suportado: envie PDF, PNG ou JPEG');
    const student = await ensureStudent(studentId);
    if (student.anonymized_at) throw new ConflictError('aluno anonimizado não pode receber documentos');
    const document = await documentsRepository.create({
        student_id: student.id,
        kind: normalizedKind,
        original_name: sanitizeFilename(file.originalname, type.extension),
        mime_type: type.mime,
        size_bytes: file.buffer.length,
        content: file.buffer,
        uploaded_by: isValidId(user?.sub) ? Number(user.sub) : null
    });
    await recordAccess(user, 'document_upload', { studentId: student.id, details: { document_id: document.id, kind: normalizedKind } });
    return document;
}

async function getDocumentContent(studentId, documentId, user) {
    ensureId(studentId);
    ensureId(documentId, 'id de documento inválido');
    const document = await documentsRepository.findWithContent(studentId, documentId);
    if (!document) throw new NotFoundError('documento não encontrado');
    await recordAccess(user, 'document_download', {
        studentId: Number(studentId),
        details: { document_id: Number(documentId), kind: document.kind ?? null }
    });
    return document;
}

async function deleteDocument(studentId, documentId, user) {
    ensureId(studentId);
    ensureId(documentId, 'id de documento inválido');
    const result = await documentsRepository.remove(studentId, documentId);
    if (!result.rowCount) throw new NotFoundError('documento não encontrado');
    await recordAccess(user, 'document_delete', { studentId: Number(studentId), details: { document_id: Number(documentId) } });
}

module.exports = {
    DOCUMENT_KINDS,
    MAX_DOCUMENT_BYTES,
    detectFileType,
    sanitizeFilename,
    listDocuments,
    uploadDocument,
    getDocumentContent,
    deleteDocument
};
