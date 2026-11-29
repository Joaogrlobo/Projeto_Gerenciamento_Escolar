// Inicializa o gateway HTTP e mantém a porta configurável por ambiente.
const app = require('./app');
const config = require('./config/env');
const { circuitStates } = require('./resilience/proxy-breakers');
const { startMetricsServer, trackCircuits } = require('./observability/metrics');

startMetricsServer();
trackCircuits(circuitStates);

const server = app.listen(config.port, () => {
    console.log(`api-gateway escutando na porta ${config.port}`);
});
server.on('upgrade', app.handleUpgrade);
