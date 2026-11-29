import { useCallback, useEffect, useMemo, useState } from 'react';
import { http } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { canWrite, STAFF_AREA, roleOf } from '../auth/permissions';
import { classLabel, ErrorMessage, formatDate, recordsFrom, SuccessMessage, todayISO, useClasses } from '../components/common';

export const EVENT_TYPES = [
  { value: 'holiday', label: 'Feriado' },
  { value: 'recess', label: 'Recesso' },
  { value: 'exam', label: 'Avaliação' },
  { value: 'event', label: 'Evento' },
  { value: 'meeting', label: 'Reunião' },
  { value: 'term_start', label: 'Início do período' },
  { value: 'term_end', label: 'Fim do período' },
];
const typeLabel = (type) => EVENT_TYPES.find((item) => item.value === type)?.label || type;
const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const WEEKDAYS_FULL = ['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado', 'domingo'];
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const pad = (value) => String(value).padStart(2, '0');
const isoOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
// Datas da API podem vir como "AAAA-MM-DD" ou ISO completo; o calendário só usa o dia.
function dayOf(value) {
  if (!value) return '';
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text.slice(0, 10) : isoOf(date);
}

function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // segunda-feira = 0
  const start = new Date(year, month, 1 - offset);
  const last = new Date(year, month + 1, 0);
  const cells = Math.ceil((offset + last.getDate()) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
}

const EMPTY_FORM = { title: '', type: 'event', start_date: '', end_date: '', class_id: '', description: '' };

function EventForm({ editing, values, setValues, classes, busy, onSubmit, onCancel, onDelete }) {
  return <form className="panel form-panel" onSubmit={onSubmit}>
    <h2>{editing ? 'Editar evento' : 'Novo evento'}</h2>
    <label className="field"><span>Título</span><input required maxLength={160} value={values.title} onChange={(event) => setValues({ ...values, title: event.target.value })} /></label>
    <label className="field"><span>Tipo</span><select required value={values.type} onChange={(event) => setValues({ ...values, type: event.target.value })}>
      {EVENT_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select></label>
    <div className="field-row">
      <label className="field"><span>Data de início</span><input required type="date" value={values.start_date} onChange={(event) => setValues({ ...values, start_date: event.target.value, end_date: !values.end_date || values.end_date < event.target.value ? event.target.value : values.end_date })} /></label>
      <label className="field"><span>Data de fim</span><input required type="date" min={values.start_date || undefined} value={values.end_date} onChange={(event) => setValues({ ...values, end_date: event.target.value })} /></label>
    </div>
    <label className="field"><span>Turma (opcional)</span><select value={values.class_id} onChange={(event) => setValues({ ...values, class_id: event.target.value })}>
      <option value="">Escola toda</option>{classes.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}
    </select></label>
    <label className="field"><span>Descrição (opcional)</span><textarea rows="3" value={values.description} onChange={(event) => setValues({ ...values, description: event.target.value })} /></label>
    <div className="form-actions">
      <button className="button" disabled={busy}>{busy ? 'Salvando…' : editing ? 'Salvar alterações' : 'Criar evento'}</button>
      {editing && <button className="button button-quiet" type="button" onClick={onCancel}>Cancelar</button>}
      {editing && <button className="button button-danger" type="button" onClick={onDelete} disabled={busy}>Excluir</button>}
    </div>
  </form>;
}

export default function CalendarPage() {
  const { user } = useAuth();
  const canEdit = canWrite(user, 'calendar');
  const isStaff = STAFF_AREA.includes(roleOf(user));
  const classes = useClasses(isStaff);
  const today = todayISO();
  const [cursor, setCursor] = useState(() => { const now = new Date(); return { year: now.getFullYear(), month: now.getMonth() }; });
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [values, setValues] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);

  const days = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const from = isoOf(days[0]);
  const to = isoOf(days[days.length - 1]);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      setEvents(recordsFrom(await http.get(`/api/administrative/calendar?from=${from}&to=${to}`)));
      setError('');
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { loadEvents(); }, [loadEvents]);

  const loadSummary = useCallback(async () => {
    try { setSummary(await http.get(`/api/administrative/calendar/summary?school_year=${cursor.year}`)); }
    catch { setSummary(null); }
  }, [cursor.year]);
  useEffect(() => { loadSummary(); }, [loadSummary]);

  const byDay = useMemo(() => {
    const map = new Map();
    for (const item of events) {
      const start = dayOf(item.start_date);
      const end = dayOf(item.end_date) || start;
      for (const day of days) {
        const key = isoOf(day);
        if (key >= start && key <= end) map.set(key, [...(map.get(key) || []), item]);
      }
    }
    return map;
  }, [events, days]);

  const monthStart = `${cursor.year}-${pad(cursor.month + 1)}-01`;
  const monthEnd = isoOf(new Date(cursor.year, cursor.month + 1, 0));
  const monthEvents = events
    .filter((item) => dayOf(item.start_date) <= monthEnd && (dayOf(item.end_date) || dayOf(item.start_date)) >= monthStart)
    .sort((a, b) => dayOf(a.start_date).localeCompare(dayOf(b.start_date)));
  const className = (id) => classes.find((item) => String(item.id) === String(id))?.name || `Turma ${id}`;

  function move(step) {
    setCursor(({ year, month }) => {
      const date = new Date(year, month + step, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  }
  function goToday() { const now = new Date(); setCursor({ year: now.getFullYear(), month: now.getMonth() }); }

  function startCreate(day) {
    setEditing(null);
    setSelected(null);
    setValues({ ...EMPTY_FORM, start_date: day || '', end_date: day || '' });
  }
  function open(item) {
    setSelected(item);
    if (!canEdit) return;
    setEditing(item.id);
    setValues({
      title: item.title || '', type: item.type || 'event', start_date: dayOf(item.start_date), end_date: dayOf(item.end_date),
      class_id: item.class_id ? String(item.class_id) : '', description: item.description || '',
    });
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    const payload = { ...values, class_id: values.class_id ? Number(values.class_id) : null, description: values.description.trim() || null };
    try {
      if (editing) await http.put(`/api/administrative/calendar/${editing}`, payload);
      else await http.post('/api/administrative/calendar', payload);
      setMessage(editing ? 'Evento atualizado.' : 'Evento criado.');
      startCreate();
      await Promise.all([loadEvents(), loadSummary()]);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!editing || !window.confirm(`Excluir o evento "${values.title}"?`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await http.delete(`/api/administrative/calendar/${editing}`);
      setMessage('Evento excluído.');
      startCreate();
      await Promise.all([loadEvents(), loadSummary()]);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  async function importHolidays() {
    if (!window.confirm(`Importar os feriados nacionais de ${cursor.year}?`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await http.post('/api/administrative/calendar/holidays/national', { year: cursor.year });
      const count = (value) => (Array.isArray(value) ? value.length : Number(value) || 0);
      setMessage(`Feriados de ${result?.year || cursor.year}: ${count(result?.created)} criado(s), ${count(result?.skipped)} já existiam.`);
      await Promise.all([loadEvents(), loadSummary()]);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  const countOf = (value) => (Array.isArray(value) ? value.length : value ?? '—');

  return <section className="page">
    <div className="page-heading">
      <div><p className="eyebrow">ANO LETIVO</p><h1>Calendário escolar</h1></div>
      {canEdit && <button className="button button-secondary" type="button" onClick={importHolidays} disabled={busy}>Importar feriados nacionais de {cursor.year}</button>}
    </div>
    <ErrorMessage>{error}</ErrorMessage><SuccessMessage>{message}</SuccessMessage>

    <div className="calendar-layout">
      <div className="panel calendar-panel">
        <div className="calendar-toolbar">
          <button className="button button-secondary icon-button" type="button" onClick={() => move(-1)} aria-label="Mês anterior">‹</button>
          <h2 aria-live="polite">{MONTHS[cursor.month]} de {cursor.year}</h2>
          <button className="button button-secondary icon-button" type="button" onClick={() => move(1)} aria-label="Próximo mês">›</button>
          <button className="button button-quiet" type="button" onClick={goToday}>Hoje</button>
        </div>
        <div className="calendar-grid" role="grid" aria-label={`Calendário de ${MONTHS[cursor.month]} de ${cursor.year}`}>
          <div className="calendar-row" role="row">{WEEKDAYS.map((day, index) => <div key={day} className="calendar-weekday" role="columnheader" aria-label={WEEKDAYS_FULL[index]}>{day}</div>)}</div>
          {Array.from({ length: days.length / 7 }, (_, week) => <div className="calendar-row" role="row" key={week}>
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const key = isoOf(day);
              const dayEvents = byDay.get(key) || [];
              const outside = day.getMonth() !== cursor.month;
              const weekend = day.getDay() === 0 || day.getDay() === 6;
              const label = `${day.getDate()} de ${MONTHS[day.getMonth()]}${dayEvents.length ? `, ${dayEvents.length} evento(s)` : ''}${key === today ? ', hoje' : ''}`;
              return <div key={key} role="gridcell" aria-label={label} className={`calendar-day${outside ? ' calendar-outside' : ''}${weekend ? ' calendar-weekend' : ''}${key === today ? ' calendar-today' : ''}`}>
                {canEdit
                  ? <button type="button" className="calendar-date" onClick={() => startCreate(key)} aria-label={`Novo evento em ${formatDate(key)}`}>{day.getDate()}</button>
                  : <span className="calendar-date">{day.getDate()}</span>}
                <div className="calendar-chips">
                  {dayEvents.slice(0, 3).map((item) => <button key={item.id} type="button" className={`event-chip event-${item.type}`} title={`${typeLabel(item.type)}: ${item.title}`} onClick={() => open(item)}>
                    <span className="event-chip-text">{item.title}</span>
                  </button>)}
                  {dayEvents.length > 3 && <span className="calendar-more">+{dayEvents.length - 3}</span>}
                </div>
              </div>;
            })}
          </div>)}
        </div>
        <ul className="calendar-legend" aria-label="Legenda">{EVENT_TYPES.map((item) => <li key={item.value}><span className={`legend-dot event-${item.value}`} />{item.label}</li>)}</ul>
        {loading && <p className="muted">Carregando eventos…</p>}
      </div>

      <aside className="calendar-side">
        <div className="panel summary-card">
          <p className="eyebrow">RESUMO DO ANO LETIVO {summary?.school_year || cursor.year}</p>
          {summary ? <>
            <div className="summary-grid">
              <div className="summary-item"><span>Dias letivos</span><strong>{summary.school_days ?? '—'}</strong></div>
              <div className="summary-item"><span>Feriados</span><strong>{countOf(summary.holidays)}</strong></div>
              <div className="summary-item"><span>Dias de recesso</span><strong>{countOf(summary.recess_days)}</strong></div>
              <div className="summary-item"><span>Eventos</span><strong>{countOf(summary.events)}</strong></div>
            </div>
            <p className="muted">{summary.term_start ? `Período letivo: ${formatDate(summary.term_start)} a ${formatDate(summary.term_end)}` : 'Cadastre eventos de início e fim do período para calcular os dias letivos.'}</p>
          </> : <p className="muted">Resumo indisponível.</p>}
        </div>
        {canEdit
          ? <EventForm editing={editing} values={values} setValues={setValues} classes={classes} busy={busy} onSubmit={submit} onCancel={() => startCreate()} onDelete={remove} />
          : selected && <div className="panel event-detail">
            <span className={`tag event-tag event-${selected.type}`}>{typeLabel(selected.type)}</span>
            <h2>{selected.title}</h2>
            <p className="muted">{formatDate(selected.start_date)}{dayOf(selected.end_date) !== dayOf(selected.start_date) ? ` a ${formatDate(selected.end_date)}` : ''}{selected.class_id ? ` · ${className(selected.class_id)}` : ' · Escola toda'}</p>
            {selected.description && <p>{selected.description}</p>}
            <button className="button button-quiet" type="button" onClick={() => setSelected(null)}>Fechar</button>
          </div>}
      </aside>
    </div>

    <div className="panel table-panel report-block">
      <h2>Eventos de {MONTHS[cursor.month].toLowerCase()}</h2>
      {monthEvents.length === 0 ? <div className="state-message">Nenhum evento neste mês.</div> : <ul className="event-list">
        {monthEvents.map((item) => <li key={item.id}>
          <button type="button" className="event-row" onClick={() => open(item)}>
            <span className={`event-bar event-${item.type}`} aria-hidden="true" />
            <span className="event-when">{formatDate(item.start_date)}{dayOf(item.end_date) !== dayOf(item.start_date) ? ` – ${formatDate(item.end_date)}` : ''}</span>
            <span className="event-what"><strong>{item.title}</strong><small>{typeLabel(item.type)}{item.class_id ? ` · ${className(item.class_id)}` : ''}{item.description ? ` · ${item.description}` : ''}</small></span>
          </button>
        </li>)}
      </ul>}
    </div>
  </section>;
}
