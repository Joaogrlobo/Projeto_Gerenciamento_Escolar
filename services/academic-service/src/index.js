// Aguarda o banco (esquema criado pelo Flyway), inicia mensageria e escuta na porta configurada.
const app = require('./app');
const config = require('./config/env');
const { init, pool } = require('./config/db');
const { connect, publish } = require('./messaging/rabbit');
const { createRelay } = require('./messaging/relay');
const { circuitStates } = require('./resilience/resilient-call');
const { startMetricsServer, trackCircuits, trackOutbox } = require('./observability/metrics');

startMetricsServer();
trackOutbox(pool);
trackCircuits(circuitStates);

async function start() {
    await init('SELECT 1');
    connect();
    createRelay({ pool, publish }).start();
    const server = app.listen(config.port, () => {
        console.log(`academic-service na porta ${config.port}`);
    });

    const shutdown = () => {
        server.close(async () => {
            await pool.end();
            process.exit(0);
        });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

start().catch(async error => {
    console.error('Falha ao iniciar academic-service:', error.message);
    await pool.end();
    process.exitCode = 1;
});
