// Centraliza as configurações do gateway e os endereços dos serviços internos.
const serviceUrl = (name, fallback) => (process.env[name] || fallback).replace(/\/+$/, '');

// Uma ou mais origens separadas por vírgula (ex.: o domínio da Vercel e o localhost). '*' libera qualquer origem.
function parseOrigins(value) {
    const origins = String(value || 'http://localhost:3000')
        .split(',')
        .map(origin => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean);
    return origins.includes('*') ? ['*'] : origins;
}

// Atrás de um proxy reverso (Caddy), o IP do cliente vem no X-Forwarded-For. TRUST_PROXY é o número de
// proxies confiáveis à frente do gateway; sem ele, o rate limit veria todo mundo com o IP do proxy.
function parseTrustProxy(value) {
    if (value === undefined || value === '') return false;
    const hops = Number.parseInt(value, 10);
    return Number.isInteger(hops) && hops >= 0 ? hops : false;
}

module.exports = {
    parseOrigins,
    parseTrustProxy,
    port: Number(process.env.PORT) || 8080,
    jwtSecret: process.env.JWT_SECRET,
    corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    loginRateLimit: Math.max(1, Number.parseInt(process.env.LOGIN_RATE_LIMIT, 10) || 20),
    generalRateLimit: Math.max(1, Number.parseInt(process.env.GENERAL_RATE_LIMIT, 10) || 300),
    serviceHealthTimeoutMs: 1500,
    circuitResetMs: Number(process.env.CIRCUIT_RESET_MS) || 10000,
    services: {
        'user-service': serviceUrl('USER_SERVICE_URL', 'http://user-service:3001'),
        'student-service': serviceUrl('STUDENT_SERVICE_URL', 'http://student-service:3002'),
        'staff-service': serviceUrl('STAFF_SERVICE_URL', 'http://staff-service:3003'),
        'academic-service': serviceUrl('ACADEMIC_SERVICE_URL', 'http://academic-service:3004'),
        'administrative-service': serviceUrl('ADMINISTRATIVE_SERVICE_URL', 'http://administrative-service:3005'),
        'notification-service': serviceUrl('NOTIFICATION_SERVICE_URL', 'http://notification-service:3006')
    }
};
