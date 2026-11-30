import { useCallback, useEffect, useMemo, useState } from 'react';
import { http } from '../api/client';
import { useNotifications } from '../realtime/NotificationsProvider';
import { useAuth } from '../auth/AuthContext';
import { canWrite as hasWritePermission } from '../auth/permissions';
import QrAttendancePanel from '../components/QrAttendancePanel';
import { EmailNotVerifiedState, isUnverifiedError } from '../components/EmailVerification';
import { formatDateTime } from '../components/common';

// O formulário só aparece para quem a API deixa enviar (ver auth/permissions.js).
function useCanWrite(area) {
  const { user } = useAuth();
  return hasWritePermission(user, area);
}

function recordsFrom(data) {
  return Array.isArray(data) ? data : data?.items || data?.data || [];
}

function ErrorMessage({ children }) {
  return children ? <div className="alert alert-error" role="alert">{children}</div> : null;
}

function DataTable({ rows, columns, empty = 'Nenhum registro encontrado.' }) {
  if (!rows.length) return <div className="state-message">{empty}</div>;
  return <div className="table-scroll"><table><thead><tr>{columns.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead><tbody>
    {rows.map((row, index) => <tr key={row.id ?? index}>{columns.map(([key]) => <td key={key}>{row[key] === null || row[key] === undefined || row[key] === '' ? '—' : typeof row[key] === 'object' ? JSON.stringify(row[key]) : String(row[key])}</td>)}</tr>)}
  </tbody></table></div>;
}

const WEEKDAY_NAMES = { 1: 'Segunda', 2: 'Terça', 3: 'Quarta', 4: 'Quinta', 5: 'Sexta', 6: 'Sábado', 7: 'Domingo' };
const shortTime = (value) => String(value || '').slice(0, 5);

// Grade semanal de um professor (GET /teachers/:id/schedule). Um professor logado já abre na própria grade.
function TeacherSchedulePanel({ refreshKey }) {
  const { user } = useAuth();
  const [teachers, setTeachers] = useState([]);
  const [teacherId, setTeacherId] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    http.get('/api/employees?type=teacher').then((data) => {
      if (!active) return;
      const items = recordsFrom(data);
      setTeachers(items);
      const email = String(user?.email || '').toLowerCase();
      const own = email && items.find((item) => String(item.email || '').toLowerCase() === email);
      if (own) setTeacherId(String(own.id));
    }).catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [user?.email]);

  useEffect(() => {
    if (!teacherId) { setRows([]); return undefined; }
    let active = true;
    setLoading(true);
    http.get(`/api/administrative/teachers/${encodeURIComponent(teacherId)}/schedule`)
      .then((data) => {
        if (!active) return;
        setRows(recordsFrom(data?.allocations).map((item) => ({
          id: item.id,
          day: WEEKDAY_NAMES[item.weekday] || item.weekday,
          time: `${shortTime(item.start_time)}–${shortTime(item.end_time)}`,
          class_name: item.class_name,
          subject_name: item.subject_name,
          room: item.room,
        })));
        setError('');
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [teacherId, refreshKey]);

  return <div className="panel table-panel">
    <div className="table-heading"><h2>Horários do professor</h2>
      <select className="search" aria-label="Professor" value={teacherId} onChange={(event) => setTeacherId(event.target.value)}>
        <option value="">Selecione o professor</option>
        {teachers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
    <ErrorMessage>{error}</ErrorMessage>
    {!teacherId ? <div className="state-message">Selecione um professor para ver a grade semanal.</div>
      : loading ? <div className="state-message">Carregando horários…</div>
      : <DataTable rows={rows} empty="Nenhuma aula alocada para este professor." columns={[['day', 'Dia'], ['time', 'Horário'], ['class_name', 'Turma'], ['subject_name', 'Disciplina'], ['room', 'Sala']]} />}
  </div>;
}

export function AllocationsPage() {
  const [values, setValues] = useState({});
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [classId, setClassId] = useState('');
  const [version, setVersion] = useState(0);
  const canWrite = useCanWrite('allocations');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const path = classId ? `/api/administrative/allocations?class_id=${encodeURIComponent(classId)}` : '/api/administrative/allocations';
      setRecords(recordsFrom(await http.get(path)));
      setError('');
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [classId]);
  useEffect(() => { load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      await http.post('/api/administrative/allocations', {
        ...values,
        class_id: Number(values.class_id),
        subject_id: Number(values.subject_id),
        teacher_id: Number(values.teacher_id),
        weekday: Number(values.weekday),
        room: values.room?.trim() || null,
      });
      setMessage('Alocação criada com sucesso.');
      setValues({});
      setVersion((current) => current + 1);
      await load();
    } catch (requestError) {
      setError(requestError.status === 409
        ? 'Conflito de horário: já existe uma alocação para a turma ou professor neste período.'
        : requestError.message);
    } finally { setBusy(false); }
  }

  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">ORGANIZAÇÃO ACADÊMICA</p><h1>Alocações</h1></div><button className="button button-secondary" onClick={load} type="button">Atualizar</button></div>
    <ErrorMessage>{error}</ErrorMessage>{message && <div className="alert alert-success">{message}</div>}
    <div className={`content-grid${canWrite ? '' : ' content-grid-single'}`}>
      {canWrite && <form className="panel form-panel" onSubmit={submit}><h2>Nova alocação</h2>
        {[['class_id', 'ID da turma'], ['subject_id', 'ID da disciplina'], ['teacher_id', 'ID do professor'], ['weekday', 'Dia da semana (1-5)'], ['start_time', 'Horário inicial'], ['end_time', 'Horário final']].map(([name, label]) => <label className="field" key={name}><span>{label}</span><input required value={values[name] || ''} type={name.includes('time') ? 'time' : 'number'} min={!name.includes('time') ? 1 : undefined} max={name === 'weekday' ? 5 : undefined} onChange={(event) => setValues({ ...values, [name]: event.target.value })} /></label>)}
        <label className="field"><span>Sala (opcional)</span><input value={values.room || ''} onChange={(event) => setValues({ ...values, room: event.target.value })} /></label>
        <button className="button" disabled={busy}>{busy ? 'Salvando…' : 'Criar alocação'}</button>
      </form>}
      <div className="panel table-panel"><div className="table-heading"><h2>Horários da turma</h2><input className="search" placeholder="ID da turma" value={classId} onChange={(event) => setClassId(event.target.value)} /></div>
        {loading ? <div className="state-message">Carregando horários…</div> : <DataTable rows={records} columns={Object.keys(records[0] || { id: '', class_id: '', subject_id: '', teacher_id: '', weekday: '', start_time: '', end_time: '', room: '' }).map((key) => [key, key])} />}
      </div>
    </div>
    <div className="report-block"><TeacherSchedulePanel refreshKey={version} /></div>
  </section>;
}

export function EnrollmentsPage() {
  const [records, setRecords] = useState([]);
  const [values, setValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canWrite = useCanWrite('enrollments');
  const load = useCallback(async () => {
    setLoading(true);
    try { setRecords(recordsFrom(await http.get('/api/academic/enrollments'))); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await http.post('/api/academic/enrollments', values); setValues({}); setMessage('Matrícula criada com sucesso.'); await load(); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }
  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">VIDA ESCOLAR</p><h1>Matrículas</h1></div><button className="button button-secondary" type="button" onClick={load}>Atualizar</button></div>
    <ErrorMessage>{error}</ErrorMessage>{message && <div className="alert alert-success">{message}</div>}
    <div className={`content-grid${canWrite ? '' : ' content-grid-single'}`}>
      {canWrite && <form className="panel form-panel" onSubmit={submit}><h2>Nova matrícula</h2>
        {[['studentId', 'ID do aluno'], ['classId', 'ID da turma'], ['enrollmentDate', 'Data da matrícula', 'date']].map(([name, label, type]) => <label className="field" key={name}><span>{label}</span><input required type={type || 'text'} value={values[name] || ''} onChange={(event) => setValues({ ...values, [name]: event.target.value })} /></label>)}
        <button className="button" disabled={busy}>{busy ? 'Salvando…' : 'Matricular aluno'}</button>
      </form>}
      <div className="panel table-panel"><h2>Matrículas registradas</h2>{loading ? <div className="state-message">Carregando matrículas…</div> : <DataTable rows={records} columns={Object.keys(records[0] || { id: '', studentId: '', classId: '', enrollmentDate: '', status: '' }).map((key) => [key, key])} />}</div>
    </div>
  </section>;
}

export function GradesPage() {
  const [enrollments, setEnrollments] = useState([]);
  const [records, setRecords] = useState([]);
  const [selected, setSelected] = useState('');
  const [values, setValues] = useState({});
  const [editing, setEditing] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canWrite = useCanWrite('grades');

  const loadEnrollments = useCallback(async () => {
    try {
      const items = recordsFrom(await http.get('/api/academic/enrollments'));
      setEnrollments(items);
      if (!selected && items.length) setSelected(String(items[0].id));
    } catch (requestError) { setError(requestError.message); setLoading(false); }
  }, [selected]);
  useEffect(() => { loadEnrollments(); }, [loadEnrollments]);
  const loadGrades = useCallback(async () => {
    if (!selected) { setRecords([]); setLoading(false); return; }
    setLoading(true);
    try { setRecords(recordsFrom(await http.get(`/api/academic/grades?enrollmentId=${encodeURIComponent(selected)}`))); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [selected]);
  useEffect(() => { loadGrades(); }, [loadGrades]);

  const average = useMemo(() => {
    const totals = records.reduce((result, item) => {
      const score = Number(item.value ?? item.grade ?? item.score);
      const weight = Number(item.weight ?? 1);
      if (Number.isFinite(score) && Number.isFinite(weight) && weight > 0) {
        result.weightedScore += score * weight;
        result.weight += weight;
      }
      return result;
    }, { weightedScore: 0, weight: 0 });
    return totals.weight ? (totals.weightedScore / totals.weight).toFixed(2) : '—';
  }, [records]);

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    const payload = { ...values, weight: values.weight ?? 1, enrollmentId: selected };
    try {
      if (editing) await http.put(`/api/academic/grades/${encodeURIComponent(editing)}`, payload);
      else await http.post('/api/academic/grades', payload);
      setValues({}); setEditing(''); setMessage(editing ? 'Nota atualizada.' : 'Nota registrada.');
      await loadGrades();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }
  function edit(record) {
    setEditing(String(record.id));
    setValues({ value: record.value ?? record.grade ?? record.score ?? '', subject: record.subject ?? '', weight: record.weight ?? 1 });
  }
  async function remove(record) {
    if (!window.confirm('Excluir esta nota?')) return;
    try { await http.delete(`/api/academic/grades/${encodeURIComponent(record.id)}`); setMessage('Nota excluída.'); await loadGrades(); }
    catch (requestError) { setError(requestError.message); }
  }
  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">ACOMPANHAMENTO</p><h1>Notas</h1></div><span className="average-badge">Média <strong>{average}</strong></span></div>
    <ErrorMessage>{error}</ErrorMessage>{message && <div className="alert alert-success">{message}</div>}
    <div className="panel selection-panel"><label className="field"><span>Selecione a matrícula</span><select value={selected} onChange={(event) => setSelected(event.target.value)}><option value="">Selecione uma matrícula</option>{enrollments.map((item) => <option value={item.id} key={item.id}>#{item.id} · aluno {item.studentName || item.studentId || item.student_id || '—'} · turma {item.className || item.classId || item.course_id || '—'}</option>)}</select></label></div>
    <div className={`content-grid${canWrite ? '' : ' content-grid-single'}`}>
      {canWrite && <form className="panel form-panel" onSubmit={submit}><h2>{editing ? 'Editar nota' : 'Lançar nota'}</h2>
        <label className="field"><span>Avaliação</span><input value={values.subject || ''} onChange={(event) => setValues({ ...values, subject: event.target.value })} /></label>
        <label className="field"><span>Peso</span><input required type="number" min="0.001" step="0.001" value={values.weight ?? 1} onChange={(event) => setValues({ ...values, weight: event.target.value })} /></label>
        <label className="field"><span>Nota</span><input required type="number" step="0.01" value={values.value ?? ''} onChange={(event) => setValues({ ...values, value: event.target.value })} /></label>
        <div className="form-actions"><button className="button" disabled={busy || !selected}>{busy ? 'Salvando…' : editing ? 'Salvar nota' : 'Registrar nota'}</button>{editing && <button className="button button-quiet" onClick={() => { setEditing(''); setValues({}); }} type="button">Cancelar</button>}</div>
      </form>}
      <div className="panel table-panel"><h2>Notas da matrícula</h2>{loading ? <div className="state-message">Carregando notas…</div> : records.length === 0 ? <div className="state-message">Nenhuma nota cadastrada.</div> : <div className="table-scroll"><table><thead><tr><th>Avaliação</th><th>Nota</th><th>Peso</th>{canWrite && <th>Ações</th>}</tr></thead><tbody>{records.map((record) => <tr key={record.id}><td>{record.subject || '—'}</td><td>{record.value ?? record.grade ?? record.score ?? '—'}</td><td>{record.weight ?? '—'}</td>{canWrite && <td className="row-actions"><button className="text-button" onClick={() => edit(record)} type="button">Editar</button><button className="text-button danger-text" onClick={() => remove(record)} type="button">Excluir</button></td>}</tr>)}</tbody></table></div>}</div>
    </div>
  </section>;
}

export function AttendancePage() {
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10));
  const [studentIds, setStudentIds] = useState('');
  const [status, setStatus] = useState('present');
  const [academicYear, setAcademicYear] = useState(() => String(new Date().getFullYear()));
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canWrite = useCanWrite('attendance');
  const canRunSessions = useCanWrite('attendanceSessions');
  async function loadSummary(event) {
    event?.preventDefault();
    if (!classId) return;
    setError('');
    try {
      const params = new URLSearchParams({ classId, date });
      if (/^\d{4}$/.test(academicYear)) params.set('academic_year', academicYear);
      setSummary(await http.get(`/api/academic/attendance/summary?${params.toString()}`));
    } catch (requestError) { setError(requestError.message); }
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    const ids = studentIds.split(/[,\s]+/).map((id) => id.trim()).filter(Boolean);
    try {
      await http.post('/api/academic/attendance', { classId, date, records: ids.map((studentId) => ({ studentId, status })) });
      setMessage(`${ids.length} registro(s) de frequência enviado(s).`);
      await loadSummary();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }
  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">PRESENÇA E PARTICIPAÇÃO</p><h1>Frequência</h1></div></div>
    <ErrorMessage>{error}</ErrorMessage>{message && <div className="alert alert-success">{message}</div>}
    {canRunSessions && <QrAttendancePanel onClosed={(session) => { if (String(session.course_id) === String(classId)) loadSummary(); }} />}
    <div className={`content-grid${canWrite ? '' : ' content-grid-single'}`}>
      {canWrite && <form className="panel form-panel" onSubmit={submit}><h2>Registro em lote</h2>
        <label className="field"><span>ID da turma</span><input required value={classId} onChange={(event) => setClassId(event.target.value)} /></label>
        <label className="field"><span>Data</span><input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label className="field"><span>IDs dos alunos (separados por vírgula ou espaço)</span><textarea required rows="3" value={studentIds} onChange={(event) => setStudentIds(event.target.value)} /></label>
        <label className="field"><span>Registro</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="present">Presente</option><option value="absent">Ausente</option><option value="justified">Falta justificada</option></select></label>
        <button className="button" disabled={busy}>{busy ? 'Enviando…' : 'Registrar frequência'}</button>
      </form>}
      <div className="panel table-panel"><div className="table-heading"><h2>Resumo de frequência</h2>{!canWrite && <><input className="search" placeholder="ID da turma" value={classId} onChange={(event) => setClassId(event.target.value)} /><input className="search" type="date" aria-label="Data" value={date} onChange={(event) => setDate(event.target.value)} /></>}<input className="search search-narrow" type="number" min="2000" max="2100" aria-label="Ano letivo" placeholder="Ano letivo" title="Ano letivo" value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} /><button className="button button-secondary" type="button" onClick={loadSummary}>Consultar</button></div>
        {!summary ? <div className="state-message">Informe a turma e consulte para ver o resumo diário.</div> : typeof summary === 'object' && !Array.isArray(summary) ? <div className="summary-grid">{Object.entries(summary).map(([key, value]) => <div className="summary-item" key={key}><span>{key}</span><strong>{String(value)}</strong></div>)}</div> : <DataTable rows={recordsFrom(summary)} columns={Object.keys(recordsFrom(summary)[0] || {}).map((key) => [key, key])} /> }
      </div>
    </div>
  </section>;
}

function PersonalNotifications() {
  const { connected, latest, markRead, refreshUnread, unread } = useNotifications();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { setRecords(recordsFrom(await http.get('/api/notifications/mine?limit=100'))); setError(null); }
    catch (requestError) { setError(requestError); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); refreshUnread(); }, [load, refreshUnread, connected]);
  const merged = useMemo(() => {
    const live = new Map(latest.map((item) => [String(item.id), item]));
    const known = new Set(records.map((item) => String(item.id)));
    const fromServer = records.map((item) => (live.get(String(item.id))?.read_at ? { ...item, read_at: live.get(String(item.id)).read_at } : item));
    return [...latest.filter((item) => !known.has(String(item.id))), ...fromServer];
  }, [latest, records]);
  const unreadItems = merged.filter((item) => !item.read_at);

  async function readAll() {
    setBusy(true);
    try { await markRead(); setRecords((current) => current.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() }))); }
    catch (requestError) { setError(requestError); }
    finally { setBusy(false); }
  }
  async function readOne(item) {
    if (item.read_at) return;
    try { await markRead([item.id]); setRecords((current) => current.map((record) => (String(record.id) === String(item.id) ? { ...record, read_at: new Date().toISOString() } : record))); }
    catch { /* tenta de novo no próximo clique */ }
  }

  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">COMUNICAÇÃO</p><h1>Notificações</h1></div>
      <div className="heading-actions">
        <span className={`status-pill status-inline ${connected ? 'status-ok' : 'status-down'}`}>{connected ? 'Ao vivo' : 'Reconectando…'}</span>
        <button className="button button-secondary" type="button" disabled={busy || (unreadItems.length === 0 && unread === 0)} onClick={readAll}>Marcar todas como lidas</button>
      </div>
    </div>
    {isUnverifiedError(error) ? <EmailNotVerifiedState /> : <>
      <ErrorMessage>{error?.message}</ErrorMessage>
      <div className="panel table-panel"><h2>Avisos sobre os alunos {unreadItems.length > 0 && <span className="count-chip">{unreadItems.length} não lida(s)</span>}</h2>
        {loading ? <div className="state-message">Carregando…</div> : merged.length === 0 ? <div className="state-message">Nenhuma notificação por enquanto. Avisos de faltas, notas e matrícula aparecerão aqui.</div> : <div className="notification-list">{merged.map((item) => <article className={`notification-item${item.read_at ? '' : ' notification-unread'}`} key={item.id}>
          <div><h3>{!item.read_at && <span className="unread-dot" aria-label="Não lida" />}{item.title || 'Notificação'}</h3><p>{item.message}</p><small>{formatDateTime(item.created_at)}</small></div>
          {!item.read_at && <button className="text-button" type="button" onClick={() => readOne(item)}>Marcar como lida</button>}
        </article>)}</div>}
      </div>
    </>}
  </section>;
}

export function NotificationsPage() {
  const { mode } = useNotifications();
  return mode === 'personal' ? <PersonalNotifications /> : <StaffNotifications />;
}

function StaffNotifications() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    try { setRecords(recordsFrom(await http.get('/api/notifications'))); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, []);
  const { connected, latest, markSeen } = useNotifications();
  useEffect(() => { load(); }, [load, connected]);
  const newest = latest[0]?.event_id;
  useEffect(() => { markSeen(); }, [markSeen, newest]);
  const merged = useMemo(() => {
    const known = new Set(records.map((item) => item.event_id));
    return [...latest.filter((item) => !known.has(item.event_id)), ...records];
  }, [latest, records]);
  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">COMUNICAÇÃO</p><h1>Notificações</h1></div><span className={`status-pill ${connected ? 'status-ok' : 'status-down'}`}>{connected ? 'Ao vivo' : 'Reconectando…'}</span></div>
    <ErrorMessage>{error}</ErrorMessage>
    <div className="panel table-panel"><h2>Eventos recebidos</h2>
      {loading ? <div className="state-message">Carregando…</div> : merged.length === 0 ? <div className="state-message">Nenhuma notificação recebida.</div> : <div className="notification-list">{merged.map((item) => <article className="notification-item" key={item.event_id}><div><h3>{item.type || 'Notificação'}</h3><p>{item.message}</p><small>{item.occurred_at || item.received_at || ''}</small></div></article>)}</div>}
    </div>
  </section>;
}
