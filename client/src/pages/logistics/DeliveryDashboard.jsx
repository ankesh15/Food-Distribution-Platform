import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Chip, Grid, Pagination, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../../context/AuthContext';
import { Choices, readable } from '../verificationFields';
import useDeliveryRefresh from './useDeliveryRefresh';
import PageFeedback from '../../components/PageFeedback';
import VolunteerPreferences from './VolunteerPreferences';
import logistics from '../../../../shared/logistics.json';

function Card({ record, recommendation, submit, busy }) {
  return <Paper variant="outlined" sx={{ height: '100%', p: 2 }}>
    <Stack spacing={1}>
      <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
        <Typography component="h3" variant="h6">{record.title}</Typography>
        <Chip label={readable(record.status)} size="small" />
      </Stack>
      <Typography color="text.secondary">{record.pickupCity} → {record.destinationCity}</Typography>
      <Typography variant="body2">{record.quantity.amount} {record.quantity.unit}{record.storage ? ` · ${record.storage}` : ''}</Typography>
      <Typography variant="body2">Pickup {new Date(record.pickupStart).toLocaleString()} – {new Date(record.pickupEnd).toLocaleString()}</Typography>
      {recommendation && record.route && <Typography variant="body2">{record.route.score}/100 · estimated {Math.ceil(record.route.arrivalSeconds / 60)} min to pickup · {(record.route.roadMeters / 1000).toFixed(1)} km road distance</Typography>}
      {recommendation && record.feasibility && !record.route && <Typography variant="body2">Confirm travel time before accepting. Road feasibility is unavailable.</Typography>}
      {recommendation && !record.mappedPickup && <Typography variant="caption">Pickup matched by city. Distance is unavailable.</Typography>}
      {recommendation ? <Stack direction="row" spacing={1}>
        <Button onClick={() => submit(record._id, 'accept')} variant="contained" disabled={busy}>Accept</Button>
        <Button onClick={() => submit(record._id, 'decline')} disabled={busy}>Decline</Button>
      </Stack> : <Button component={Link} to={`/deliveries/${record._id}`} sx={{ alignSelf: 'start' }}>
        Open delivery {record.unread > 0 && `· ${record.unread} unread`}
      </Button>}
    </Stack>
  </Paper>;
}

const addressFields = [
  ['street', 'Street address', 160], ['city', 'City', 80], ['state', 'State or region', 80], ['country', 'Country', 80],
  ['zipCode', 'Postal code (optional)', 24], ['instructions', 'Drop-off instructions (optional)', 200]
];
function Booking({ api, donation }) {
  const navigate = useNavigate();
  const [address, setAddress] = useState({});
  const [point, setPoint] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await api.post('/deliveries', { donationId: donation, destination: { ...address, coordinates: point || undefined } });
      navigate(`/deliveries/${data.delivery._id}`);
    } catch (error) { setError(apiError(error)); }
    finally { setBusy(false); }
  }
  return <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
    <Stack component="form" onSubmit={submit} spacing={2}>
      <Typography component="h2" variant="h5">Request volunteer delivery</Typography>
      <Typography>Your drop-off details are shared with participants during the active delivery. Direct pickup resumes if the task is cancelled before collection.</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      <Grid container spacing={2}>
        {addressFields.map(([key, label, max], index) => <Grid key={key} size={{ xs: 12, sm: 6 }}>
          <TextField fullWidth required={index < 4} label={label} value={address[key] || ''}
            slotProps={{ htmlInput: { maxLength: max } }} onChange={event => setAddress(current => ({ ...current, [key]: event.target.value }))} />
        </Grid>)}
      </Grid>
      <Stack direction="row" spacing={1} flexWrap="wrap">
        {navigator.geolocation && <Button disabled={busy} onClick={() => navigator.geolocation.getCurrentPosition(position => {
          setError(''); setPoint([position.coords.longitude, position.coords.latitude]);
        }, () => setError('Browser location is unavailable. You can still use the address.'))}>Use current position for drop-off</Button>}
        {point && <Button disabled={busy} onClick={() => setPoint(null)}>Remove drop-off pin</Button>}
      </Stack>
      <Stack direction="row" spacing={1} flexWrap="wrap">
        <Button type="submit" variant="contained" disabled={busy}>Request delivery</Button>
        <Button component={Link} to={`/donations/${donation}`}>Return to donation</Button>
      </Stack>
    </Stack>
  </Paper>;
}

function useDeliveryList(api, path, filter, enabled, reload) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api.get(path, { signal: controller.signal, params: { page, limit: 9, status: filter === 'all' ? undefined : filter } })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (page > Math.max(data.totalPages, 1)) setPage(Math.max(data.totalPages, 1));
        else { setData(data); setError(''); }
      }).catch(error => { if (!controller.signal.aborted) setError(apiError(error)); });
    return () => controller.abort();
  }, [api, path, enabled, page, attempt, filter, reload]);
  return { data, error, page, setPage, refresh };
}

export default function DeliveryDashboard() {
  const { api, user } = useAuth();
  const volunteer = user.role === 'volunteer';
  const [params] = useSearchParams();
  const donation = params.get('donation');
  const [filter, setFilter] = useState('all');
  const [verification, setVerification] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const tasks = useDeliveryList(api, '/deliveries/recommendations', 'all', volunteer && verification === 'verified', reload);
  const list = useDeliveryList(api, '/deliveries', filter, true, reload);
  const refresh = useCallback(() => setReload(value => value + 1), []);
  useDeliveryRefresh('delivery-changed', refresh);
  useDeliveryRefresh('delivery-message-changed', list.refresh, undefined, false);

  async function assign(id, action) {
    setError(''); setBusy(true);
    try {
      await api.post(`/deliveries/${id}/actions/${action}`);
      if (action === 'accept') navigate(`/deliveries/${id}`);
    } catch (error) { setError(apiError(error)); }
    finally { refresh(); setBusy(false); }
  }

  return <Stack spacing={3}>
    <Typography component="h1" variant="h3">{volunteer ? 'Volunteer delivery dashboard' : user.role === 'admin' ? 'Delivery operations' : 'Delivery coordination'}</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {donation && ['recipient', 'admin'].includes(user.role) && <Booking key={donation} api={api} donation={donation} />}
    <Typography component="h2" variant="h5">{volunteer ? 'Active assignments and delivery history' : user.role === 'admin' ? 'Platform delivery tasks' : 'Your delivery tasks'}</Typography>
    <Choices label="Filter delivery status" value={filter} options={['all', ...logistics.statuses]} onChange={event => { setFilter(event.target.value); list.setPage(1); }} />
    <PageFeedback loading={!list.data && !list.error} error={list.error} onRetry={list.refresh}
      empty={list.data?.deliveries.length === 0 && 'No matching deliveries.'} />
    <Grid container spacing={2}>{list.data?.deliveries.map(record => <Grid key={record._id} size={{ xs: 12, md: 6, lg: 4 }}><Card record={record} /></Grid>)}</Grid>
    {list.data?.totalPages > 1 && <Pagination count={list.data.totalPages} page={list.page} onChange={(_, value) => list.setPage(value)} />}
    {volunteer && <>
      {verification === 'verified' && <>
        <Typography component="h2" variant="h5">Recommended tasks</Typography>
        <PageFeedback loading={!tasks.data && !tasks.error} error={tasks.error} onRetry={tasks.refresh}
          empty={tasks.data?.tasks.length === 0 && 'No tasks match your current availability and capabilities.'} />
        <Grid container spacing={2}>{tasks.data?.tasks.map(record => <Grid key={record._id} size={{ xs: 12, md: 6, lg: 4 }}>
          <Card record={record} recommendation submit={assign} busy={busy} />
        </Grid>)}</Grid>
        {tasks.data?.totalPages > 1 && <Pagination count={tasks.data.totalPages} page={tasks.page} onChange={(_, value) => tasks.setPage(value)} />}
      </>}
      <VolunteerPreferences api={api} onSaved={refresh} onVerification={setVerification} />
    </>}
  </Stack>;
}
