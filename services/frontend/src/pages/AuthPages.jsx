import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { API_URL, http } from '../api/client';
import { useAuth } from '../auth/AuthContext';

// Para onde voltar depois de entrar (ex.: /checkin?token=...). Sobrevive ao redirect do OAuth.
export const OAUTH_FROM_KEY = 'school_oauth_from';

function targetFrom(location) {
  const from = location.state?.from;
  if (!from) return '/';
  if (typeof from === 'string') return from.startsWith('/') && !from.startsWith('//') ? from : '/';
  const path = `${from.pathname || '/'}${from.search || ''}`;
  return ['/login', '/register'].includes(from.pathname) ? '/' : path;
}

function AuthLayout({ title, subtitle, children }) {
  return <main className="auth-page">
    <div className="auth-decoration"><div className="brand-mark">SF</div><h1>Educação que transforma.</h1><p>Gestão simples e conectada para toda a comunidade escolar.</p></div>
    <div className="auth-card">
      <p className="eyebrow">SCHOOLFLOW</p>
      <h2>{title}</h2>
      {subtitle && <p className="muted">{subtitle}</p>}
      {children}
    </div>
  </main>;
}

function GoogleButton({ from }) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    http.get('/api/auth/oauth/providers').then((result) => { if (active) setEnabled(Boolean(result?.google)); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!enabled) return null;
  return <>
    <div className="auth-divider"><span>ou</span></div>
    <a
      className="button button-secondary button-wide google-button"
      href={`${API_URL}/api/auth/oauth/google/start`}
      onClick={() => { try { sessionStorage.setItem(OAUTH_FROM_KEY, from); } catch { /* sem sessionStorage */ } }}
    ><span className="google-mark" aria-hidden="true">G</span>Entrar com Google</a>
    <p className="consent-note">Ao entrar com o Google pela primeira vez, uma conta de aluno é criada e você aceita a <Link to="/privacidade">Política de Privacidade</Link>.</p>
  </>;
}

function AuthForm({ register = false }) {
  const { token, login, register: signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [values, setValues] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const from = targetFrom(location);
  const oauthError = searchParams.get('oauth_error');
  if (token) return <Navigate to={from} replace />;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await (register ? signUp(values) : login(values));
      if (register) navigate('/login', { replace: true, state: { registered: true, from: location.state?.from } });
      else navigate(from, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const fields = register
    ? [{ name: 'name', label: 'Nome completo', type: 'text' }, { name: 'email', label: 'E-mail', type: 'email' }, { name: 'password', label: 'Senha', type: 'password' }]
    : [{ name: 'email', label: 'E-mail', type: 'email' }, { name: 'password', label: 'Senha', type: 'password' }];

  return <AuthLayout title={register ? 'Crie sua conta' : 'Bem-vindo de volta'} subtitle={register ? 'Preencha seus dados para começar.' : 'Entre para acessar o sistema escolar.'}>
    {location.state?.registered && <div className="alert alert-success">Cadastro realizado. Enviamos um link de confirmação para o seu e-mail. Você já pode entrar com seu e-mail e senha.</div>}
    {location.state?.passwordReset && <div className="alert alert-success">Senha redefinida. Entre com a nova senha.</div>}
    {location.state?.accountDeleted && <div className="alert alert-success">Sua conta foi excluída e seus dados de acesso foram anonimizados.</div>}
    {!register && oauthError && <div className="alert alert-error" role="alert">Não foi possível entrar com o Google: {oauthError}</div>}
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    <form onSubmit={submit}>
      {fields.map((field) => <label className="field" key={field.name}><span>{field.label}</span><input required type={field.type} minLength={register && field.name === 'password' ? 6 : undefined} autoComplete={field.name === 'password' ? register ? 'new-password' : 'current-password' : field.name} value={values[field.name] || ''} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} /></label>)}
      {register && <label className="check-field consent-field">
        <input required type="checkbox" checked={values.accept_privacy_policy === true} onChange={(event) => setValues({ ...values, accept_privacy_policy: event.target.checked })} />
        <span>Li e aceito a <Link to="/privacidade" target="_blank" rel="noopener">Política de Privacidade</Link>, que explica como a escola trata meus dados pessoais.</span>
      </label>}
      {!register && <p className="auth-forgot"><Link to="/forgot-password">Esqueci minha senha</Link></p>}
      <button className="button button-wide" disabled={busy}>{busy ? 'Aguarde…' : register ? 'Criar conta' : 'Entrar'}</button>
    </form>
    {!register && <GoogleButton from={from} />}
    {!register && <p className="consent-note"><Link to="/privacidade">Política de Privacidade</Link></p>}
    <p className="auth-switch">{register ? 'Já tem uma conta?' : 'Ainda não tem uma conta?'} <Link to={register ? '/login' : '/register'} state={location.state?.from ? { from: location.state.from } : undefined}>{register ? 'Entrar' : 'Cadastre-se'}</Link></p>
  </AuthLayout>;
}

export function LoginPage() { return <AuthForm />; }
export function RegisterPage() { return <AuthForm register />; }

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await http.post('/api/auth/forgot-password', { email });
      setMessage(result?.message || 'Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }
  return <AuthLayout title="Esqueci minha senha" subtitle="Informe o e-mail da sua conta. Enviaremos um link para criar uma nova senha.">
    {message && <div className="alert alert-success" role="status">{message}</div>}
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    <form onSubmit={submit}>
      <label className="field"><span>E-mail</span><input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <button className="button button-wide" disabled={busy}>{busy ? 'Enviando…' : 'Enviar link'}</button>
    </form>
    <p className="auth-switch">Lembrou a senha? <Link to="/login">Voltar ao login</Link></p>
  </AuthLayout>;
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setError('');
    if (password.length < 6) { setError('A senha deve ter pelo menos 6 caracteres.'); return; }
    if (password !== confirm) { setError('As senhas não conferem.'); return; }
    setBusy(true);
    try {
      await http.post('/api/auth/reset-password', { token, password });
      navigate('/login', { replace: true, state: { passwordReset: true } });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }
  if (!token) {
    return <AuthLayout title="Link inválido" subtitle="O link de redefinição está incompleto.">
      <div className="alert alert-error" role="alert">Solicite um novo link para redefinir sua senha.</div>
      <Link className="button button-wide button-link" to="/forgot-password">Solicitar novo link</Link>
    </AuthLayout>;
  }
  return <AuthLayout title="Nova senha" subtitle="Escolha uma nova senha para a sua conta.">
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    <form onSubmit={submit}>
      <label className="field"><span>Nova senha</span><input required minLength={6} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label className="field"><span>Confirme a nova senha</span><input required minLength={6} type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
      <button className="button button-wide" disabled={busy}>{busy ? 'Salvando…' : 'Redefinir senha'}</button>
    </form>
    <p className="auth-switch"><Link to="/forgot-password">Solicitar novo link</Link></p>
  </AuthLayout>;
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const { token: session, refresh } = useAuth();
  const token = searchParams.get('token') || '';
  const [state, setState] = useState({ status: token ? 'loading' : 'error', message: token ? '' : 'O link de confirmação está incompleto.' });
  const started = useRef(false);

  useEffect(() => {
    // O token é de uso único: evita a segunda chamada do StrictMode.
    if (!token || started.current) return;
    started.current = true;
    (async () => {
      try {
        const result = await http.post('/api/auth/verify-email', { token });
        if (session) {
          try { await refresh(); } catch { /* o banner some no próximo login */ }
        }
        setState({ status: 'ok', message: result?.email ? `O e-mail ${result.email} foi confirmado.` : 'Seu e-mail foi confirmado.' });
      } catch (requestError) {
        setState({ status: 'error', message: requestError.message });
      }
    })();
  }, [token, session, refresh]);

  return <AuthLayout title="Confirmação de e-mail">
    {state.status === 'loading' && <div className="state-message">Confirmando seu e-mail…</div>}
    {state.status === 'ok' && <div className="result-block result-ok"><span className="result-icon" aria-hidden="true">✓</span><p>{state.message}</p></div>}
    {state.status === 'error' && <div className="result-block result-error"><span className="result-icon" aria-hidden="true">✕</span><p>{state.message || 'Link inválido ou expirado.'}</p>{session && <p className="muted">Você pode pedir um novo link no aviso do topo do sistema.</p>}</div>}
    {state.status !== 'loading' && <Link className="button button-wide button-link" to={session ? '/' : '/login'}>{session ? 'Ir para o sistema' : 'Ir para o login'}</Link>}
  </AuthLayout>;
}

export function OAuthCallbackPage() {
  const { acceptToken } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = params.get('token');
    // Tira o token da barra de endereços e do histórico.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    let from = '/';
    try {
      from = sessionStorage.getItem(OAUTH_FROM_KEY) || '/';
      sessionStorage.removeItem(OAUTH_FROM_KEY);
    } catch { /* sem sessionStorage */ }
    if (!from.startsWith('/') || from.startsWith('//')) from = '/';
    try {
      acceptToken(token);
      navigate(from, { replace: true });
    } catch {
      setError('Não recebemos um token válido do login com Google.');
    }
  }, [acceptToken, navigate]);

  return <AuthLayout title="Entrando com Google">
    {error
      ? <><div className="alert alert-error" role="alert">{error}</div><Link className="button button-wide button-link" to="/login">Voltar ao login</Link></>
      : <div className="state-message">Concluindo o login…</div>}
  </AuthLayout>;
}
