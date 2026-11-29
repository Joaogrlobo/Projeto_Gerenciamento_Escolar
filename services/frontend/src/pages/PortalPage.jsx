import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { download, http } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { roleOf } from '../auth/permissions';
import { EmailNotVerifiedState, isUnverifiedError } from '../components/EmailVerification';
import HistoryView from '../components/HistoryView';
import { AttendanceStatus, ErrorMessage, formatDate, formatNumber, formatPercent, percentOf, recordsFrom } from '../components/common';

function StudentCard({ item, active, onSelect }) {
  const student = item.student || {};
  const attendance = percentOf(item.attendance);
  return <button type="button" className={`panel portal-card${active ? ' portal-card-active' : ''}`} aria-pressed={active} onClick={onSelect}>
    <span className="profile-avatar" aria-hidden="true">{String(student.name || '?').slice(0, 1).toUpperCase()}</span>
    <span className="portal-card-body">
      <strong>{student.name || `Aluno ${student.id}`}</strong>
      <small>{[student.class_name, student.registration && `Matrícula ${student.registration}`].filter(Boolean).join(' · ') || '—'}</small>
    </span>
    <span className="portal-card-metrics">
      <span className={Number(item.average) < 6 ? 'metric-alert' : ''}><small>Média</small><strong>{formatNumber(item.average)}</strong></span>
      <span className={Number(attendance) < 75 ? 'metric-alert' : ''}><small>Frequência</small><strong>{formatPercent(attendance)}</strong></span>
    </span>
  </button>;
}

function StudentPanel({ studentId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    http.get(`/api/academic/portal/students/${encodeURIComponent(studentId)}`)
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((requestError) => { if (active) { setData(null); setError(requestError.status === 403 ? 'Você não tem acesso aos dados deste aluno.' : requestError.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId]);

  async function getPdf() {
    setBusy(true); setError('');
    try { await download(`/api/academic/students/${encodeURIComponent(studentId)}/history?format=pdf`, `historico-${data?.student?.registration || studentId}.pdf`); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  if (loading) return <div className="state-message">Carregando dados do aluno…</div>;
  if (!data) return <ErrorMessage>{error}</ErrorMessage>;
  const grades = recordsFrom(data.recent_grades);
  const attendance = recordsFrom(data.recent_attendance);
  const summary = typeof data.attendance === 'object' && data.attendance ? data.attendance : {};
  const attendancePercent = percentOf(data.attendance);

  return <>
    <ErrorMessage>{error}</ErrorMessage>
    <div className="section-toolbar"><h2>{data.student?.name}</h2><button className="button button-secondary" type="button" disabled={busy} onClick={getPdf}>{busy ? 'Gerando…' : 'Baixar histórico (PDF)'}</button></div>
    <div className="kpi-grid">
      <div className={`panel kpi-tile${Number(data.average) < 6 ? ' kpi-alert' : ''}`}><span>Média do ano</span><strong>{formatNumber(data.average)}</strong><small>Mínimo 6,0</small></div>
      <div className={`panel kpi-tile${Number(attendancePercent) < 75 ? ' kpi-alert' : ''}`}><span>Frequência</span><strong>{formatPercent(attendancePercent)}</strong><small>Mínimo 75%</small></div>
      <div className="panel kpi-tile"><span>Faltas</span><strong>{summary.absent ?? '—'}</strong></div>
      <div className="panel kpi-tile"><span>Atrasos</span><strong>{summary.late ?? '—'}</strong></div>
    </div>
    <div className="report-columns">
      <div className="panel table-panel"><h2>Notas recentes</h2>
        {grades.length === 0 ? <div className="state-message">Nenhuma nota lançada ainda.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Data</th><th>Disciplina</th><th>Nota</th><th>Peso</th></tr></thead>
          <tbody>{grades.map((grade, index) => <tr key={grade.id ?? index}><td>{formatDate(grade.created_at)}</td><td>{grade.subject || '—'}</td>
            <td className={Number(grade.value) < 6 ? 'cell-alert' : ''}><strong>{formatNumber(grade.value)}</strong></td><td>{grade.weight ?? '—'}</td></tr>)}</tbody>
        </table></div>}
      </div>
      <div className="panel table-panel"><h2>Frequência recente</h2>
        {attendance.length === 0 ? <div className="state-message">Nenhum registro de frequência ainda.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Data</th><th>Situação</th></tr></thead>
          <tbody>{attendance.map((record, index) => <tr key={record.id ?? `${record.attendance_date}-${index}`}><td>{formatDate(record.attendance_date || record.date)}</td><td><AttendanceStatus value={record.status} /></td></tr>)}</tbody>
        </table></div>}
      </div>
    </div>
    <div className="page-heading section-heading"><div><p className="eyebrow">VIDA ESCOLAR</p><h2>Histórico acadêmico</h2></div></div>
    <HistoryView history={data.history} compact />
  </>;
}

export default function PortalPage() {
  const { token, user, displayName } = useAuth();
  const [students, setStudents] = useState([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const isParent = roleOf(user) === 'parent';

  useEffect(() => {
    let active = true;
    setLoading(true);
    http.get('/api/academic/portal/students')
      .then((result) => {
        if (!active) return;
        const items = recordsFrom(result);
        setStudents(items);
        setError(null);
        setSelected((current) => current || (items[0]?.student?.id ? String(items[0].student.id) : ''));
      })
      .catch((requestError) => { if (active) { setStudents([]); setError(requestError); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  return <section className="page">
    <div className="welcome-card">
      <div><p className="eyebrow">{isParent ? 'PORTAL DA FAMÍLIA' : 'PORTAL DO ALUNO'}</p><h1>Olá, {displayName}</h1><p>{isParent ? 'Acompanhe notas, frequência e o histórico de quem está sob sua responsabilidade.' : 'Acompanhe suas notas, sua frequência e seu histórico escolar.'}</p></div>
      <div className="welcome-orbit">✦</div>
    </div>
    {!isParent && <div className="portal-shortcuts">
      <Link className="shortcut-card shortcut-inline" to="/checkin"><span>QR</span><h3>Registrar presença</h3><p>Leia o QR code da aula ou digite o código.</p></Link>
      <Link className="shortcut-card shortcut-inline" to="/calendar"><span>◫</span><h3>Calendário</h3><p>Provas, feriados e eventos da escola.</p></Link>
    </div>}
    {loading ? <div className="state-message">Carregando…</div>
      : isUnverifiedError(error) ? <EmailNotVerifiedState />
        : error ? <ErrorMessage>{error.message}</ErrorMessage>
          : students.length === 0 ? <div className="panel empty-state">
            <span className="empty-icon" aria-hidden="true">☺</span>
            <h2>Nenhum aluno vinculado ainda</h2>
            <p className="muted">Peça à secretaria para vincular seu e-mail {user?.email ? <strong>{user.email}</strong> : ''} {isParent ? 'como responsável do aluno' : 'ao seu cadastro de aluno'}. Assim que o vínculo for feito, as informações aparecem aqui.</p>
          </div>
            : <>
              <div className="page-heading section-heading"><div><p className="eyebrow">{isParent ? 'ALUNOS VINCULADOS' : 'MEU CADASTRO'}</p><h2>{isParent ? 'Escolha um aluno' : 'Resumo'}</h2></div></div>
              <div className="portal-grid">{students.map((item) => <StudentCard key={item.student?.id} item={item} active={String(item.student?.id) === selected} onSelect={() => setSelected(String(item.student?.id))} />)}</div>
              {selected && <div className="portal-detail"><StudentPanel key={selected} studentId={selected} /></div>}
            </>}
  </section>;
}
