// Configuração do serviço de notificações a partir do ambiente.
// CORS_ORIGIN: lista separada por vírgula, ou "*". Vazio desativa o CORS do serviço,
// que hoje é acessado pelo navegador apenas através do gateway.
function parseOrigins(value) {
    const origins = (value || '').split(',').map(origin => origin.trim()).filter(Boolean);
    if (origins.includes('*')) return '*';
    return origins.length ? origins : false;
}

module.exports = {
    port: process.env.PORT || 3006,
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret: process.env.JWT_SECRET,
    corsOrigin: parseOrigins(process.env.CORS_ORIGIN),
    rabbitmqUrl: process.env.RABBITMQ_URL,
    appUrl: process.env.APP_URL || 'http://localhost:3000',
    smtp: {
        host: process.env.SMTP_HOST || '',
        port: Number(process.env.SMTP_PORT) || 1025,
        user: process.env.SMTP_USER || '',
        password: process.env.SMTP_PASSWORD || '',
        from: process.env.MAIL_FROM || 'SchoolFlow <nao-responda@schoolflow.local>',
        // Limite de espera por envio, para o SMTP lento não segurar o consumo de eventos.
        timeoutMs: Number(process.env.MAIL_TIMEOUT_MS) || 5000
    }
};
