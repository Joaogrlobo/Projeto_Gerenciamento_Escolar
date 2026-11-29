// Configuração do serviço de usuários a partir do ambiente.
// CORS_ORIGIN: lista separada por vírgula, ou "*". Vazio desativa o CORS do serviço,
// que hoje é acessado pelo navegador apenas através do gateway.
function parseOrigins(value) {
    const origins = (value || '').split(',').map(origin => origin.trim()).filter(Boolean);
    if (origins.includes('*')) return '*';
    return origins.length ? origins : false;
}

// URLs sem barra final, para concatenar caminhos com segurança.
const baseUrl = (value, fallback) => (value || fallback).replace(/\/+$/, '');

module.exports = {
    port: process.env.PORT || 3001,
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET,
    corsOrigin: parseOrigins(process.env.CORS_ORIGIN),
    adminEmail: process.env.ADMIN_EMAIL,
    adminPassword: process.env.ADMIN_PASSWORD,
    rabbitmqUrl: process.env.RABBITMQ_URL,
    // Endereço do frontend (links de e-mail e redirecionamentos do OAuth).
    appUrl: baseUrl(process.env.APP_URL, 'http://localhost:3000'),
    // Endereço público do gateway (redirect_uri do OAuth).
    publicApiUrl: baseUrl(process.env.PUBLIC_API_URL, 'http://localhost:8080'),
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    smtpHost: process.env.SMTP_HOST,
    smtpPort: Number(process.env.SMTP_PORT) || 1025,
    smtpUser: process.env.SMTP_USER,
    smtpPassword: process.env.SMTP_PASSWORD,
    mailFrom: process.env.MAIL_FROM || 'SchoolFlow <nao-responda@schoolflow.local>'
};
