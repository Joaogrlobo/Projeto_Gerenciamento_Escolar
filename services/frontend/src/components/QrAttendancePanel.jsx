// Chamada por QR code: abre uma sessão, mostra o QR, conta o tempo e acompanha os check-ins.
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { http } from '../api/client';
import { AttendanceStatus, classLabel, ErrorMessage, formatDate, recordsFrom, todayISO, useClasses } from './common';

const POLL_MS = 3000;

function remainingText(ms) {
  if (ms <= 0) return '00:00';
  const total = Math.ceil(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export default function QrAttendancePanel({ onClosed }) {
  const classes = useClasses();
  const [values, setValues] = useState({ course_id: '', date: todayISO(), ttl_minutes: '15', subject: '' });
  const [session, setSession] = useState(null);
  const [details, setDetails] = useState(null);
  const [qr, setQr] = useState('');
  const [now, setNow] = useState(Date.now());
  const [markAbsent, setMarkAbsent] = useState(true);
  const [names, setNames] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const requested = useRef(new Set());

  const link = session ? `${window.location.origin}/checkin?token=${encodeURIComponent(session.token)}` : '';
  const expiresAt = session ? new Date(session.expires_at).getTime() : 0;
  const remaining = expiresAt - now;
  const status = details?.status || (session ? (remaining > 0 ? 'open' : 'expired') : null);
  const isOpen = status === 'open' && remaining > 0;
  const checkins = details?.checkins || [];

  useEffect(() => {
    if (!link) { setQr(''); return; }
    QRCode.toDataURL(link, { width: 360, margin: 1, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setError('Não foi possível gerar o QR code.'));
  }, [link]);

  // Relógio da contagem regressiva.
  useEffect(() => {
    if (!session) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session]);

  const refresh = useCallback(async () => {
    if (!session) return;
    try { setDetails(await http.get(`/api/academic/attendance/sessions/${session.id}`)); }
    catch (requestError) { setError(requestError.message); }
  }, [session]);

  // Atualiza a lista de presenças a cada 3 s enquanto a chamada estiver aberta.
  useEffect(() => {
    if (!session) return undefined;
    refresh();
    if (!isOpen) return undefined;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [session, isOpen, refresh]);

  // Busca os nomes dos alunos que fizeram check-in (a sessão só traz os ids).
  useEffect(() => {
    const missing = checkins.map((item) => item.student_id).filter((id) => !requested.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => requested.current.add(id));
    http.get(`/api/students?ids=${missing.slice(0, 200).join(',')}&page_size=100`)
      .then((result) => setNames((current) => ({ ...current, ...Object.fromEntries(recordsFrom(result).map((student) => [student.id, student.name])) })))
      .catch(() => {});
  }, [checkins]);

  async function start(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const payload = { course_id: Number(values.course_id), date: values.date, ttl_minutes: Number(values.ttl_minutes) || 15 };
      if (values.subject.trim()) payload.subject = values.subject.trim();
      const created = await http.post('/api/academic/attendance/sessions', payload);
      requested.current = new Set();
      setNames({});
      setDetails(null);
      setNow(Date.now());
      setSession(created);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  async function close() {
    if (!session) return;
    if (!window.confirm(markAbsent ? 'Encerrar a chamada e marcar como ausentes os alunos que não registraram presença?' : 'Encerrar a chamada?')) return;
    setBusy(true); setError('');
    try {
      await http.post(`/api/academic/attendance/sessions/${session.id}/close`, { mark_absent: markAbsent });
      const final = await http.get(`/api/academic/attendance/sessions/${session.id}`).catch(() => null);
      setDetails(final || { ...(details || {}), status: 'closed' });
      onClosed?.(session);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  function reset() {
    setSession(null); setDetails(null); setQr(''); setError(''); setCopied(false);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(session.token); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setCopied(false); }
  }

  const className = classes.find((item) => String(item.id) === String(session?.course_id ?? values.course_id))?.name;

  return <div className="panel qr-panel">
    <div className="table-heading"><h2>Chamada por QR code</h2>{session && <span className={`status-pill status-inline ${isOpen ? 'status-ok' : status === 'closed' ? 'status-neutral' : 'status-down'}`}>{isOpen ? 'Aberta' : status === 'closed' ? 'Encerrada' : 'Expirada'}</span>}</div>
    <ErrorMessage>{error}</ErrorMessage>
    {!session ? <form className="qr-form" onSubmit={start}>
      <label className="field"><span>Turma</span><select required value={values.course_id} onChange={(event) => setValues({ ...values, course_id: event.target.value })}>
        <option value="">Selecione a turma</option>{classes.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}
      </select></label>
      <label className="field"><span>Data da aula</span><input required type="date" value={values.date} onChange={(event) => setValues({ ...values, date: event.target.value })} /></label>
      <label className="field"><span>Duração (minutos)</span><input required type="number" min="1" max="120" value={values.ttl_minutes} onChange={(event) => setValues({ ...values, ttl_minutes: event.target.value })} /></label>
      <label className="field"><span>Disciplina (opcional)</span><input value={values.subject} onChange={(event) => setValues({ ...values, subject: event.target.value })} /></label>
      <button className="button" disabled={busy}>{busy ? 'Abrindo…' : 'Abrir chamada'}</button>
    </form> : <div className="qr-session">
      <div className="qr-display">
        {qr ? <img className={`qr-image${isOpen ? '' : ' qr-inactive'}`} src={qr} alt="QR code para registrar presença" /> : <div className="qr-placeholder">Gerando QR code…</div>}
        <div className="qr-meta">
          <p className="qr-countdown" aria-live="off"><small>{isOpen ? 'Expira em' : 'Chamada'}</small><strong>{isOpen ? remainingText(remaining) : status === 'closed' ? 'encerrada' : 'expirada'}</strong></p>
          <p className="muted">{className || `Turma ${session.course_id}`} · {formatDate(session.attendance_date || values.date)}{session.subject ? ` · ${session.subject}` : ''}</p>
          <div className="qr-code-text"><code>{session.token}</code><button className="text-button" type="button" onClick={copy}>{copied ? 'Copiado!' : 'Copiar código'}</button></div>
        </div>
      </div>
      <div className="qr-checkins">
        <div className="qr-count"><strong>{checkins.length}</strong><span>de {details?.enrolled ?? '—'} aluno(s) registraram presença</span></div>
        {checkins.length === 0 ? <div className="state-message state-compact">Aguardando os primeiros check-ins…</div> : <ul className="checkin-list">
          {[...checkins].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).map((item) => <li key={item.student_id}>
            <span>{names[item.student_id] || `Aluno ${item.student_id}`}</span>
            <span className="checkin-meta"><AttendanceStatus value={item.status} /><small>{item.updated_at ? new Date(item.updated_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}</small></span>
          </li>)}
        </ul>}
        {status !== 'closed' ? <div className="qr-close">
          <label className="check-field"><input type="checkbox" checked={markAbsent} onChange={(event) => setMarkAbsent(event.target.checked)} /><span>Marcar ausentes quem não registrou presença</span></label>
          <button className="button button-danger" type="button" disabled={busy} onClick={close}>{busy ? 'Encerrando…' : 'Encerrar chamada'}</button>
        </div> : <button className="button button-secondary" type="button" onClick={reset}>Nova chamada</button>}
        {status === 'expired' && <button className="button button-quiet" type="button" onClick={reset}>Descartar e abrir outra</button>}
      </div>
    </div>}
  </div>;
}
