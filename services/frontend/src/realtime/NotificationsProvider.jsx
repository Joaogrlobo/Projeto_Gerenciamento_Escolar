import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { API_URL, http } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { isEmailVerified, STAFF_AREA, roleOf } from '../auth/permissions';

const SOCKET_URL = `${API_URL.replace(/^http/, 'ws')}/ws/notifications`;
const UNAUTHORIZED = 4401;
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 30000;
const TOAST_MS = 6000;
const MAX_LATEST = 50;

const NotificationsContext = createContext({ mode: 'staff', unread: 0, connected: false, latest: [], markSeen: async () => {}, markRead: async () => {}, refreshUnread: async () => {} });

// Equipe escolar recebe os eventos do sistema; famílias recebem as notificações pessoais.
export function notificationsModeOf(user) {
  return STAFF_AREA.includes(roleOf(user)) ? 'staff' : 'personal';
}

export function canSeeNotifications(user) {
  return Boolean(user);
}

const keyOf = (notification) => String(notification?.id ?? notification?.event_id ?? '');

export function NotificationsProvider({ children }) {
  const { token, user } = useAuth();
  const enabled = Boolean(token) && Boolean(user);
  const mode = notificationsModeOf(user);
  const verified = isEmailVerified(user);
  const [unread, setUnread] = useState(0);
  const [connected, setConnected] = useState(false);
  const [latest, setLatest] = useState([]);
  const [toasts, setToasts] = useState([]);

  const refreshUnread = useCallback(async () => {
    if (mode === 'personal' && !verified) { setUnread(0); return; }
    try {
      const result = await http.get(mode === 'personal' ? '/api/notifications/mine/unread-count' : '/api/notifications/unread-count');
      setUnread(Number(result?.count) || 0);
    } catch {
      // O contador é atualizado na próxima conexão.
    }
  }, [mode, verified]);

  useEffect(() => {
    if (!enabled) {
      setUnread(0);
      setLatest([]);
      setToasts([]);
      return undefined;
    }
    let socket;
    let retryTimer;
    let retryDelay = FIRST_RETRY_MS;
    let stopped = false;

    function receive(notification) {
      const key = keyOf(notification);
      setLatest((current) => [
        notification,
        ...current.filter((item) => keyOf(item) !== key),
      ].slice(0, MAX_LATEST));
      setUnread((count) => count + 1);
      setToasts((current) => [...current.filter((item) => keyOf(item) !== key), notification]);
      setTimeout(() => {
        setToasts((current) => current.filter((item) => keyOf(item) !== key));
      }, TOAST_MS);
    }

    function open() {
      socket = new WebSocket(SOCKET_URL);
      socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', token }));
      socket.onmessage = (event) => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type === 'ready') {
          retryDelay = FIRST_RETRY_MS;
          setConnected(true);
          refreshUnread();
        } else if (data.type === 'notification' && mode === 'staff') {
          receive(data.notification);
        } else if (data.type === 'personal' && mode === 'personal') {
          receive({ ...data.notification, read_at: null });
        }
      };
      socket.onclose = (event) => {
        setConnected(false);
        if (stopped) return;
        if (event.code === UNAUTHORIZED) {
          window.dispatchEvent(new Event('school:unauthorized'));
          return;
        }
        retryTimer = setTimeout(open, retryDelay);
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
      };
    }

    open();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      socket.close();
    };
  }, [enabled, token, mode, refreshUnread]);

  // Equipe: zera o contador ao abrir a tela (comportamento original).
  const markSeen = useCallback(async () => {
    if (mode !== 'staff') return;
    try {
      await http.post('/api/notifications/seen');
      setUnread(0);
    } catch {
      // O contador é atualizado na próxima visita.
    }
  }, [mode]);

  // Famílias: marca como lidas (todas, ou só os ids informados).
  const markRead = useCallback(async (ids) => {
    await http.post('/api/notifications/mine/read', ids?.length ? { ids } : {});
    const marked = ids?.length ? new Set(ids.map(String)) : null;
    const readAt = new Date().toISOString();
    setLatest((current) => current.map((item) => (!marked || marked.has(String(item.id)) ? { ...item, read_at: item.read_at || readAt } : item)));
    if (marked) await refreshUnread();
    else setUnread(0);
  }, [refreshUnread]);

  const value = useMemo(() => ({ mode, unread, connected, latest, markSeen, markRead, refreshUnread }), [mode, unread, connected, latest, markSeen, markRead, refreshUnread]);

  return <NotificationsContext.Provider value={value}>
    {children}
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((item) => <div className="toast" key={keyOf(item)}><strong>{item.title || 'Novo aviso'}</strong><span>{item.message}</span></div>)}
    </div>
  </NotificationsContext.Provider>;
}

export function useNotifications() {
  return useContext(NotificationsContext);
}
