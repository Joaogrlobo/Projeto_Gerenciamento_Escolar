// Formatação de datas (DD/MM/AAAA, fuso de São Paulo) e cabeçalho Content-Disposition.
const TIME_ZONE = 'America/Sao_Paulo';

// DATE do PostgreSQL chega como Date à meia-noite local; strings AAAA-MM-DD também são aceitas.
function formatDateBR(value) {
    if (value === null || value === undefined || value === '') return '';
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return '';
        const day = String(value.getDate()).padStart(2, '0');
        const month = String(value.getMonth() + 1).padStart(2, '0');
        return `${day}/${month}/${value.getFullYear()}`;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value);
}

function isoDateInSaoPaulo(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(date);
}

function dateTimeBR(date = new Date()) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' }).format(date);
}

// attachment com nome ASCII de reserva e filename* (RFC 5987) em UTF-8.
function contentDisposition(filename) {
    const fallback = filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7e]|["\\]/g, '_');
    const encoded = encodeURIComponent(filename).replace(/['()*!]/g, char =>
        `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

module.exports = { formatDateBR, isoDateInSaoPaulo, dateTimeBR, contentDisposition };
