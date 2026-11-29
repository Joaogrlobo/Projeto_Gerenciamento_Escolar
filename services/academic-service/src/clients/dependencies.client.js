// Cliente HTTP dos serviços de alunos, administrativo e de funcionários com timeout, retry e circuit breaker.
const config = require('../config/env');
const {
    AppError,
    ForbiddenError,
    NotFoundError,
    ServiceUnavailableError
} = require('../errors/AppError');
const { createResilientCall } = require('../resilience/resilient-call');

const ATTEMPT_TIMEOUT_MS = 1200;
const onUnavailable = () => new ServiceUnavailableError();
const studentCall = createResilientCall('student-service', { onUnavailable });
const administrativeCall = createResilientCall('administrative-service', { onUnavailable });
const staffCall = createResilientCall('staff-service', { onUnavailable });
const ID_BATCH_SIZE = 100;

async function getEntity(baseUrl, resource, id, authorization, entityName) {
    if (!baseUrl) throw new ServiceUnavailableError();
    let response;
    try {
        response = await fetch(`${baseUrl.replace(/\/+$/, '')}/${resource}/${encodeURIComponent(id)}`, {
            method: 'GET',
            headers: { authorization },
            signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)
        });
    } catch {
        throw new ServiceUnavailableError();
    }

    if (response.status === 404) {
        throw new NotFoundError(entityName === 'aluno' ? 'aluno não encontrado' : 'turma não encontrada');
    }
    if (response.status >= 500) throw new ServiceUnavailableError();
    if (!response.ok) {
        throw new AppError(response.status, `falha ao consultar ${entityName}`);
    }

    try {
        return await response.json();
    } catch {
        throw new ServiceUnavailableError();
    }
}

function validateEntity(body, entityName) {
    if (!body || (typeof body !== 'object') || body.error) {
        throw new ServiceUnavailableError();
    }
    const entity = body[entityName] || body.data || body;
    if (entity && (entity.id === undefined || entity.id === null)) {
        throw new ServiceUnavailableError();
    }
    if (entity && entity.active === false) {
        throw new NotFoundError(entityName === 'student' ? 'aluno não encontrado' : 'turma não encontrada');
    }
    return entity;
}

async function getStudent(id, authorization) {
    const response = await studentCall(
        () => getEntity(config.studentServiceUrl, 'students', id, authorization, 'aluno')
    );
    return validateEntity(response, 'student');
}

async function getCourse(id, authorization) {
    const response = await administrativeCall(() => getEntity(
        config.administrativeServiceUrl,
        'classes',
        id,
        authorization,
        'turma'
    ));
    return validateEntity(response, 'class');
}

function trimBase(baseUrl) {
    return baseUrl.replace(/\/+$/, '');
}

async function upstreamMessage(response) {
    try {
        const body = await response.json();
        return typeof body?.error === 'string' && body.error.trim() ? body.error : null;
    } catch {
        return null;
    }
}

// GET em listas: 4xx do serviço chega ao cliente com a mensagem original (ex.: 403 de e-mail não verificado).
async function getJson(baseUrl, path, authorization, description) {
    if (!baseUrl) throw new ServiceUnavailableError();
    let response;
    try {
        response = await fetch(`${trimBase(baseUrl)}${path}`, {
            method: 'GET',
            headers: { authorization },
            signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)
        });
    } catch {
        throw new ServiceUnavailableError();
    }
    if (response.status >= 500) throw new ServiceUnavailableError();
    if (!response.ok) {
        const message = await upstreamMessage(response);
        if (response.status === 403) throw new ForbiddenError(message || 'sem permissão');
        throw new AppError(response.status, message || `falha ao consultar ${description}`);
    }
    try {
        return await response.json();
    } catch {
        throw new ServiceUnavailableError();
    }
}

function asList(body) {
    if (Array.isArray(body)) return body;
    if (body && typeof body === 'object') {
        const list = body.items ?? body.data;
        if (Array.isArray(list)) return list;
    }
    throw new ServiceUnavailableError();
}

// Alunos vinculados ao e-mail do token (perfis student/parent). Falha fechada: sem resposta, sem acesso.
async function getMyStudents(authorization) {
    const body = await studentCall(() => getJson(
        config.studentServiceUrl, '/students/me', authorization, 'alunos vinculados'
    ));
    return asList(body);
}

// Busca alunos por id em lotes de 100 e devolve Map(id -> aluno).
async function getStudentsByIds(ids, authorization) {
    const unique = [...new Set(ids.map(Number))]
        .filter(id => Number.isInteger(id) && id > 0 && id <= 2147483647);
    const batches = [];
    for (let index = 0; index < unique.length; index += ID_BATCH_SIZE) {
        batches.push(unique.slice(index, index + ID_BATCH_SIZE));
    }
    const results = await Promise.all(batches.map(batch => studentCall(() => getJson(
        config.studentServiceUrl,
        `/students?ids=${batch.join(',')}&page_size=${ID_BATCH_SIZE}`,
        authorization,
        'alunos'
    ))));
    const students = new Map();
    for (const body of results) {
        for (const student of asList(body)) students.set(Number(student.id), student);
    }
    return students;
}

async function listClasses(authorization) {
    return asList(await administrativeCall(() => getJson(
        config.administrativeServiceUrl, '/classes', authorization, 'turmas'
    )));
}

async function listAllocations(filters = {}, authorization) {
    const params = new URLSearchParams();
    for (const field of ['teacher_id', 'school_year']) {
        if (filters[field] !== undefined && filters[field] !== null) params.set(field, String(filters[field]));
    }
    const query = params.toString();
    return asList(await administrativeCall(() => getJson(
        config.administrativeServiceUrl,
        `/allocations${query ? `?${query}` : ''}`,
        authorization,
        'alocações'
    )));
}

async function listTeachers(authorization) {
    return asList(await staffCall(() => getJson(
        config.staffServiceUrl, '/employees?type=teacher', authorization, 'professores'
    )));
}

module.exports = {
    getStudent,
    getCourse,
    getMyStudents,
    getStudentsByIds,
    listClasses,
    listAllocations,
    listTeachers
};
