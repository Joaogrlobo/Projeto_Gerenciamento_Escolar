// Aguarda o banco (esquema criado pelo Flyway), inicia o consumidor, o WebSocket e o servidor HTTP.
const app = require('./app');
const config = require('./config/env');
const { init } = require('./config/db');
const { connect } = require('./messaging/rabbit');
const { createHub } = require('./realtime/hub');
const mailer = require('./mail/mailer');
const { startMetricsServer } = require('./observability/metrics');

startMetricsServer();

async function start() {
    await init('SELECT 1');
    mailer.logStatus();
    const hub = createHub({ jwtSecret: config.jwtSecret });
    const server = app.listen(config.port, () => {
        console.log(`notification-service iniciado na porta ${config.port}`);
    });
    hub.attach(server);
    connect({ onLive: hub.broadcast });
}

start().catch(error => {
    console.error('Falha ao inicializar notification-service:', error.message);
    process.exitCode = 1;
});
