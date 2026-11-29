// Métricas no formato do Prometheus. Ficam numa porta só delas (METRICS_PORT, padrão 9464), que o
// gateway não encaminha: /metrics não fica acessível pela API pública.
// Arquivo igual em todos os serviços, inclusive no api-gateway (o CI confere).
const http = require('node:http');
const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duração das requisições HTTP, por método, rota e status.',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [register]
});

// Quando um erro sai do router (next(error)), o Express volta req.baseUrl para ''. Guarda o prefixo
// do momento em que o router e a rota casaram, para o rótulo continuar /employees/:id e não /:id.
function rememberMatch(req) {
    let baseUrl = req.baseUrl;
    let route = req.route;
    Object.defineProperty(req, 'baseUrl', {
        configurable: true,
        enumerable: true,
        get: () => baseUrl,
        set(value) {
            baseUrl = value;
            if (value) req.matchedBaseUrl = value;
        }
    });
    Object.defineProperty(req, 'route', {
        configurable: true,
        enumerable: true,
        get: () => route,
        set(value) {
            route = value;
            if (value?.path !== undefined) req.matchedRoute = `${baseUrl}${value.path}`;
        }
    });
}

// Rota com os parâmetros (/students/:id), nunca a URL real: cada id viraria uma série nova no Prometheus.
function routeOf(req) {
    if (req.matchedRoute) return req.matchedRoute;
    // Barrada antes de chegar à rota (autenticação, validação do router): fica o prefixo do router.
    if (req.matchedBaseUrl) return `${req.matchedBaseUrl}/*`;
    return 'unmatched';
}

// O gateway passa a própria função de rota: lá as requisições são encaminhadas, não casam com rotas do Express.
function createHttpMetrics(routeLabel = routeOf) {
    return function httpMetrics(req, res, next) {
        // As sondas de saúde batem a cada poucos segundos e distorceriam a taxa e a latência.
        if (req.path === '/health') return next();
        rememberMatch(req);
        const end = httpDuration.startTimer();
        res.once('finish', () => end({ method: req.method, route: routeLabel(req), status_code: res.statusCode }));
        next();
    };
}

const CIRCUIT_VALUES = { CLOSED: 0, HALF_OPEN: 1, OPEN: 2 };

// Estado de cada Circuit Breaker ({ nome: 'CLOSED' | 'HALF_OPEN' | 'OPEN' }): 0 fechado, 1 meio aberto, 2 aberto.
function trackCircuits(circuitStates) {
    return new client.Gauge({
        name: 'circuit_breaker_state',
        help: 'Estado do Circuit Breaker por serviço chamado: 0 fechado, 1 meio aberto, 2 aberto.',
        labelNames: ['upstream'],
        registers: [register],
        collect() {
            this.reset();
            for (const [upstream, state] of Object.entries(circuitStates())) {
                this.set({ upstream }, CIRCUIT_VALUES[state] ?? 0);
            }
        }
    });
}

function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Eventos parados na outbox: se o RabbitMQ cair, o número cresce até a conexão voltar.
function trackOutbox(pool, { timeoutMs = 2000 } = {}) {
    return new client.Gauge({
        name: 'outbox_pending_events',
        help: 'Eventos gravados na outbox e ainda não enviados ao RabbitMQ.',
        registers: [register],
        async collect() {
            try {
                const { rows } = await withTimeout(pool.query('SELECT count(*)::int AS total FROM outbox_events'), timeoutMs);
                this.set(rows[0].total);
            } catch {
                // Banco fora do ar: a coleta segue com o último valor e o alerta de banco avisa.
            }
        }
    });
}

function startMetricsServer(port = Number(process.env.METRICS_PORT) || 9464) {
    const server = http.createServer(async (req, res) => {
        if (req.method !== 'GET' || req.url.split('?')[0] !== '/metrics') {
            res.writeHead(404).end();
            return;
        }
        try {
            const body = await register.metrics();
            res.writeHead(200, { 'Content-Type': register.contentType }).end(body);
        } catch (error) {
            res.writeHead(500).end(error.message);
        }
    });
    // Sem a porta de métricas o serviço continua atendendo; só registra o problema.
    server.on('error', error => console.error('Falha ao abrir a porta de métricas:', error.message));
    server.listen(port);
    // Não segura o processo: se a inicialização falhar, o serviço termina normalmente.
    server.unref();
    return server;
}

module.exports = {
    client,
    register,
    httpMetrics: createHttpMetrics(),
    createHttpMetrics,
    routeOf,
    trackCircuits,
    trackOutbox,
    startMetricsServer
};
