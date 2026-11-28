import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { useAuth, apiError, currentAccessToken } from './AuthContext';
import { SOCKET_URL } from '../config';
import useLatestRequest from '../useLatestRequest';

const NotificationContext = createContext();
export const useNotifications = () => useContext(NotificationContext);
const normalized = record => ({ ...record, id: record._id, timestamp: record.createdAt });
export const notificationPath = record => record.deliveryId ? `/deliveries/${record.deliveryId}` : record.donationId ? `/donations/${record.donationId}` :
  record.requestId ? `/requests?request=${record.requestId}` : null;

export const NotificationProvider = ({ children }) => {
  const { user, api } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [socket, setSocket] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [owner, setOwner] = useState(null);
  const { start, cancel } = useLatestRequest();
  const userId = user?._id;
  const currentUser = useRef(userId);
  currentUser.current = userId;
  const addNotification = useCallback((title, message, type = 'info', path = null) => {
    setToasts(prev => [...prev.slice(-3), { id: `${Date.now()}-${Math.random()}`, title, message, type, path }]);
  }, []);
  useEffect(() => {
    if (!toasts.length) return;
    const timer = setTimeout(() => setToasts(prev => prev.slice(1)), 5000);
    return () => clearTimeout(timer);
  }, [toasts]);

  const refresh = useCallback(async (showLoading = true) => {
    if (!userId || owner !== userId) return;
    const signal = start();
    if (showLoading) setLoading(true);
    try {
      const { data } = await api.get('/notifications', { params: { page }, signal });
      if (signal.aborted || currentUser.current !== userId) return;
      setUnreadCount(data.unreadCount);
      setTotalPages(data.totalPages);
      setNotifications(data.notifications.map(normalized));
      setError('');
      if (page > Math.max(data.totalPages, 1)) setPage(Math.max(data.totalPages, 1));
    } catch (err) {
      if (!signal.aborted && currentUser.current === userId) setError(apiError(err));
    } finally {
      if (!signal.aborted && currentUser.current === userId) setLoading(false);
    }
  }, [api, owner, page, start, userId]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    setOwner(userId); setNotifications([]); setUnreadCount(0); setToasts([]);
    setPage(1); setTotalPages(0); setError(''); setBusy(false); setLoading(Boolean(userId));
    if (!userId) return;
    const connection = io(SOCKET_URL, { autoConnect: false, transports: ['websocket'], auth: cb => cb({ token: currentAccessToken() }) });
    let subscribed = false;
    let refreshTimer;
    const seen = new Set();
    const queueRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = setTimeout(() => { refreshTimer = undefined; refreshRef.current(false); }, 100);
    };

    connection.on('connect', () => {
      setSocket(connection);
      if (subscribed) queueRefresh();
      subscribed = true;
    });
    connection.on('donation-created', data => {
      if (currentUser.current === userId) addNotification('New food available', data.title, 'donation', notificationPath(data));
    });
    connection.on('notification', record => {
      if (currentUser.current !== userId || seen.has(record._id)) return;
      seen.add(record._id);
      if (seen.size > 100) seen.delete(seen.values().next().value);
      addNotification(record.title, record.message, record.type, notificationPath(record));
      queueRefresh();
    });
    connection.on('disconnect', reason => {
      setSocket(null);
      if (reason === 'io server disconnect') queueRefresh();
    });
    const interval = setInterval(() => refreshRef.current(false), 60000);
    const reconnect = () => { connection.disconnect(); connection.connect(); };
    window.addEventListener('auth-token-changed', reconnect);
    connection.connect();
    return () => {
      clearTimeout(refreshTimer);
      clearInterval(interval);
      window.removeEventListener('auth-token-changed', reconnect);
      connection.off('disconnect');
      connection.disconnect();
      setSocket(null);
    };
  }, [userId, addNotification]);
  useEffect(() => { refresh(); return cancel; }, [refresh, cancel]);

  const mutate = async (method, path) => {
    if (busy) return;
    setBusy(true);
    try {
      await api[method](path);
      if (currentUser.current === userId) await refreshRef.current(false);
    } catch (err) {
      if (currentUser.current === userId) setError(apiError(err));
    } finally {
      if (currentUser.current === userId) setBusy(false);
    }
  };
  const inScope = owner === userId;
  return <NotificationContext.Provider value={{
    notifications: inScope ? notifications : [], unreadCount: inScope ? unreadCount : 0, socket: inScope ? socket : null,
    error, loading, busy, page, totalPages, setPage, refresh, addNotification,
    markAsRead: id => mutate('patch', `/notifications/${id}/read`),
    markAllAsRead: () => mutate('patch', '/notifications/read-all'),
    deleteNotification: id => mutate('delete', `/notifications/${id}`)
  }}>
    {children}
    <div aria-live="polite" className="fixed bottom-5 right-4 left-4 sm:left-auto z-[9999] flex flex-col gap-2 sm:w-80">
      {inScope && toasts.map(toast => <div key={toast.id} className="p-4 rounded-xl shadow-xl border border-emerald-200 bg-white text-slate-900">
        <div className="flex justify-between gap-3"><strong className="text-sm">{toast.title}</strong><button aria-label="Dismiss notification" onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}>×</button></div>
        <p className="text-sm text-slate-600 mt-1">{toast.message}</p>
        {toast.path && <a className="text-sm underline" href={toast.path}>View update</a>}
      </div>)}
    </div>
  </NotificationContext.Provider>;
};
