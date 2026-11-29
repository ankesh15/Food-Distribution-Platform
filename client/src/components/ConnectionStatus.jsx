import { useEffect, useState } from 'react';
import { Alert, Button } from '@mui/material';
export default function ConnectionStatus() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change); };
  }, []);
  return online ? null : <Alert severity="warning" action={<Button color="inherit" onClick={() => window.location.reload()}>Retry connection</Button>}>
    You are offline. Reconnect before claiming food, accepting a task or confirming a handover.
  </Alert>;
}
