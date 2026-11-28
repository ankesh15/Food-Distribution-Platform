import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError } from '../../context/AuthContext';
import PageFeedback from '../../components/PageFeedback';
import useDeliveryRefresh from './useDeliveryRefresh';

export default function DeliveryChat({ api, id, user, readOnly }) {
  const [data, setData] = useState(null);
  const [older, setOlder] = useState([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState('');
  const current = useRef();

  const refresh = useCallback(async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    try {
      const { data } = await api.get(`/deliveries/${id}/messages`, { signal: controller.signal });
      if (!controller.signal.aborted) { setData(data); setLoadError(''); }
    } catch (error) { if (!controller.signal.aborted) setLoadError(apiError(error)); }
  }, [api, id]);
  useEffect(() => { refresh(); return () => current.current?.abort(); }, [refresh]);
  useDeliveryRefresh('delivery-message-changed', refresh, id);

  async function transact(action) {
    setError(''); setStatus(''); setBusy(true);
    try { await action(); }
    catch (error) { setError(apiError(error)); }
    finally { setBusy(false); }
  }

  const messages = [...new Map([...older.flatMap(page => page.messages), ...(data?.messages || [])].map(message => [message._id, message])).values()]
    .sort((left, right) => left.sequence - right.sequence);
  const before = older.length ? older.at(-1).nextBefore : data?.nextBefore;
  return <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">Delivery conversation {data?.unread > 0 && `· ${data.unread} unread`}</Typography>
      <PageFeedback loading={!data && !loadError} error={loadError} onRetry={refresh} empty={data?.messages.length === 0 && 'No messages yet.'} />
      {error && <Alert severity="error">{error}</Alert>}
      {status && <Alert severity="success">{status}</Alert>}
      {before && <Button disabled={busy} onClick={() => transact(async () => {
        const { data } = await api.get(`/deliveries/${id}/messages`, { params: { before } });
        setOlder(previous => [...previous, data]);
      })}>Load earlier messages</Button>}
      {messages.map(message => <Box key={message._id} sx={{ p: 1, borderBottom: 1, borderColor: 'divider', overflowWrap: 'anywhere' }}>
        <Typography variant="caption">{message.sender === user._id ? 'You' : 'Delivery participant'} · {new Date(message.createdAt).toLocaleString()}</Typography>
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{message.body}</Typography>
        {message.sender !== user._id && <Button size="small" onClick={() => { setReport(message._id); setReason(''); }}>Report message</Button>}
        {report === message._id && <Stack component="form" spacing={1} onSubmit={event => {
          event.preventDefault();
          transact(async () => {
            await api.post(`/deliveries/${id}/messages/${message._id}/report`, { details: reason });
            setReport(null); setStatus('Report sent to moderation.');
          });
        }}>
          <TextField required label="Reason for reporting" value={reason} onChange={event => setReason(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 1200 } }} />
          <Stack direction="row" gap={1}><Button type="submit" disabled={busy}>Submit report</Button>
            <Button onClick={() => setReport(null)}>Cancel report</Button></Stack>
        </Stack>}
      </Box>)}
      {data?.unread > 0 && messages.length > 0 &&
        <Button disabled={busy} sx={{ alignSelf: 'start' }} onClick={() => transact(async () => {
          await api.post(`/deliveries/${id}/messages/read`, { through: messages.at(-1).sequence }); refresh();
        })}>Mark conversation read</Button>}
      {!readOnly && <Stack component="form" spacing={1} onSubmit={event => {
        event.preventDefault();
        transact(async () => { await api.post(`/deliveries/${id}/messages`, { body: draft }); setDraft(''); refresh(); });
      }}>
        <TextField required multiline label="Message participants" value={draft} onChange={event => setDraft(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 1200 } }} />
        <Button type="submit" disabled={busy || !draft.trim()} variant="contained" sx={{ alignSelf: 'start' }}>Send message</Button>
      </Stack>}
    </Stack>
  </Paper>;
}
