// Consultas de nomes (alunos, turmas) que degradam para null quando o serviço dono está fora do ar.
const dependencies = require('../clients/dependencies.client');

async function optional(operation, fallback, label) {
    try {
        return await operation();
    } catch (error) {
        console.warn(`Nomes de ${label} indisponíveis: ${error.message}`);
        return fallback;
    }
}

async function classNames(authorization) {
    const classes = await optional(() => dependencies.listClasses(authorization), [], 'turmas');
    return new Map(classes.map(item => [Number(item.id), item.name ?? null]));
}

async function studentsByIds(ids, authorization) {
    if (!ids.length) return new Map();
    return optional(() => dependencies.getStudentsByIds(ids, authorization), new Map(), 'alunos');
}

module.exports = { optional, classNames, studentsByIds };
