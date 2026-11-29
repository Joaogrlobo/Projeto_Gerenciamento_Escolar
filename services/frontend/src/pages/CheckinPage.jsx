import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { http } from '../api/client';
import { isUnverifiedError } from '../components/EmailVerification';
import { AttendanceStatus, formatDate } from '../components/common';

// Aceita o código puro ou o link inteiro do QR code colado.
function extractToken(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.searchParams.get('token') || value;
  } catch {
    const match = value.match(/[?&]token=([^&\s]+)/);
    return match ? decodeURIComponent(match[1]) : value;
  }
}

export default function CheckinPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlToken = searchParams.get('token') || '';
  const [code, setCode] = useState('');
  const [state, setState] = useState({ status: 'idle' });
  const lastSent = useRef('');

  const send = useCallback(async (token) => {
    if (!token) return;
    lastSent.current = token;
    setState({ status: 'loading' });
    try {
      const result = await http.post('/api/academic/attendance/checkin', { token });
      setState({ status: 'ok', result });
    } catch (requestError) {
      const message = isUnverifiedError(requestError)
        ? 'Confirme seu e-mail antes de registrar presença. Use o aviso no topo da página para reenviar o link.'
        : requestError.status === 404 || requestError.status === 410
          ? 'Esta chamada não existe mais ou já foi encerrada.'
          : requestError.message;
      setState({ status: 'error', message });
    }
  }, []);

  useEffect(() => {
    // Evita enviar duas vezes o mesmo token (StrictMode e re-renderizações).
    if (urlToken && lastSent.current !== urlToken) send(urlToken);
  }, [urlToken, send]);

  function submit(event) {
    event.preventDefault();
    const token = extractToken(code);
    if (!token) return;
    setCode('');
    if (token === urlToken) send(token);
    else setSearchParams({ token }, { replace: true });
  }

  return <section className="page">
    <div className="page-heading"><div><p className="eyebrow">CHAMADA POR QR CODE</p><h1>Registrar presença</h1></div></div>
    <div className="checkin-layout">
      <div className="panel checkin-result" aria-live="polite">
        {state.status === 'idle' && <div className="result-block"><span className="result-icon result-icon-idle" aria-hidden="true">▦</span><p>Aponte a câmera do celular para o QR code exibido pelo professor ou digite o código abaixo.</p></div>}
        {state.status === 'loading' && <div className="result-block"><span className="result-icon result-icon-idle spin" aria-hidden="true">◌</span><p>Registrando sua presença…</p></div>}
        {state.status === 'ok' && <div className="result-block result-ok">
          <span className="result-icon" aria-hidden="true">✓</span>
          <h2>Presença registrada!</h2>
          <p>{state.result?.attendance_date ? `Aula de ${formatDate(state.result.attendance_date)}` : 'Sua presença foi registrada.'}</p>
          {state.result?.status && <AttendanceStatus value={state.result.status} />}
        </div>}
        {state.status === 'error' && <div className="result-block result-error">
          <span className="result-icon" aria-hidden="true">✕</span>
          <h2>Não foi possível registrar</h2>
          <p>{state.message}</p>
          {lastSent.current && <button className="button button-secondary" type="button" onClick={() => send(lastSent.current)}>Tentar novamente</button>}
        </div>}
      </div>
      <form className="panel form-panel" onSubmit={submit}>
        <h2>Digitar código</h2>
        <label className="field"><span>Código ou link da chamada</span><input value={code} onChange={(event) => setCode(event.target.value)} placeholder="Cole aqui o código exibido na tela" autoComplete="off" spellCheck="false" /></label>
        <button className="button button-wide" disabled={!code.trim() || state.status === 'loading'}>Registrar presença</button>
        <p className="muted checkin-hint">A chamada fica aberta por poucos minutos. Em caso de dúvida, fale com o professor. <Link to="/">Voltar ao painel</Link></p>
      </form>
    </div>
  </section>;
}
