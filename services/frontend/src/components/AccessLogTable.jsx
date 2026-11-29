// Registro de operações com dados pessoais de alunos (LGPD, art. 37), visível só para a administração.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { http } from '../api/client';
import { ErrorMessage, formatDateTime } from './common';

export const ACCESS_ACTIONS = {
  view: 'Consultou a ficha',
  export: 'Exportou a lista',
  update: 'Alterou o cadastro',
  delete: 'Excluiu o aluno',
  anonymize: 'Anonimizou o aluno',
  document_upload: 'Enviou documento',
  document_download: 'Baixou documento',
  document_delete: 'Excluiu documento',
};
const ROLE_LABELS = { admin: 'Administrador', teacher: 'Professor', staff: 'Secretaria' };
const FIELD_LABELS = { name: 'nome', birth_date: 'nascimento', address: 'endereço', contact: 'contato', class_name: 'turma', active: 'situação', email: 'e-mail' };

function describe(entry) {
  const details = entry.details || {};
  if (entry.action === 'export') {
    const filters = [details.q && `busca "${details.q}"`, details.class_name && `turma ${details.class_name}`].filter(Boolean).join(', ');
    return `${String(details.format || '').toUpperCase()} com ${details.count ?? '?'} aluno(s)${filters ? ` · ${filters}` : ''}`;
  }
  if (entry.action === 'update') return (details.fields || []).map((field) => FIELD_LABELS[field] || field).join(', ') || '—';
  if (details.document_id) return `documento #${details.document_id}${details.kind ? ` (${details.kind})` : ''}`;
  return '—';
}

export default function AccessLogTable({ studentId, showStudent = true }) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const query = new URLSearchParams({ page: String(page), page_size: '25' });
    if (studentId) query.set('student_id', String(studentId));
    if (action) query.set('action', action);
    try {
      const result = await http.get(`/api/students/access-log?${query.toString()}`);
      setRows(result?.items || []);
      setMeta({ total: result?.total ?? 0, totalPages: Math.max(1, result?.total_pages ?? 1) });
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [page, action, studentId]);
  useEffect(() => { load(); }, [load]);

  return <div className="panel table-panel">
    <div className="table-heading">
      <h2>Registro de acessos a dados pessoais</h2>
      <label className="field filter-field"><span>Operação</span>
        <select value={action} onChange={(event) => { setAction(event.target.value); setPage(1); }}>
          <option value="">Todas</option>
          {Object.entries(ACCESS_ACTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading ? <div className="state-message">Carregando registro…</div> : rows.length === 0 ? <div className="state-message">Nenhuma operação registrada.</div> : <div className="table-scroll"><table>
      <thead><tr><th>Quando</th><th>Quem</th><th>Operação</th>{showStudent && <th>Aluno</th>}<th>Detalhes</th></tr></thead>
      <tbody>{rows.map((entry) => <tr key={entry.id}>
        <td>{formatDateTime(entry.created_at)}</td>
        <td>{ROLE_LABELS[entry.actor_role] || entry.actor_role}{entry.actor_id ? ` #${entry.actor_id}` : ''}</td>
        <td>{ACCESS_ACTIONS[entry.action] || entry.action}</td>
        {showStudent && <td>{entry.student_id ? <Link to={`/students/${entry.student_id}`}>#{entry.student_id}</Link> : '—'}</td>}
        <td className="cell-wrap">{describe(entry)}</td>
      </tr>)}</tbody>
    </table></div>}
    {meta && meta.total > 0 && <div className="pager" role="navigation" aria-label="Paginação">
      <span className="pager-info">{meta.total} registro(s) · Página {Math.min(page, meta.totalPages)} de {meta.totalPages}</span>
      <div className="pager-controls">
        <button className="button button-secondary" type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>‹ Anterior</button>
        <button className="button button-secondary" type="button" disabled={loading || page >= meta.totalPages} onClick={() => setPage(page + 1)}>Próxima ›</button>
      </div>
    </div>}
  </div>;
}
