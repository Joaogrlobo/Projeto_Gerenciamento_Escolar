import { Fragment, useCallback, useEffect, useState } from 'react';
import { http } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { canWrite } from '../auth/permissions';
import { classLabel, ErrorMessage, ExportButtons, formatDate, formatNumber, formatPercent, Tabs, useClasses } from '../components/common';

const CURRENT_YEAR = new Date().getFullYear();
const MINIMUM_ATTENDANCE = 75;
const MINIMUM_AVERAGE = 6;

function useReport(path, params) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value !== undefined && value !== null && value !== false)).toString();
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await http.get(`${path}${query ? `?${query}` : ''}`)); setError(''); }
    catch (requestError) { setError(requestError.message); setData(null); }
    finally { setLoading(false); }
  }, [path, query]);
  useEffect(() => { load(); }, [load]);
  return { data, loading, error, setError, load };
}

function Kpi({ label, value, alert = false, hint }) {
  return <div className={`panel kpi-tile${alert ? ' kpi-alert' : ''}`}><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</div>;
}

function OverviewTab({ year }) {
  const { data, loading, error, setError } = useReport('/api/academic/reports/overview', { academic_year: year });
  const totals = data?.totals || {};
  return <>
    <div className="section-toolbar"><h2>Visão geral {data?.academic_year || year}</h2><ExportButtons path="/api/academic/reports/overview" params={{ academic_year: year }} filename={`visao-geral-${year}`} onError={setError} /></div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading ? <div className="state-message">Carregando indicadores…</div> : data && <>
      <div className="kpi-grid">
        <Kpi label="Alunos" value={totals.students ?? '—'} />
        <Kpi label="Matrículas ativas" value={totals.active_enrollments ?? '—'} />
        <Kpi label="Notas lançadas" value={totals.grades ?? '—'} />
        <Kpi label="Registros de frequência" value={totals.attendance_records ?? '—'} />
        <Kpi label="Média geral" value={formatNumber(data.overall_average)} alert={Number(data.overall_average) < MINIMUM_AVERAGE} hint={`Mínimo ${formatNumber(MINIMUM_AVERAGE)}`} />
        <Kpi label="Frequência geral" value={formatPercent(data.attendance_percentage)} alert={Number(data.attendance_percentage) < MINIMUM_ATTENDANCE} hint={`Mínimo ${MINIMUM_ATTENDANCE}%`} />
      </div>
      <div className="report-columns">
        <div className="panel table-panel"><h2>Turmas</h2>
          {!(data.classes || []).length ? <div className="state-message">Nenhuma turma com dados.</div> : <div className="table-scroll"><table>
            <thead><tr><th>Turma</th><th>Matriculados</th><th>Média</th><th>Frequência</th></tr></thead>
            <tbody>{data.classes.map((item) => <tr key={item.class_id}><td>{item.class_name || `Turma ${item.class_id}`}</td><td>{item.enrolled ?? '—'}</td>
              <td className={Number(item.average) < MINIMUM_AVERAGE ? 'cell-alert' : ''}>{formatNumber(item.average)}</td>
              <td className={Number(item.attendance_percentage) < MINIMUM_ATTENDANCE ? 'cell-alert' : ''}>{formatPercent(item.attendance_percentage)}</td></tr>)}</tbody>
          </table></div>}
        </div>
        <div className="panel table-panel"><h2>Disciplinas</h2>
          {!(data.subjects || []).length ? <div className="state-message">Nenhuma nota lançada.</div> : <div className="table-scroll"><table>
            <thead><tr><th>Disciplina</th><th>Notas</th><th>Média</th></tr></thead>
            <tbody>{data.subjects.map((item) => <tr key={item.subject}><td>{item.subject || 'Sem disciplina'}</td><td>{item.grade_count ?? '—'}</td>
              <td className={Number(item.average) < MINIMUM_AVERAGE ? 'cell-alert' : ''}>{formatNumber(item.average)}</td></tr>)}</tbody>
          </table></div>}
        </div>
      </div>
      <div className="panel table-panel report-block"><h2>Alunos em risco <span className="count-chip">{(data.at_risk || []).length}</span></h2>
        {!(data.at_risk || []).length ? <div className="state-message">Nenhum aluno abaixo da média ou da frequência mínima.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Aluno</th><th>Matrícula</th><th>Turma</th><th>Média</th><th>Frequência</th><th>Motivos</th></tr></thead>
          <tbody>{data.at_risk.map((item) => <tr key={`${item.student_id}-${item.class_name}`} className="row-alert"><td>{item.student_name || `Aluno ${item.student_id}`}</td><td>{item.registration || '—'}</td><td>{item.class_name || '—'}</td>
            <td>{formatNumber(item.average)}</td><td>{formatPercent(item.attendance_percentage)}</td>
            <td><div className="chip-list">{(item.reasons || []).map((reason) => <span className="tag tag-danger" key={reason}>{reason}</span>)}</div></td></tr>)}</tbody>
        </table></div>}
      </div>
    </>}
  </>;
}

function AttendanceTab({ year }) {
  const classes = useClasses();
  const [form, setForm] = useState({ course_id: '', start_date: '', end_date: '', only_below_minimum: false });
  const [applied, setApplied] = useState(form);
  const [expanded, setExpanded] = useState(() => new Set());
  const params = { academic_year: year, ...applied, only_below_minimum: applied.only_below_minimum ? 'true' : '' };
  const { data, loading, error, setError } = useReport('/api/academic/reports/attendance', params);
  const rows = data?.rows || [];
  const totals = data?.totals || {};
  const minimum = data?.minimum ?? MINIMUM_ATTENDANCE;

  function toggle(key) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  return <>
    <form className="panel filter-bar" onSubmit={(event) => { event.preventDefault(); setApplied(form); }}>
      <label className="field"><span>Turma</span><select value={form.course_id} onChange={(event) => setForm({ ...form, course_id: event.target.value })}>
        <option value="">Todas as turmas</option>{classes.map((item) => <option key={item.id} value={item.id}>{classLabel(item)}</option>)}
      </select></label>
      <label className="field"><span>De</span><input type="date" value={form.start_date} onChange={(event) => setForm({ ...form, start_date: event.target.value })} /></label>
      <label className="field"><span>Até</span><input type="date" min={form.start_date || undefined} value={form.end_date} onChange={(event) => setForm({ ...form, end_date: event.target.value })} /></label>
      <label className="check-field"><input type="checkbox" checked={form.only_below_minimum} onChange={(event) => setForm({ ...form, only_below_minimum: event.target.checked })} /><span>Somente abaixo de {minimum}%</span></label>
      <button className="button" type="submit">Aplicar filtros</button>
    </form>
    <div className="section-toolbar"><h2>Relatório de frequência</h2><ExportButtons path="/api/academic/reports/attendance" params={params} filename={`frequencia-${year}`} onError={setError} /></div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading ? <div className="state-message">Carregando frequência…</div> : data && <>
      <div className="kpi-grid">
        <Kpi label="Alunos" value={totals.students ?? rows.length} />
        <Kpi label="Abaixo do mínimo" value={totals.below_minimum ?? rows.filter((row) => row.below_minimum).length} alert={Number(totals.below_minimum) > 0} />
        <Kpi label="Aulas registradas" value={totals.total ?? '—'} />
        <Kpi label="Faltas" value={totals.absent ?? '—'} />
        <Kpi label="Atrasos" value={totals.late ?? '—'} />
        <Kpi label="Frequência geral" value={formatPercent(totals.attendance_percentage)} alert={Number(totals.attendance_percentage) < minimum} />
      </div>
      <div className="panel table-panel">
        {rows.length === 0 ? <div className="state-message">Nenhum registro de frequência para os filtros escolhidos.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Aluno</th><th>Matrícula</th><th>Turma</th><th>Aulas</th><th>Presenças</th><th>Faltas</th><th>Atrasos</th><th>Justificadas</th><th>Frequência</th><th>Datas das faltas</th></tr></thead>
          <tbody>{rows.map((row) => {
            const key = `${row.student_id}-${row.course_id}`;
            const dates = row.absence_dates || [];
            const open = expanded.has(key);
            return <Fragment key={key}>
              <tr className={row.below_minimum ? 'row-alert' : ''}>
                <td>{row.student_name || `Aluno ${row.student_id}`}</td><td>{row.registration || '—'}</td><td>{row.class_name || (row.course_id ? `Turma ${row.course_id}` : '—')}</td>
                <td>{row.total}</td><td>{row.present}</td><td>{row.absent}</td><td>{row.late}</td><td>{row.excused}</td>
                <td><strong>{formatPercent(row.attendance_percentage)}</strong>{row.below_minimum && <span className="tag tag-danger tag-inline">abaixo de {minimum}%</span>}</td>
                <td>{dates.length === 0 ? '—' : <button className="text-button" type="button" aria-expanded={open} onClick={() => toggle(key)}>{open ? 'Ocultar' : `Ver ${dates.length} data(s)`}</button>}</td>
              </tr>
              {open && <tr className="row-detail"><td colSpan={10}><div className="chip-list">{dates.map((date) => <span className="tag" key={date}>{formatDate(date)}</span>)}</div></td></tr>}
            </Fragment>;
          })}</tbody>
        </table></div>}
      </div>
    </>}
  </>;
}

function TeachersTab({ year, ownOnly }) {
  const { data, loading, error, setError } = useReport('/api/academic/reports/teachers', { academic_year: year });
  const teachers = Array.isArray(data) ? data : data ? [data] : [];
  return <>
    <div className="section-toolbar"><h2>{ownOnly ? 'Meu desempenho' : 'Professores'}</h2><ExportButtons path="/api/academic/reports/teachers" params={{ academic_year: year }} filename={`professores-${year}`} onError={setError} /></div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading ? <div className="state-message">Carregando professores…</div> : teachers.length === 0 ? <div className="panel state-message">{ownOnly ? 'Não encontramos um cadastro de professor com o seu e-mail.' : 'Nenhum professor com dados neste ano letivo.'}</div> : <div className="teacher-grid">
      {teachers.map((teacher) => <article className="panel teacher-card" key={teacher.teacher_id}>
        <header className="teacher-heading">
          <span className="avatar avatar-light" aria-hidden="true">{String(teacher.teacher_name || '?').slice(0, 1).toUpperCase()}</span>
          <div><h3>{teacher.teacher_name}</h3><p className="muted">{teacher.email || '—'}</p></div>
        </header>
        {(teacher.subjects || []).length > 0 && <div className="chip-list">{teacher.subjects.map((subject) => <span className="tag" key={subject}>{subject}</span>)}</div>}
        <div className="kpi-row">
          <div className={`kpi-mini${Number(teacher.average) < MINIMUM_AVERAGE ? ' kpi-alert' : ''}`}><span>Média</span><strong>{formatNumber(teacher.average)}</strong></div>
          <div className="kpi-mini"><span>Aprovação</span><strong>{formatPercent(teacher.approval_rate)}</strong></div>
          <div className={`kpi-mini${Number(teacher.attendance_percentage) < MINIMUM_ATTENDANCE ? ' kpi-alert' : ''}`}><span>Frequência</span><strong>{formatPercent(teacher.attendance_percentage)}</strong></div>
          <div className="kpi-mini"><span>Turmas</span><strong>{teacher.classes_count ?? '—'}</strong></div>
          <div className="kpi-mini"><span>Alunos</span><strong>{teacher.students_count ?? '—'}</strong></div>
          <div className="kpi-mini"><span>Notas lançadas</span><strong>{teacher.grades_posted ?? '—'}</strong></div>
        </div>
        {(teacher.allocations || []).length > 0 && <div className="table-scroll"><table>
          <thead><tr><th>Turma</th><th>Disciplina</th><th>Alunos</th><th>Notas</th><th>Média</th><th>Aprovação</th><th>Frequência</th></tr></thead>
          <tbody>{teacher.allocations.map((item, index) => <tr key={`${item.class_id}-${item.subject}-${index}`}>
            <td>{item.class_name || `Turma ${item.class_id}`}</td><td>{item.subject || '—'}</td><td>{item.students ?? '—'}</td><td>{item.grade_count ?? '—'}</td>
            <td className={Number(item.average) < MINIMUM_AVERAGE ? 'cell-alert' : ''}>{formatNumber(item.average)}</td><td>{formatPercent(item.approval_rate)}</td>
            <td className={Number(item.attendance_percentage) < MINIMUM_ATTENDANCE ? 'cell-alert' : ''}>{formatPercent(item.attendance_percentage)}</td>
          </tr>)}</tbody>
        </table></div>}
      </article>)}
    </div>}
  </>;
}

export default function ReportsPage() {
  const { user } = useAuth();
  const fullAccess = canWrite(user, 'reportsOverview');
  const tabs = [
    ...(fullAccess ? [{ id: 'overview', label: 'Visão geral' }] : []),
    { id: 'attendance', label: 'Frequência' },
    { id: 'teachers', label: fullAccess ? 'Professores' : 'Meu desempenho' },
  ];
  const [tab, setTab] = useState(tabs[0].id);
  const [yearInput, setYearInput] = useState(String(CURRENT_YEAR));
  const year = /^\d{4}$/.test(yearInput) ? yearInput : String(CURRENT_YEAR);

  return <section className="page">
    <div className="page-heading">
      <div><p className="eyebrow">INDICADORES</p><h1>Relatórios</h1></div>
      <label className="field inline-field"><span>Ano letivo</span><input type="number" min="2000" max="2100" value={yearInput} onChange={(event) => setYearInput(event.target.value)} /></label>
    </div>
    <Tabs tabs={tabs} active={tab} onChange={setTab} label="Relatórios" />
    <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {tab === 'overview' && fullAccess && <OverviewTab year={year} />}
      {tab === 'attendance' && <AttendanceTab year={year} />}
      {tab === 'teachers' && <TeachersTab year={year} ownOnly={!fullAccess} />}
    </div>
  </section>;
}
