// Histórico acadêmico por ano letivo (usado na ficha do aluno e no portal da família).
import { formatDate, formatNumber, formatPercent, SituationBadge } from './common';

const ENROLLMENT_STATUS = { active: 'Ativa', completed: 'Concluída', cancelled: 'Cancelada', canceled: 'Cancelada', transferred: 'Transferida' };

function YearCard({ year, compact }) {
  const attendance = year.attendance || {};
  const subjects = year.subjects || [];
  const enrollments = year.enrollments || [];
  const lowAverage = Number(year.overall_average) < 6;
  const lowAttendance = Number(attendance.attendance_percentage) < 75;
  return <article className="panel history-year">
    <header className="history-year-heading">
      <div><p className="eyebrow">ANO LETIVO</p><h3>{year.academic_year}</h3></div>
      <SituationBadge value={year.situation} />
    </header>
    <div className="kpi-row">
      <div className={`kpi-mini${lowAverage ? ' kpi-alert' : ''}`}><span>Média geral</span><strong>{formatNumber(year.overall_average)}</strong></div>
      <div className={`kpi-mini${lowAttendance ? ' kpi-alert' : ''}`}><span>Frequência</span><strong>{formatPercent(attendance.attendance_percentage)}</strong></div>
      <div className="kpi-mini"><span>Faltas</span><strong>{attendance.absent ?? '—'}</strong></div>
      <div className="kpi-mini"><span>Aulas registradas</span><strong>{attendance.total ?? '—'}</strong></div>
    </div>
    {!compact && enrollments.length > 0 && <p className="muted history-enrollments">
      {enrollments.map((item) => `${item.class_name || `Turma ${item.course_id}`} · ${ENROLLMENT_STATUS[item.status] || item.status || '—'}${item.enrollment_date ? ` desde ${formatDate(item.enrollment_date)}` : ''}`).join(' | ')}
    </p>}
    {subjects.length === 0 ? <div className="state-message state-compact">Nenhuma nota lançada neste ano.</div> : <div className="table-scroll"><table>
      <thead><tr><th>Disciplina</th>{!compact && <th>Notas</th>}<th>Avaliações</th><th>Média</th></tr></thead>
      <tbody>{subjects.map((subject) => <tr key={subject.subject}>
        <td>{subject.subject || 'Sem disciplina'}</td>
        {!compact && <td>{(subject.grades || []).map((grade) => `${formatNumber(grade.value)}${Number(grade.weight) !== 1 ? ` (peso ${Number(grade.weight).toLocaleString('pt-BR')})` : ''}`).join(', ') || '—'}</td>}
        <td>{subject.grade_count ?? (subject.grades || []).length}</td>
        <td className={Number(subject.average) < 6 ? 'cell-alert' : ''}><strong>{formatNumber(subject.average)}</strong></td>
      </tr>)}</tbody>
    </table></div>}
  </article>;
}

export default function HistoryView({ history, compact = false }) {
  const years = [...(history?.years || [])].sort((a, b) => Number(b.academic_year) - Number(a.academic_year));
  if (!years.length) return <div className="state-message">Ainda não há histórico acadêmico registrado.</div>;
  return <div className="history-grid">{years.map((year) => <YearCard key={year.academic_year} year={year} compact={compact} />)}</div>;
}
