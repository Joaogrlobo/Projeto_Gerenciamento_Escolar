// Mantém as conexões WebSocket autenticadas (todos os perfis) e entrega avisos por perfil ou por e-mail.
const { WebSocketServer, WebSocket } = require('ws');
const jwt = require('jsonwebtoken');

const UNAUTHORIZED = 4401;

function createHub({ jwtSecret, authTimeoutMs = 5000, heartbeatMs = 30000 }) {
    let server = null;
    let heartbeat = null;

    function authenticate(socket, raw) {
        try {
            const { token } = JSON.parse(raw.toString());
            socket.user = jwt.verify(token, jwtSecret);
        } catch {
            socket.close(UNAUTHORIZED, 'não autorizado');
            return;
        }
        clearTimeout(socket.authTimer);
        if (socket.user.exp) {
            socket.expiryTimer = setTimeout(
                () => socket.close(UNAUTHORIZED, 'sessão expirada'),
                socket.user.exp * 1000 - Date.now()
            );
        }
        socket.send(JSON.stringify({ type: 'ready' }));
    }

    function onConnection(socket) {
        socket.isAlive = true;
        socket.authTimer = setTimeout(() => socket.close(UNAUTHORIZED, 'não autorizado'), authTimeoutMs);
        socket.on('pong', () => { socket.isAlive = true; });
        socket.on('message', raw => {
            if (!socket.user) authenticate(socket, raw);
        });
        socket.on('close', () => {
            clearTimeout(socket.authTimer);
            clearTimeout(socket.expiryTimer);
        });
        socket.on('error', () => socket.terminate());
    }

    function attach(httpServer) {
        server = new WebSocketServer({ server: httpServer, path: '/ws/notifications', maxPayload: 4096 });
        server.on('connection', onConnection);
        heartbeat = setInterval(() => {
            for (const socket of server.clients) {
                if (!socket.isAlive) {
                    socket.terminate();
                } else {
                    socket.isAlive = false;
                    socket.ping();
                }
            }
        }, heartbeatMs);
        heartbeat.unref();
    }

    function sendWhere(data, matches) {
        for (const socket of server.clients) {
            if (socket.readyState === WebSocket.OPEN && socket.user && matches(socket.user)) {
                socket.send(data);
            }
        }
    }

    // Pessoal: só para sockets cujo e-mail confirmado está entre os destinatários.
    function deliverPersonal({ recipients, notification }) {
        if (!Array.isArray(recipients) || !recipients.length || !notification) return;
        const targets = new Set(recipients.map(email => String(email).toLowerCase()));
        const { id, type, title, message, student_id, created_at } = notification;
        const data = JSON.stringify({
            type: 'personal',
            notification: { id, type, title, message, student_id, created_at }
        });
        sendWhere(data, user => user.email_verified === true
            && typeof user.email === 'string'
            && targets.has(user.email.trim().toLowerCase()));
    }

    function deliverToRoles({ event_id, type, message, occurred_at, received_at, audience }) {
        if (!Array.isArray(audience) || !audience.length) return;
        const data = JSON.stringify({
            type: 'notification',
            notification: { event_id, type, message, occurred_at, received_at }
        });
        sendWhere(data, user => audience.includes(user.role));
    }

    function broadcast(live) {
        if (!server || !live) return;
        if (live.kind === 'personal') deliverPersonal(live);
        else deliverToRoles(live);
    }

    function close() {
        clearInterval(heartbeat);
        if (!server) return;
        for (const socket of server.clients) socket.terminate();
        server.close();
    }

    return { attach, broadcast, close };
}

module.exports = { createHub };
