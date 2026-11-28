import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Chip, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../../context/AuthContext';
import { Choices, readable } from '../verificationFields';
import PageFeedback from '../../components/PageFeedback';
import useDeliveryRefresh from './useDeliveryRefresh';
import DeliveryChat from './DeliveryChat';
import DeliveryTracking from './DeliveryTracking';
import rules from '../../../../shared/logistics.json';

function Actions({ api, user, delivery, restricted, refresh }) {
  const { _id, donor, recipient, volunteer, status, pickedUpAt } = delivery;
  const [action, setAction] = useState('');
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [proof, setProof] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isVolunteer = user._id === volunteer;
  const coordinator = [donor, recipient].includes(user._id) || user.role === 'admin';
  const proofKind = donor === user._id && status === 'assigned' ? 'pickup' :
    recipient === user._id && ['picked-up', 'in-transit'].includes(status) ? 'deliver' : null;
  const options = Object.entries(rules.transitions).filter(([key, rule]) => {
    if (!rule.from.includes(status)) return false;
    if (['cancel', 'reassign'].includes(key)) return coordinator && !pickedUpAt && (key === 'cancel' || !restricted);
    if (key === 'fail') return coordinator || isVolunteer;
    return key !== 'accept' && isVolunteer && !restricted;
  }).map(([key]) => key);
  const needsCode = ['pickup', 'deliver'].includes(action);
  const needsReason = ['cancel', 'reassign', 'fail'].includes(action);
  const selected = options.includes(action);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post(`/deliveries/${_id}/actions/${action}`, { code: needsCode ? code : undefined, reason: needsReason ? reason : undefined });
      setAction(''); setCode(''); setReason(''); setProof(null); refresh();
    } catch (error) { setError(apiError(error)); refresh(); }
    finally { setBusy(false); }
  }

  async function issue() {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/deliveries/${_id}/proof/${proofKind}`);
      setProof(data);
    } catch (error) { setError(apiError(error)); }
    finally { setBusy(false); }
  }

  if (!options.length && (!proofKind || restricted)) return null;
  return <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">Handover and assignment actions</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {proofKind && !restricted && <>
        <Typography>Generate a code at the handover and show it to the assigned volunteer in person.</Typography>
        <Button key={proofKind} sx={{ alignSelf: 'start' }} variant="outlined" onClick={issue} disabled={busy}>
          Generate {proofKind === 'pickup' ? 'pickup' : 'delivery'} code
        </Button>
        {proof && <Alert severity="info"><strong>{proof.code}</strong> · expires {new Date(proof.expiresAt).toLocaleTimeString()}</Alert>}
      </>}
      {options.length > 0 && <Stack component="form" spacing={2} onSubmit={submit}>
        <Choices label="Delivery action" value={selected ? action : ''} required options={options}
          onChange={event => { setAction(event.target.value); setCode(''); setReason(''); }} />
        {needsReason && selected && <TextField label="Reason" required value={reason} onChange={event => setReason(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 400 } }} />}
        {needsCode && selected && <TextField label="Confirmation code" required value={code} onChange={event => setCode(event.target.value)}
          slotProps={{ htmlInput: { maxLength: 8, pattern: '[0-9]{8}', inputMode: 'numeric', autoComplete: 'off' } }} />}
        <Button type="submit" variant="contained" disabled={busy || !selected} sx={{ alignSelf: 'start' }}>Apply delivery action</Button>
      </Stack>}
    </Stack>
  </Paper>;
}

export default function DeliveryDetail() {
  const { api, user } = useAuth();
  const { id } = useParams();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const activeRequest = useRef();
  const refresh = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      const { data } = await api.get(`/deliveries/${id}`, { signal: controller.signal });
      if (!controller.signal.aborted) { setResult(data); setError(''); }
    } catch (error) { if (!controller.signal.aborted) { setError(apiError(error)); setResult(null); } }
  }, [api, id]);
  useEffect(() => { refresh(); return () => activeRequest.current?.abort(); }, [refresh]);
  useDeliveryRefresh('delivery-changed', refresh, id);

  if (!result || result.delivery._id !== id) return <Stack spacing={2}>
    <Button component={Link} to="/deliveries" sx={{ alignSelf: 'start' }}>Back to deliveries</Button>
    <PageFeedback loading={!error} error={error} onRetry={refresh} />
  </Stack>;
  const { delivery, events, restricted } = result;
  const member = [delivery.donor, delivery.recipient, delivery.volunteer].includes(user._id);
  return <Stack spacing={3}>
    <Button component={Link} to="/deliveries" sx={{ alignSelf: 'start' }}>Back to deliveries</Button>
    <Stack spacing={1} direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }}>
      <Typography component="h1" variant="h3">{delivery.title}</Typography><Chip label={readable(delivery.status)} />
    </Stack>
    <Typography>{delivery.pickupCity} → {delivery.destinationCity} · {delivery.quantity.amount} {delivery.quantity.unit}</Typography>
    <Typography>Pickup ends {new Date(delivery.pickupEnd).toLocaleString()} · Safe consumption deadline {new Date(delivery.deadline).toLocaleString()}</Typography>
    {restricted && <Alert severity="warning">This delivery is restricted. Do not hand over the food. Contact the delivery coordinator.</Alert>}
    {delivery.status === 'failed' && delivery.pickedUpAt && <Alert severity="warning">The donation was collected before the delivery failed. Follow the local incident and disposal procedure.</Alert>}
    {(member || user.role === 'admin') && <Button component={Link} to={`/donations/${delivery.donation}`} sx={{ alignSelf: 'start' }}>Open donation</Button>}
    <Actions key={`${id}/${delivery.thread}/${delivery.status}`} api={api} user={user} delivery={delivery} restricted={restricted} refresh={refresh} />
    {delivery.canTrack && delivery.pickup && delivery.dropoff && <DeliveryTracking key={`tracking/${id}/${delivery.thread}`} api={api} delivery={delivery} volunteer={user._id === delivery.volunteer} />}
    {member && delivery.volunteer && <DeliveryChat key={`chat/${id}/${delivery.thread}`} api={api} id={id} user={user}
      readOnly={restricted || !rules.active.includes(delivery.status)} />}
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <Stack spacing={1.5}>
        <Typography variant="h5" component="h2">Delivery progress</Typography>
        {events.map(event => <Typography key={event._id} sx={{ overflowWrap: 'anywhere' }}>
          {new Date(event.at).toLocaleString()} · {readable(event.to)}{event.reason && ` · ${event.reason}`}
        </Typography>)}
      </Stack>
    </Paper>
  </Stack>;
}
