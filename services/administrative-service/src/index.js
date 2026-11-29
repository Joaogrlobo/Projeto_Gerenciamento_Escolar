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
connect();
init('SELECT 1').then(() => {
    createRelay({ pool, publish }).start();
    app.listen(config.port, () => console.log(`administrative-service na porta ${config.port}`));
}).catch(error => {
    console.error('Falha ao inicializar administrative-service:', error.message);
    process.exit(1);
});
