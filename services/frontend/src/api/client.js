const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/+$/, '');
const TOKEN_KEY = 'school_access_token';

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');

  let response;
  try {
    response = await fetch(`${API_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      ...options,
      headers,
      body: options.body && typeof options.body !== 'string' && !(options.body instanceof FormData)
        ? JSON.stringify(options.body)
        : options.body,
    });
  } catch {
    throw new ApiError('Não foi possível conectar à API. Verifique se o servidor está disponível.', 0);
  }

  if (response.status === 401) {
    window.dispatchEvent(new Event('school:unauthorized'));
  }

  const raw = response.status === 204 ? '' : await response.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }

  if (!response.ok) {
    const message = data?.message || data?.error || (response.status === 409
      ? 'Conflito: o registro informado não pode ser criado neste horário.'
      : `Falha na solicitação (${response.status}).`);
    throw new ApiError(message, response.status, data);
  }
  return data;
}

function filenameFrom(disposition, fallback) {
  if (!disposition) return fallback;
  const encoded = disposition.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
  if (encoded) {
    try { return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, '')); } catch { /* usa o nome simples */ }
  }
  const plain = disposition.match(/filename\s*=\s*("([^"]*)"|[^;]+)/i);
  if (plain) return (plain[2] ?? plain[1]).trim() || fallback;
  return fallback;
}

// Baixa um arquivo autenticado (CSV, PDF, XLSX...) e dispara o "salvar como" do navegador.
export async function download(path, fallbackFilename = 'arquivo') {
  const headers = new Headers();
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response;
  try {
    response = await fetch(`${API_URL}${path.startsWith('/') ? path : `/${path}`}`, { headers });
  } catch {
    throw new ApiError('Não foi possível conectar à API. Verifique se o servidor está disponível.', 0);
  }
  if (response.status === 401) window.dispatchEvent(new Event('school:unauthorized'));
  if (!response.ok) {
    const raw = await response.text();
    let data;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    throw new ApiError(data?.message || data?.error || `Falha ao baixar o arquivo (${response.status}).`, response.status, data);
  }
  const blob = await response.blob();
  const filename = filenameFrom(response.headers.get('Content-Disposition'), fallbackFilename);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

// Envia multipart/form-data; o navegador define o boundary do Content-Type.
export function upload(path, formData) {
  return api(path, { method: 'POST', body: formData });
}

export const http = {
  get: (path) => api(path),
  post: (path, body) => api(path, { method: 'POST', body }),
  put: (path, body) => api(path, { method: 'PUT', body }),
  delete: (path) => api(path, { method: 'DELETE' }),
};

export { API_URL, TOKEN_KEY };
