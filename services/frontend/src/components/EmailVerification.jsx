// Aviso de e-mail não confirmado, com reenvio do link e atualização do token.
import { useState } from 'react';
import { http } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { isEmailVerified } from '../auth/permissions';

function useVerificationActions() {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState({ tone: '', text: '' });

  async function resend() {
    setBusy('resend'); setFeedback({ tone: '', text: '' });
    try {
      await http.post('/api/auth/resend-verification');
      setFeedback({ tone: 'ok', text: 'Enviamos um novo link de confirmação. Confira sua caixa de entrada e o spam.' });
    } catch (requestError) {
      if (requestError.status === 409) {
        // O e-mail já foi confirmado em outra aba: só falta trocar o token.
        try { await refresh(); return; } catch { /* mostra a mensagem abaixo */ }
      }
      setFeedback({ tone: 'error', text: requestError.message });
    } finally { setBusy(''); }
  }

  async function check() {
    setBusy('check'); setFeedback({ tone: '', text: '' });
    try {
      const user = await refresh();
      if (!user?.email_verified) setFeedback({ tone: 'error', text: 'Ainda não identificamos a confirmação. Abra o link enviado para o seu e-mail.' });
    } catch (requestError) {
      setFeedback({ tone: 'error', text: requestError.message });
    } finally { setBusy(''); }
  }

  return { busy, feedback, resend, check };
}

export function EmailVerificationBanner() {
  const { user } = useAuth();
  const { busy, feedback, resend, check } = useVerificationActions();
  if (!user || isEmailVerified(user)) return null;
  return <div className="verify-banner" role="status">
    <div className="verify-text">
      <strong>Confirme seu e-mail</strong>
      <span>Confirme seu e-mail{user.email ? ` (${user.email})` : ''} pelo link que enviamos para liberar o acesso aos dados dos alunos.</span>
      {feedback.text && <span className={feedback.tone === 'ok' ? 'verify-ok' : 'verify-error'}>{feedback.text}</span>}
    </div>
    <div className="verify-actions">
      <button className="button" type="button" onClick={resend} disabled={Boolean(busy)}>{busy === 'resend' ? 'Enviando…' : 'Reenviar e-mail'}</button>
      <button className="button button-secondary" type="button" onClick={check} disabled={Boolean(busy)}>{busy === 'check' ? 'Verificando…' : 'Já confirmei'}</button>
    </div>
  </div>;
}

// Estado de tela cheia para quando a API responde 403 por e-mail não confirmado.
export function EmailNotVerifiedState() {
  const { user } = useAuth();
  const { busy, feedback, resend, check } = useVerificationActions();
  return <div className="panel empty-state">
    <span className="empty-icon" aria-hidden="true">✉</span>
    <h2>Confirme seu e-mail para ver os dados do aluno</h2>
    <p className="muted">Por segurança, só mostramos notas e frequência depois que o e-mail {user?.email ? <strong>{user.email}</strong> : 'da sua conta'} for confirmado.</p>
    {feedback.text && <div className={`alert ${feedback.tone === 'ok' ? 'alert-success' : 'alert-error'}`}>{feedback.text}</div>}
    <div className="form-actions centered">
      <button className="button" type="button" onClick={resend} disabled={Boolean(busy)}>{busy === 'resend' ? 'Enviando…' : 'Reenviar e-mail'}</button>
      <button className="button button-secondary" type="button" onClick={check} disabled={Boolean(busy)}>{busy === 'check' ? 'Verificando…' : 'Já confirmei'}</button>
    </div>
  </div>;
}

export function isUnverifiedError(error) {
  return error?.status === 403 && /confirme|verifi/i.test(String(error?.message || ''));
}
