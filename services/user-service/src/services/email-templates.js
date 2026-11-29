// Textos (pt-BR) dos e-mails de conta, em versão texto puro e HTML simples.
function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

function build({ to, name, subject, intro, action, link, footer }) {
    const greeting = name ? `Olá, ${name}!` : 'Olá!';
    const text = [greeting, '', intro, '', `${action}: ${link}`, '', footer, '', 'Equipe SchoolFlow'].join('\n');
    const html = `<!doctype html>
<html lang="pt-BR"><body style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.5;">
<p>${escapeHtml(greeting)}</p>
<p>${escapeHtml(intro)}</p>
<p><a href="${escapeHtml(link)}" style="display: inline-block; padding: 10px 18px; background: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px;">${escapeHtml(action)}</a></p>
<p style="font-size: 13px; color: #6b7280;">Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(link)}</p>
<p style="font-size: 13px; color: #6b7280;">${escapeHtml(footer)}</p>
<p>Equipe SchoolFlow</p>
</body></html>`;
    return { to, subject, text, html };
}

function passwordReset({ to, name, link }) {
    return build({
        to,
        name,
        subject: 'Redefinição de senha - SchoolFlow',
        intro: 'Recebemos um pedido para redefinir a senha da sua conta no SchoolFlow.',
        action: 'Redefinir senha',
        link,
        footer: 'O link vale por 1 hora e só pode ser usado uma vez. Se você não fez este pedido, ignore este e-mail.'
    });
}

function emailVerification({ to, name, link }) {
    return build({
        to,
        name,
        subject: 'Confirme seu e-mail - SchoolFlow',
        intro: 'Confirme seu endereço de e-mail para liberar o acesso aos dados vinculados à sua conta no SchoolFlow.',
        action: 'Confirmar e-mail',
        link,
        footer: 'O link vale por 48 horas. Se você não criou esta conta, ignore este e-mail.'
    });
}

module.exports = { passwordReset, emailVerification, escapeHtml };
