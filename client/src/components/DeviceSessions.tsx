import { useCallback, useEffect, useState } from 'react';
import type { AxiosInstance } from 'axios';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { apiError, useAuth } from '../context/AuthContext';
import type { DeviceSession, DeviceSessionsResponse } from '../../../shared/contracts';
import PageFeedback from './PageFeedback';

export default function DeviceSessions() {
  const {
    api,
    logout
  }: { api: AxiosInstance; logout: (localOnly?: boolean, all?: boolean) => Promise<boolean> } =
    useAuth();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const { data } = await api.get<DeviceSessionsResponse>('/auth/sessions', { signal });
        if (!signal?.aborted) {
          setSessions(data.sessions);
          setError('');
        }
      } catch (failure) {
        if (!signal?.aborted) setError(apiError(failure));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api]
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  async function revoke(session?: DeviceSession) {
    setBusy(true);
    setError('');
    try {
      if (!session || session.current) {
        if (await logout(false, !session)) navigate('/', { replace: true });
      } else {
        await api.delete(`/auth/sessions/${session.id}`);
        await load();
      }
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card sx={{ mt: 4 }}>
      <CardContent>
        <Typography component="h2" variant="h5">
          Signed-in devices
        </Typography>
        <PageFeedback
          loading={loading}
          onRetry={() => load()}
          empty={!sessions.length && 'No active devices.'}
        />
        {error && <Alert severity="error">{error}</Alert>}
        {!loading &&
          sessions.map((session) => (
            <Stack
              key={session.id}
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              sx={{ my: 2 }}
            >
              <Box>
                <Typography>
                  {session.label}
                  {session.current ? ' · This device' : ''}
                </Typography>
                <Typography variant="caption">
                  Signed in {new Date(session.createdAt).toLocaleString()}
                </Typography>
              </Box>
              <Button disabled={busy} onClick={() => revoke(session)}>
                Sign out device
              </Button>
            </Stack>
          ))}
        <Button color="error" disabled={busy || loading} onClick={() => revoke()}>
          Sign out all devices
        </Button>
      </CardContent>
    </Card>
  );
}
