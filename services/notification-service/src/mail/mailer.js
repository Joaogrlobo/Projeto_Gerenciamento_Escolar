// Envio de e-mails via SMTP (nodemailer) com tempo limite; sem SMTP_HOST o envio fica desativado.
const nodemailer = require('nodemailer');
const config = require('../config/env');

let transporter = null;

function isEnabled() {
    return Boolean(config.smtp.host);
}

function getTransporter() {
    if (!transporter) {
        const { host, port, user, password, timeoutMs } = config.smtp;
        transporter = nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: user ? { user, pass: password } : undefined,
            connectionTimeout: timeoutMs,
            greetingTimeout: timeoutMs,
            socketTimeout: timeoutMs
        });
    }
    return transporter;
}

function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('tempo limite do SMTP'), { code: 'ETIMEDOUT' })), ms);
        timer.unref?.();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Retorna false quando o envio está desativado; lança erro em falha de SMTP.
async function sendMail({ to, subject, text }) {
    if (!isEnabled()) return false;
    await withTimeout(
        getTransporter().sendMail({ from: config.smtp.from, to, subject, text }),
        config.smtp.timeoutMs
    );
    return true;
}

function logStatus() {
    if (!isEnabled()) {
        console.log('SMTP_HOST não definido: notificações por e-mail desativadas');
    }
}

module.exports = { isEnabled, sendMail, logStatus };
