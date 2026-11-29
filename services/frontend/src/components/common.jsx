// Peças pequenas reaproveitadas pelas telas novas (alertas, abas, exportação, formatação).
import { useEffect, useState } from 'react';
import { download, http } from '../api/client';

export function recordsFrom(data) {
  return Array.isArray(data) ? data : data?.items || data?.data || [];
}

export function ErrorMessage({ children }) {
  return children ? <div className="alert alert-error" role="alert">{children}</div> : null;
}

export function SuccessMessage({ children }) {
  return children ? <div className="alert alert-success" role="status">{children}</div> : null;
}

export function todayISO() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function formatDate(value) {
  if (!value) return '—';
  const text = String(value);
  // DATE puro, também na forma serializada em UTC ("2014-03-12T00:00:00.000Z"): new Date() mostraria o dia
  // anterior no fuso do Brasil.
  const plain = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z)?$/);
  if (plain) return `${plain[3]}/${plain[2]}/${plain[1]}`;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toLocaleDateString('pt-BR');
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
}

export function formatPercent(value) {
  const text = formatNumber(value, 1);
  return text === '—' ? text : `${text}%`;
}

export function formatBytes(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size)) return '—';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB`;
  return `${(size / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

// A API pode mandar a frequência como número ou como objeto { attendance_percentage }.
export function percentOf(attendance) {
  if (attendance === null || attendance === undefined) return null;
  if (typeof attendance === 'object') return attendance.attendance_percentage ?? attendance.percentage ?? null;
  return attendance;
}

const SITUATIONS = {
  aprovado: ['Aprovado', 'status-ok'],
  reprovado: ['Reprovado', 'status-danger'],
  'em andamento': ['Em andamento', 'status-info'],
};

export function SituationBadge({ value }) {
  const [label, tone] = SITUATIONS[String(value || '').toLowerCase()] || [value || '—', 'status-neutral'];
  return <span className={`status-pill status-inline ${tone}`}>{label}</span>;
}

const ATTENDANCE_STATUS = {
  present: ['Presente', 'status-ok'],
  absent: ['Ausente', 'status-danger'],
  late: ['Atraso', 'status-down'],
  excused: ['Justificada', 'status-info'],
  justified: ['Justificada', 'status-info'],
};

export function AttendanceStatus({ value }) {
  const [label, tone] = ATTENDANCE_STATUS[String(value || '').toLowerCase()] || [value || '—', 'status-neutral'];
  return <span className={`status-pill status-inline ${tone}`}>{label}</span>;
}

export function Tabs({ tabs, active, onChange, label = 'Seções' }) {
  return <div className="tabs" role="tablist" aria-label={label}>
    {tabs.map((tab) => <button
      key={tab.id}
      type="button"
      role="tab"
      id={`tab-${tab.id}`}
      aria-selected={active === tab.id}
      className={`tab${active === tab.id ? ' tab-active' : ''}`}
      onClick={() => onChange(tab.id)}
    >{tab.label}</button>)}
  </div>;
}

// Botões "Exportar CSV/PDF" que chamam o mesmo endpoint com &format=.
export function ExportButtons({ path, params = {}, filename = 'relatorio', formats = ['csv', 'pdf'], onError }) {
  const [busy, setBusy] = useState('');
  async function run(format) {
    setBusy(format);
    onError?.('');
    try {
      const query = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '' && value !== false) query.set(key, String(value));
      });
      query.set('format', format);
      await download(`${path}?${query.toString()}`, `${filename}.${format}`);
    } catch (requestError) {
      if (onError) onError(requestError.message);
      else window.alert(requestError.message);
    } finally {
      setBusy('');
    }
  }
  return <div className="export-actions">
    {formats.map((format) => <button key={format} className="button button-secondary" type="button" disabled={Boolean(busy)} onClick={() => run(format)}>
      {busy === format ? 'Gerando…' : `Exportar ${format.toUpperCase()}`}
    </button>)}
  </div>;
}

// Lista de turmas para selects (a API só libera para a equipe escolar).
export function useClasses(enabled = true) {
  const [classes, setClasses] = useState([]);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    http.get('/api/administrative/classes')
      .then((result) => { if (active) setClasses(recordsFrom(result)); })
      .catch(() => { if (active) setClasses([]); });
    return () => { active = false; };
  }, [enabled]);
  return classes;
}

export function classLabel(item) {
  return `${item.name}${item.school_year ? ` · ${item.school_year}` : ''}`;
}
