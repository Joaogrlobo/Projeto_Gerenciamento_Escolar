import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { download, http, upload } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { canWrite } from '../auth/permissions';
import AccessLogTable from '../components/AccessLogTable';
import HistoryView from '../components/HistoryView';
import { ErrorMessage, formatBytes, formatDate, formatDateTime, recordsFrom, SuccessMessage, Tabs } from '../components/common';

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const ACCEPTED_EXTENSIONS = /\.(pdf|png|jpe?g)$/i;

export const DOCUMENT_KINDS = [
  { value: 'rg', label: 'RG' },
  { value: 'cpf', label: 'CPF' },
  { value: 'certidao_nascimento', label: 'Certidão de nascimento' },
  { value: 'comprovante_residencia', label: 'Comprovante de residência' },
  { value: 'historico_escolar', label: 'Histórico escolar' },
  { value: 'laudo', label: 'Laudo' },
  { value: 'foto', label: 'Foto' },
  { value: 'outro', label: 'Outro' },
];
const kindLabel = (kind) => DOCUMENT_KINDS.find((item) => item.value === kind)?.label || kind || '—';

function GuardiansSection({ studentId, initial, canEdit }) {
  const [guardians, setGuardians] = useState(initial || []);
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try { setGuardians(recordsFrom(await http.get(`/api/students/${studentId}/guardians`))); setError(''); }
    catch (requestError) { setError(requestError.message); }
  }, [studentId]);
  useEffect(() => { load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const payload = { name: values.name?.trim(), email: values.email?.trim() };
      if (values.phone?.trim()) payload.phone = values.phone.trim();
      if (values.relationship?.trim()) payload.relationship = values.relationship.trim();
      await http.post(`/api/students/${studentId}/guardians`, payload);
      setValues({});
      setMessage('Responsável adicionado. Ele poderá acessar o portal com este e-mail.');
      await load();
    } catch (requestError) {
      setError(requestError.status === 409 ? 'Este e-mail já é responsável por este aluno.' : requestError.message);
    } finally { setBusy(false); }
  }

  async function remove(guardian) {
    if (!window.confirm(`Remover ${guardian.name} dos responsáveis?`)) return;
    setError(''); setMessage('');
    try { await http.delete(`/api/students/${studentId}/guardians/${guardian.id}`); setMessage('Responsável removido.'); await load(); }
    catch (requestError) { setError(requestError.message); }
  }

  return <>
    <ErrorMessage>{error}</ErrorMessage><SuccessMessage>{message}</SuccessMessage>
    <div className={`content-grid content-grid-list-first${canEdit ? '' : ' content-grid-single'}`}>
      {canEdit && <form className="panel form-panel" onSubmit={submit}><h2>Adicionar responsável</h2>
        <label className="field"><span>Nome completo</span><input required maxLength={120} value={values.name || ''} onChange={(event) => setValues({ ...values, name: event.target.value })} /></label>
        <label className="field"><span>E-mail</span><input required type="email" maxLength={160} value={values.email || ''} onChange={(event) => setValues({ ...values, email: event.target.value })} /></label>
        <label className="field"><span>Telefone (opcional)</span><input type="tel" maxLength={30} value={values.phone || ''} onChange={(event) => setValues({ ...values, phone: event.target.value })} /></label>
        <label className="field"><span>Parentesco (opcional)</span><input list="relationship-options" maxLength={40} value={values.relationship || ''} onChange={(event) => setValues({ ...values, relationship: event.target.value })} /></label>
        <datalist id="relationship-options">{['Mãe', 'Pai', 'Avó', 'Avô', 'Tia', 'Tio', 'Responsável legal'].map((option) => <option key={option} value={option} />)}</datalist>
        <button className="button" disabled={busy}>{busy ? 'Salvando…' : 'Adicionar responsável'}</button>
      </form>}
      <div className="panel table-panel"><h2>Responsáveis</h2>
        {guardians.length === 0 ? <div className="state-message">Nenhum responsável cadastrado.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Nome</th><th>E-mail</th><th>Telefone</th><th>Parentesco</th>{canEdit && <th>Ações</th>}</tr></thead>
          <tbody>{guardians.map((guardian) => <tr key={guardian.id}>
            <td>{guardian.name}</td><td>{guardian.email}</td><td>{guardian.phone || '—'}</td><td>{guardian.relationship || '—'}</td>
            {canEdit && <td className="row-actions"><button className="text-button danger-text" type="button" onClick={() => remove(guardian)}>Remover</button></td>}
          </tr>)}</tbody>
        </table></div>}
      </div>
    </div>
  </>;
}

function DocumentsSection({ studentId, canUpload = true }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const fileInput = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setDocuments(recordsFrom(await http.get(`/api/students/${studentId}/documents`))); setError(''); }
    catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [studentId]);
  useEffect(() => { load(); }, [load]);

  function choose(event) {
    const selected = event.target.files?.[0] || null;
    setError(''); setMessage('');
    if (selected && selected.size > MAX_DOCUMENT_BYTES) {
      setError(`O arquivo tem ${formatBytes(selected.size)}. O limite é 5 MB.`);
      event.target.value = '';
      setFile(null);
      return;
    }
    if (selected && !ACCEPTED_TYPES.includes(selected.type) && !ACCEPTED_EXTENSIONS.test(selected.name)) {
      setError('Envie um arquivo PDF, PNG ou JPG.');
      event.target.value = '';
      setFile(null);
      return;
    }
    setFile(selected);
  }

  async function submit(event) {
    event.preventDefault();
    if (!file) { setError('Selecione um arquivo.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const form = new FormData();
      form.append('kind', kind);
      form.append('file', file);
      await upload(`/api/students/${studentId}/documents`, form);
      setMessage('Documento enviado.');
      setFile(null); setKind('');
      if (fileInput.current) fileInput.current.value = '';
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  async function get(doc) {
    setError('');
    try { await download(`/api/students/${studentId}/documents/${doc.id}/download`, doc.original_name || 'documento'); }
    catch (requestError) { setError(requestError.message); }
  }

  async function remove(doc) {
    if (!window.confirm(`Excluir o documento "${doc.original_name}"?`)) return;
    setError(''); setMessage('');
    try { await http.delete(`/api/students/${studentId}/documents/${doc.id}`); setMessage('Documento excluído.'); await load(); }
    catch (requestError) { setError(requestError.message); }
  }

  return <>
    <ErrorMessage>{error}</ErrorMessage><SuccessMessage>{message}</SuccessMessage>
    <div className={`content-grid content-grid-list-first${canUpload ? '' : ' content-grid-single'}`}>
      {canUpload && <form className="panel form-panel" onSubmit={submit}><h2>Enviar documento</h2>
        <label className="field"><span>Tipo de documento</span><select required value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">Selecione</option>{DOCUMENT_KINDS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select></label>
        <label className="field"><span>Arquivo (PDF, PNG ou JPG, até 5 MB)</span><input ref={fileInput} required type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={choose} /></label>
        {file && <p className="muted">{file.name} · {formatBytes(file.size)}</p>}
        <button className="button" disabled={busy}>{busy ? 'Enviando…' : 'Enviar documento'}</button>
      </form>}
      <div className="panel table-panel"><h2>Documentos</h2>
        {loading ? <div className="state-message">Carregando documentos…</div> : documents.length === 0 ? <div className="state-message">Nenhum documento enviado.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Tipo</th><th>Arquivo</th><th>Tamanho</th><th>Enviado em</th><th>Ações</th></tr></thead>
          <tbody>{documents.map((doc) => <tr key={doc.id}>
            <td>{kindLabel(doc.kind)}</td><td>{doc.original_name}</td><td>{formatBytes(doc.size_bytes)}</td><td>{formatDateTime(doc.created_at)}</td>
            <td className="row-actions"><button className="text-button" type="button" onClick={() => get(doc)}>Baixar</button><button className="text-button danger-text" type="button" onClick={() => remove(doc)}>Excluir</button></td>
          </tr>)}</tbody>
        </table></div>}
      </div>
    </div>
  </>;
}

function HistorySection({ studentId, registration }) {
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    http.get(`/api/academic/students/${studentId}/history`)
      .then((result) => { if (active) { setHistory(result); setError(''); } })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId]);
  async function getPdf() {
    setBusy(true); setError('');
    try { await download(`/api/academic/students/${studentId}/history?format=pdf`, `historico-${registration || studentId}.pdf`); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="section-toolbar"><h2>Histórico acadêmico</h2><button className="button button-secondary" type="button" disabled={busy} onClick={getPdf}>{busy ? 'Gerando…' : 'Baixar histórico (PDF)'}</button></div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading ? <div className="state-message">Carregando histórico…</div> : history && <HistoryView history={history} />}
  </>;
}

export default function StudentDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('guardians');
  const [anonymizing, setAnonymizing] = useState(false);
  const [message, setMessage] = useState('');
  const canSeeDocuments = canWrite(user, 'studentDocuments');
  const canAnonymize = canWrite(user, 'studentsAnonymize');
  const anonymized = Boolean(student?.anonymized_at);
  const studentId = encodeURIComponent(id);

  useEffect(() => {
    let active = true;
    setLoading(true);
    http.get(`/api/students/${studentId}`)
      .then((result) => { if (active) { setStudent(result); setError(''); } })
      .catch((requestError) => { if (active) setError(requestError.status === 404 ? 'Aluno não encontrado.' : requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId]);

  // LGPD: substitui os dados que identificam o aluno e apaga responsáveis e documentos. Não tem volta.
  async function anonymize() {
    if (!window.confirm(`Anonimizar ${student.name}? Nome, matrícula, contatos, endereço, responsáveis e documentos serão apagados. Notas e frequência ficam, sem identificar o aluno. Não é possível desfazer.`)) return;
    setAnonymizing(true); setError(''); setMessage('');
    try {
      setStudent(await http.post(`/api/students/${studentId}/anonymize`));
      setMessage('Aluno anonimizado. Os dados pessoais foram removidos deste serviço e das notificações.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAnonymizing(false);
    }
  }

  const tabs = [
    { id: 'guardians', label: 'Responsáveis' },
    ...(canSeeDocuments ? [{ id: 'documents', label: 'Documentos' }] : []),
    { id: 'history', label: 'Histórico acadêmico' },
    ...(canAnonymize ? [{ id: 'access', label: 'Registro de acessos' }] : []),
  ];

  return <section className="page">
    <div className="page-heading">
      <div><p className="eyebrow"><Link to="/students" className="breadcrumb-link">ALUNOS</Link> / FICHA</p><h1>{student?.name || 'Ficha do aluno'}{anonymized && <span className="tag tag-danger tag-inline">Anonimizado (LGPD)</span>}</h1></div>
      <div className="heading-actions">
        {canAnonymize && student && !anonymized && <button className="button button-danger" type="button" disabled={anonymizing} onClick={anonymize}>{anonymizing ? 'Anonimizando…' : 'Anonimizar (LGPD)'}</button>}
        <Link className="button button-secondary button-link" to="/students">Voltar</Link>
      </div>
    </div>
    <ErrorMessage>{error}</ErrorMessage><SuccessMessage>{message}</SuccessMessage>
    {loading ? <div className="state-message">Carregando ficha…</div> : student && <>
      <div className="panel profile-card">
        <span className="profile-avatar" aria-hidden="true">{String(student.name || '?').slice(0, 1).toUpperCase()}</span>
        <dl className="profile-data">
          <div><dt>Matrícula</dt><dd>{student.registration || '—'}</dd></div>
          <div><dt>Turma</dt><dd>{student.class_name || '—'}</dd></div>
          <div><dt>Nascimento</dt><dd>{formatDate(student.birth_date)}</dd></div>
          <div><dt>E-mail do aluno</dt><dd>{student.email || '—'}</dd></div>
          <div><dt>Contato</dt><dd>{student.contact || '—'}</dd></div>
          <div><dt>Endereço</dt><dd>{student.address || '—'}</dd></div>
        </dl>
      </div>
      {student.data_minimized && <p className="minimized-note">Por privacidade (LGPD), professores veem só o necessário: contatos mascarados, sem endereço nem data de nascimento.</p>}
      <Tabs tabs={tabs} active={tab} onChange={setTab} label="Seções da ficha" />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'guardians' && <GuardiansSection key={student.anonymized_at || 'ativo'} studentId={studentId} initial={student.guardians} canEdit={canWrite(user, 'guardians') && !anonymized} />}
        {tab === 'documents' && canSeeDocuments && <DocumentsSection key={student.anonymized_at || 'ativo'} studentId={studentId} canUpload={!anonymized} />}
        {tab === 'history' && <HistorySection studentId={studentId} registration={student.registration} />}
        {tab === 'access' && canAnonymize && <AccessLogTable studentId={id} showStudent={false} />}
      </div>
    </>}
  </section>;
}
