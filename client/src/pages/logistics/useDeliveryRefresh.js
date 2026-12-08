import { useEffect } from 'react';
import { useNotifications } from '../../context/NotificationContext';

export default function useDeliveryRefresh(event, callback, id, interval = 30_000) {
  const { socket } = useNotifications() || {};
  useEffect(() => {
    const refresh = payload => { if (!id || !payload || id === payload.deliveryId) callback(); };
    socket?.on(event, refresh);
    socket?.on('connect', refresh);
    const timer = interval ? setInterval(refresh, interval) : null;
    return () => {
      socket?.off(event, refresh);
      socket?.off('connect', refresh);
      if (timer) clearInterval(timer);
    };
  }, [event, callback, socket, id, interval]);
}
