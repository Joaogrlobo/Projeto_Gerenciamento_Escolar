import { useState } from 'react';
import { download, upload } from '../api/client';
import { ErrorMessage, formatBytes, SuccessMessage } from '../components/common';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const ENTITIES = [
  { key: 'subjects', label: 'Disciplinas' },
  { key: 'classes', label: 'Turmas' },
  { key: 'allocations', label: 'Horários' },
  { key: 'calendar', label: 'Calendário' },
];
const STATUS = {
  created: ['Criado', 'status-ok'],
  valid: ['Válido', 'status-info'],
  skipped: ['Já existia', 'status-neutral'],
  error: ['Erro', 'status-danger'],
};

export default function ImportPage() {
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function choose(event) {
    const selected = event.target.files?.[0] || null;
    setError(''); setMessage(''); setResult(null);
    if (selected && !/\.xlsx$/i.test(selected.name)) {
      setError('Envie uma planilha no formato .xlsx.');
      event.target.value = ''; setFile(null); return;
    }
    if (selected && selected.size > MAX_IMPORT_BYTES) {
      setError(`A planilha tem ${formatBytes(selected.size)}. O limite é 2 MB.`);
      event.target.value = ''; setFile(null); return;
    }
    setFile(selected);
  }

  async function getTemplate() {
    setBusy('template'); setError('');
    try { await download('/api/administrative/import/template', 'modelo-importacao.xlsx'); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  }

  async function send(dryRun) {
    if (!file) { setError('Selecione a planilha.'); return; }
    if (!dryRun && !window.confirm('Importar os registros da planilha? Registros já existentes serão ignorados.')) return;
    setBusy(dryRun ? 'dry' : 'import'); setError(''); setMessage('');
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await upload(`/api/administrative/import?dry_run=${dryRun ? 'true' : 'false'}`, form);
      setResult(response);
      setStatusFilter('');
      const errors = (response?.rows || []).filter((row) => row.status === 'error').length;
      setMessage(dryRun
        ? `Simulação concluída${errors ? ` com ${errors} erro(s). Corrija a planilha antes de importar.` : ' sem erros. Você já pode importar.'}`
        : `Importação concluída${errors ? ` com ${errors} linha(s) com erro.` : '.'}`);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(''); }
  }

  const rows = result?.rows || [];
  const visibleRows = statusFilter ? rows.filter((row) => row.status === statusFilter) : rows;
  const counts = rows.reduce((total, row) => ({ ...total, [row.status]: (total[row.status] || 0) + 1 }), {});

  return <section className="page">
    <div className="page-heading">
      <div><p className="eyebrow">CARGA DE DADOS</p><h1>Importação de planilha</h1></div>
      <button className="button button-secondary" type="button" onClick={getTemplate} disabled={Boolean(busy)}>{busy === 'template' ? 'Baixando…' : 'Baixar modelo (.xlsx)'}</button>
    </div>
    <ErrorMessage>{error}</ErrorMessage><SuccessMessage>{message}</SuccessMessage>

    <div className="content-grid">
      <div className="panel form-panel">
        <h2>Enviar planilha</h2>
        <p className="muted">Preencha as abas Disciplinas, Turmas, Horarios e Calendario do modelo. Abas ausentes são ignoradas e registros já existentes não são duplicados.</p>
        <label className="field"><span>Planilha (.xlsx, até 2 MB)</span><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={choose} /></label>
        {file && <p className="muted">{file.name} · {formatBytes(file.size)}</p>}
        <div className="form-actions">
          <button className="button button-secondary" type="button" disabled={!file || Boolean(busy)} onClick={() => send(true)}>{busy === 'dry' ? 'Validando…' : 'Validar (simulação)'}</button>
          <button className="button" type="button" disabled={!file || Boolean(busy)} onClick={() => send(false)}>{busy === 'import' ? 'Importando…' : 'Importar'}</button>
        </div>
      </div>

      <div className="panel table-panel">
        <div className="table-heading">
          <h2>{result ? (result.dry_run ? 'Resultado da simulação' : 'Resultado da importação') : 'Resultado'}</h2>
          {result?.dry_run && <span className="status-pill status-inline status-info">Simulação · nada foi gravado</span>}
        </div>
        {!result ? <div className="state-message">Valide a planilha para ver o que será criado antes de importar.</div> : <>
          <div className="import-summary">
            {ENTITIES.map((entity) => {
              const item = result.summary?.[entity.key] || {};
              return <div className="summary-item" key={entity.key}>
                <span>{entity.label}</span>
                <div className="import-counts">
                  <span className="count-ok">{item.created ?? 0} {result.dry_run ? 'válido(s)' : 'criado(s)'}</span>
                  <span className="count-skip">{item.skipped ?? 0} ignorado(s)</span>
                  <span className="count-error">{item.errors ?? 0} erro(s)</span>
                </div>
              </div>;
            })}
          </div>
          <div className="table-heading">
            <h3>Linhas ({visibleRows.length})</h3>
            <label className="field inline-field"><span>Situação</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">Todas ({rows.length})</option>
              {Object.entries(STATUS).filter(([key]) => counts[key]).map(([key, [label]]) => <option key={key} value={key}>{label} ({counts[key]})</option>)}
            </select></label>
          </div>
          {visibleRows.length === 0 ? <div className="state-message">Nenhuma linha para mostrar.</div> : <div className="table-scroll"><table>
            <thead><tr><th>Aba</th><th>Linha</th><th>Situação</th><th>Mensagem</th></tr></thead>
            <tbody>{visibleRows.map((row, index) => {
              const [label, tone] = STATUS[row.status] || [row.status, 'status-neutral'];
              return <tr key={`${row.sheet}-${row.row}-${index}`} className={row.status === 'error' ? 'row-alert' : ''}>
                <td>{row.sheet}</td><td>{row.row}</td><td><span className={`status-pill status-inline ${tone}`}>{label}</span></td><td className="cell-wrap">{row.message || '—'}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        </>}
      </div>
    </div>
  </section>;
}
