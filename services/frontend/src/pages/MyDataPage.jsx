import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, http } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { isFamily } from '../auth/permissions';
import { ErrorMessage, formatDate, formatDateTime, recordsFrom, todayISO } from '../components/common';

const ROLE_LABELS = { admin: 'Administrador', teacher: 'Professor', staff: 'Secretaria', student: 'Aluno', parent: 'Responsável' };
const CONFIRMATION = 'EXCLUIR';

// Direitos do titular (LGPD, art. 18): acesso, portabilidade e eliminação da própria conta.
export default function MyDataPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const family = isFamily(user);
  const [data, setData] = useState(null);
  const [students, setStudents] = useState([]);
  const [studentsError, setStudentsError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      http.get('/api/auth/me/data'),
      family ? http.get('/api/students/me').then(recordsFrom).catch((requestError) => {
        if (active) setStudentsError(requestError.message);
        return [];
      }) : Promise.resolve([]),
    ]).then(([account, linked]) => {
      if (!active) return;
      setData(account);
      setStudents(linked);
      setError('');
    }).catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [family]);

  function downloadJson() {
    const content = { ...data, ...(family ? { linked_students: students } : {}) };
    const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `meus-dados-schoolflow-${todayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function deleteAccount(event) {
    event.preventDefault();
    if (confirm !== CONFIRMATION) return;
    setDeleting(true);
    setError('');
    try {
      await api('/api/auth/me', { method: 'DELETE', body: { confirm } });
      logout();
      navigate('/login', { replace: true, state: { accountDeleted: true } });
    } catch (requestError) {
      setError(requestError.message);
      setDeleting(false);
    }
  }

  const account = data?.account;
  const consent = data?.consent;
  return <section className="page">
    <div className="page-heading">
      <div><p className="eyebrow">LGPD</p><h1>Privacidade e meus dados</h1></div>
      <div className="heading-actions">
        <Link className="button button-secondary button-link" to="/privacidade">Política de Privacidade</Link>
        <button className="button" type="button" disabled={!data} onClick={downloadJson}>Baixar meus dados (JSON)</button>
      </div>
    </div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading ? <div className="state-message">Carregando seus dados…</div> : account && <>
      <div className="privacy-grid">
        <div className="panel">
          <h2>Minha conta</h2>
          <dl className="profile-data">
            <div><dt>Nome</dt><dd>{account.name}</dd></div>
            <div><dt>E-mail</dt><dd>{account.email}</dd></div>
            <div><dt>Perfil</dt><dd>{ROLE_LABELS[account.role] || account.role}</dd></div>
            <div><dt>E-mail confirmado</dt><dd>{account.email_verified ? 'Sim' : 'Não'}</dd></div>
            <div><dt>Login com Google</dt><dd>{account.google_login ? 'Vinculado' : 'Não'}</dd></div>
            <div><dt>Conta criada em</dt><dd>{formatDate(account.created_at)}</dd></div>
          </dl>
        </div>
        <div className="panel">
          <h2>Consentimento</h2>
          {consent?.accepted_at
            ? <p>Você aceitou a <Link to="/privacidade">Política de Privacidade</Link> (versão {consent.privacy_policy_version}) em {formatDateTime(consent.accepted_at)}.</p>
            : <p>Sua conta foi criada pela escola. Nesse caso, o tratamento dos dados se baseia no contrato educacional, e não em consentimento (LGPD, art. 7º, V).</p>}
          {consent?.accepted_at && consent.privacy_policy_version !== consent.current_policy_version && <p className="muted">A política foi atualizada para a versão {consent.current_policy_version}. Leia as mudanças.</p>}
          <p className="muted">O botão "Baixar meus dados" gera um arquivo JSON com tudo o que aparece nesta tela{family ? ', inclusive o cadastro dos alunos vinculados a você' : ''}.</p>
        </div>
      </div>

      {family && <div className="panel table-panel">
        <h2>Alunos vinculados ao meu e-mail</h2>
        <ErrorMessage>{studentsError}</ErrorMessage>
        {!studentsError && (students.length === 0 ? <div className="state-message">Nenhum aluno vinculado.</div> : <div className="table-scroll"><table>
          <thead><tr><th>Aluno</th><th>Matrícula</th><th>Turma</th><th>Nascimento</th><th>Responsáveis</th></tr></thead>
          <tbody>{students.map((student) => <tr key={student.id}>
            <td>{student.name}</td><td>{student.registration}</td><td>{student.class_name || '—'}</td><td>{formatDate(student.birth_date)}</td>
            <td className="cell-wrap">{(student.guardians || []).map((guardian) => guardian.name).join(', ') || '—'}</td>
          </tr>)}</tbody>
        </table></div>)}
        <p className="muted">Para corrigir algum dado do cadastro escolar, procure a secretaria.</p>
      </div>}

      <div className="panel danger-panel section-heading">
        <h2>Excluir minha conta</h2>
        {family ? <form onSubmit={deleteAccount}>
          <p>Sua conta de acesso será anonimizada: nome e e-mail são apagados, a senha é invalidada e você sai do sistema. Não é possível desfazer.</p>
          <p className="muted">O cadastro escolar e o histórico acadêmico continuam com a escola, porque a lei exige guardá-los (LGPD, art. 16, I). Para anonimizar o cadastro do aluno, faça o pedido à secretaria.</p>
          <label className="field"><span>Digite {CONFIRMATION} para confirmar</span><input value={confirm} autoComplete="off" onChange={(event) => setConfirm(event.target.value)} /></label>
          <button className="button button-danger" disabled={confirm !== CONFIRMATION || deleting}>{deleting ? 'Excluindo…' : 'Excluir minha conta'}</button>
        </form> : <p>Contas da equipe escolar são excluídas pela administração da escola.</p>}
      </div>
    </>}
  </section>;
}
