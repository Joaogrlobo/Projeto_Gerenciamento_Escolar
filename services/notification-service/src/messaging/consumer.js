// Consome eventos escolares e delega o registro à camada de serviço.
const notificationsService = require('../services/notifications.service');
const { client, register } = require('../observability/metrics');

const MAX_RETRIES = 5;
const RETRY_QUEUE = 'notification.events.retry';

// recorded: virou aviso; retried: foi para a fila de espera; rejected: foi para a DLQ.
const processedEvents = new client.Counter({
    name: 'notification_events_processed_total',
    help: 'Eventos consumidos do RabbitMQ, por resultado.',
    labelNames: ['outcome'],
    registers: [register]
});

function logFailure(message, error) {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
        ? error.code
        : undefined;
    console.error(message, ...(code ? [{ code }] : []));
}

function isPermanent(error) {
    return error instanceof SyntaxError || error?.statusCode === 400;
}

// Avisos da equipe seguem no formato antigo; os pessoais levam kind:'personal' e os destinatários.
// audience vazia faz réplicas antigas ignorarem a mensagem pessoal em vez de falharem.
function liveMessages(result) {
    if (!result) return [];
    const { personal = [], ...notification } = result;
    const messages = notification.audience?.length ? [notification] : [];
    for (const item of personal) {
        messages.push({ kind: 'personal', audience: [], recipients: item.recipients, notification: item.notification });
    }
    return messages;
}

function pushLive(result, publishLive) {
    for (const message of liveMessages(result)) {
        try {
            publishLive(message);
        } catch (error) {
            logFailure('Failed to publish live notification', error);
        }
    }
}

async function handleMessage(channel, message, publishLive = () => {}) {
    if (!message) return;
    try {
        const event = JSON.parse(message.content.toString('utf8'));
        const result = await notificationsService.recordEvent(event);
        channel.ack(message);
        processedEvents.inc({ outcome: 'recorded' });
        pushLive(result, publishLive);
    } catch (error) {
        const retries = message.properties?.headers?.['x-retry-count'] ?? 0;
        try {
            if (!isPermanent(error) && retries < MAX_RETRIES) {
                logFailure('Notification event processing failed; message will be retried', error);
                channel.sendToQueue(RETRY_QUEUE, message.content, {
                    persistent: true,
                    contentType: 'application/json',
                    headers: { 'x-retry-count': retries + 1 }
                });
                channel.ack(message);
                processedEvents.inc({ outcome: 'retried' });
                return;
            }
            logFailure('Notification event processing failed; message will be rejected', error);
            channel.nack(message, false, false);
            processedEvents.inc({ outcome: 'rejected' });
        } catch (nackError) {
            logFailure('Failed to reject notification event; delivery may be redelivered', nackError);
        }
    }
}

module.exports = { handleMessage, MAX_RETRIES, RETRY_QUEUE };
