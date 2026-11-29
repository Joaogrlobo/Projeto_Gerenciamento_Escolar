// Envio de e-mails via SMTP (nodemailer); falhas só são registradas no log.
const nodemailer = require('nodemailer');
const config = require('../config/env');

let transporter;

function getTransporter() {
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: config.smtpHost,
            port: config.smtpPort,
            secure: config.smtpPort === 465,
            auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000
        });
    }
    return transporter;
}

// Devolve true se o e-mail foi aceito pelo servidor SMTP. Nunca lança erro.
async function sendMail({ to, subject, text, html }) {
    if (!config.smtpHost) {
        console.log(`E-mail "${subject}" não enviado: SMTP_HOST não configurado`);
        return false;
    }
    try {
        await getTransporter().sendMail({ from: config.mailFrom, to, subject, text, html });
        return true;
    } catch (error) {
        console.error(`Falha ao enviar e-mail "${subject}":`, error.message);
        return false;
    }
}

module.exports = { sendMail };
