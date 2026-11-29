// Ponto de entrada: inicializa banco, seed e servidor HTTP.
const app = require('./app');
const config = require('./config/env');
const { init, pool } = require('./config/db');
const seedAdmin = require('./services/seed.service');
const { connect, publish } = require('./messaging/rabbit');
const { createRelay } = require('./messaging/relay');
const { startMetricsServer, trackOutbox } = require('./observability/metrics');

startMetricsServer();
trackOutbox(pool);
connect();

init('SELECT 1').then(seedAdmin).then(() => {
    createRelay({ pool, publish }).start();
    app.listen(config.port, () => console.log(`user-service na porta ${config.port}`));
}).catch(error => {
    console.error('Falha ao inicializar user-service:', error.message);
    process.exit(1);
});
