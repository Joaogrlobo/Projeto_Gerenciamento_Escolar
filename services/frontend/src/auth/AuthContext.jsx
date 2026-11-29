import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { http, TOKEN_KEY } from '../api/client';

const AuthContext = createContext(null);

function decodePayload(token) {
  try {
    const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(encoded))));
  } catch {
    return null;
  }
}

function readSession() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return { token: null, user: null };
  const payload = decodePayload(token);
  if (!payload || (payload.exp && payload.exp * 1000 <= Date.now())) {
    localStorage.removeItem(TOKEN_KEY);
    return { token: null, user: null };
  }
  return { token, user: payload };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession);
  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setSession({ token: null, user: null });
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => logout();
    window.addEventListener('school:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('school:unauthorized', handleUnauthorized);
  }, [logout]);

  // Guarda um token já emitido (login, OAuth ou refresh) como sessão atual.
  const acceptToken = useCallback((token) => {
    const payload = token ? decodePayload(token) : null;
    if (!payload) throw new Error('A resposta de autenticação não contém um token válido.');
    localStorage.setItem(TOKEN_KEY, token);
    setSession({ token, user: payload });
    return payload;
  }, []);

  const authenticate = useCallback(async (endpoint, values) => {
    const response = await http.post(endpoint, values);
    return acceptToken(response?.token || response?.accessToken || response?.access_token);
  }, [acceptToken]);

  // Troca o token atual por um novo com os dados do banco (ex.: após confirmar o e-mail).
  const refresh = useCallback(async () => {
    const response = await http.post('/api/auth/refresh');
    return acceptToken(response?.token || response?.accessToken || response?.access_token);
  }, [acceptToken]);

  const value = useMemo(() => ({
    ...session,
    login: (values) => authenticate('/api/auth/login', values),
    register: (values) => http.post('/api/auth/register', values),
    acceptToken,
    setToken: acceptToken,
    refresh,
    logout,
    isAdmin: ['admin', 'administrator'].includes(String(session.user?.role || session.user?.perfil || '').toLowerCase()),
    displayName: session.user?.name || session.user?.email || session.user?.sub || 'Usuário',
  }), [session, authenticate, acceptToken, refresh, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
