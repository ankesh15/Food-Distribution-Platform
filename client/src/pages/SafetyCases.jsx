import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Chip, CircularProgress, Pagination, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../context/AuthContext';
import rules from '../../../shared/safety-incidents.json';
import { Choices, readable } from './verificationFields';

const states = Object.keys(rules.transitions);
const outcomes = {
  none: ['hold', 'disposal-required'], hold: ['release', 'disposal-required'],
  'disposal-required': ['disposed'], release: [], disposed: []
};

function ReportForm({ submit, donation, initialType }) {
  const [type, setType] = useState(rules.types.includes(initialType) ? initialType : '');
  const [donationId, setDonation] = useState(donation || '');
  const [subjectId, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  return <Stack component="form" spacing={2} onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    const result = await submit({ type, donationId: donationId.trim() || undefined,
      subjectId: type === 'abuse' ? subjectId.trim() || undefined : undefined, details: details.trim() });
    if (result) setDetails('');
    setBusy(false);
  }}>
    <Choices label="Report type" options={rules.types} value={type} required onChange={event => setType(event.target.value)} />
    <TextField label="Donation ID" value={donationId} required={type !== 'abuse'} onChange={event => setDonation(event.target.value)}
      helperText="Copy the ID from the end of the donation link."
      slotProps={{ htmlInput: { maxLength: 24, pattern: '[A-Fa-f0-9]{24}' } }} />
    {type === 'abuse' && <TextField label="Reported account ID (optional when a donation is linked)" value={subjectId}
      required={!donationId} onChange={event => setSubject(event.target.value)}
      slotProps={{ htmlInput: { maxLength: 24, pattern: '[A-Fa-f0-9]{24}' } }} />}
    <TextField label="What happened?" required multiline minRows={3} value={details}
      helperText="Include what you observed. Leave out medical records and unnecessary personal details."
      slotProps={{ htmlInput: { maxLength: 1200 } }} onChange={event => setDetails(event.target.value)} />
    {type === 'donation-rejection' && <Alert severity="warning">Submitting a rejection stops pickup and distribution of this donation pending review.</Alert>}
    <Button variant="contained" type="submit" disabled={busy} sx={{ alignSelf: 'start' }}>Submit report</Button>
  </Stack>;
}

function Review({ incident, update }) {
  const pending = incident.pendingAction;
  const [status, setStatus] = useState(incident.status);
  const [disposition, setDisposition] = useState(incident.disposition);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (incident.status === 'resolved') return null;
  const nextDispositions = incident.donation && status !== 'open' ? outcomes[incident.disposition] : [];
  const changesOutcome = disposition !== incident.disposition;
  const invalid = (status === incident.status && !changesOutcome) ||
    (status === 'resolved' && ['hold', 'disposal-required'].includes(disposition));
  return <Stack component="form" spacing={1.5} onSubmit={async event => {
    event.preventDefault(); setBusy(true);
    await update(incident._id, pending ? { status: pending.status, disposition: pending.disposition } : { status, disposition, note });
    setBusy(false);
  }}>
    {pending ? <Alert severity="warning">Resume the pending {readable(pending.disposition).toLowerCase()} action before recording another decision.</Alert> : <>
      <Choices label="Investigation status" options={[incident.status, ...rules.transitions[incident.status]]} value={status}
        onChange={event => { setStatus(event.target.value); if (event.target.value === 'open') setDisposition(incident.disposition); }} />
      {incident.donation && <Choices label="Donation disposition" options={[incident.disposition, ...nextDispositions]} value={disposition}
        onChange={event => setDisposition(event.target.value)} />}
      <TextField label="Private investigation note" value={note} required={status === 'escalated' || changesOutcome}
        slotProps={{ htmlInput: { maxLength: 600 } }} onChange={event => setNote(event.target.value)} />
      {status === 'escalated' && <Typography variant="body2">Record who was contacted and when. Contact the appropriate team or authority directly.</Typography>}
      {disposition === 'disposed' && <Typography variant="body2">Record who confirmed disposal and when it took place.</Typography>}
    </>}
    <Button type="submit" variant="contained" disabled={busy || (!pending && invalid)} sx={{ alignSelf: 'start' }}>
      {pending ? 'Resume action' : 'Save investigation'}
    </Button>
  </Stack>;
}

function ReportedMessage({ api, caseId }) {
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function fetchMessage() {
    setLoading(true); setError('');
    try {
      const { data } = await api.get(`/admin/incidents/${caseId}/reported-message`);
      setContent(data.message.body);
    } catch (error) { setError(apiError(error)); }
    finally { setLoading(false); }
  }

  return <Box>
    <Button disabled={loading} onClick={fetchMessage}>View reported message</Button>
    {error && <Alert severity="error">{error}</Alert>}
    {content && <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{content}</Typography>}
  </Box>;
}

export default function SafetyCases() {
  const { api, user } = useAuth();
  const [query] = useSearchParams();
  const admin = user.role === 'admin';
  const base = admin ? '/admin/incidents' : '/incidents';
  const donation = query.get('donation');
  const type = query.get('type');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setLoadError('');
    api.get(base, { signal: controller.signal, params: { page, limit: 10, status: filter === 'all' ? undefined : filter } })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));
        else setResult(data);
      }).catch(error => { if (!controller.signal.aborted) setLoadError(apiError(error)); });
    return () => controller.abort();
  }, [api, base, filter, page, reload]);

  async function mutate(request, success) {
    setError(''); setMessage('');
    try { await request(); setReload(value => value + 1); setMessage(success); return true; }
    catch (error) {
      setError(apiError(error));
      if (admin && (!error.response || error.response.status >= 500 || error.response.status === 409)) {
        setReload(value => value + 1);
      }
      return false;
    }
  }

  return <Stack spacing={2.5} sx={{ maxWidth: 820, mx: 'auto' }}>
    <Typography variant="h4" component="h1">{admin ? 'Safety and moderation queue' : 'Safety and community reports'}</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {message && <Alert severity="success">{message}</Alert>}
    {!admin && <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <ReportForm key={`${donation}/${type}`} donation={donation} initialType={type} submit={values => mutate(() => api.post(base, values), 'Report recorded.')} />
    </Paper>}
    <Typography variant="h6" component="h2">{admin ? 'Investigations' : 'Your reports'}</Typography>
    <Choices label="Filter incident status" value={filter} options={['all', ...states]} onChange={event => { setFilter(event.target.value); setPage(1); }} />
    {!result && !loadError && <CircularProgress aria-label="Loading reports" />}
    {loadError && <Alert severity="error" action={<Button color="inherit" onClick={() => setReload(value => value + 1)}>Retry</Button>}>{loadError}</Alert>}
    {result?.incidents.length === 0 && <Typography>No reports in this status.</Typography>}
    {result?.incidents.map(incident => <Paper variant="outlined" key={incident._id} sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" alignItems="center" spacing={1} useFlexGap flexWrap="wrap">
          <Typography variant="h6">{readable(incident.type)}</Typography><Chip label={readable(incident.status)} />
          {incident.disposition !== 'none' && <Chip variant="outlined" label={readable(incident.disposition)} />}
        </Stack>
        <Typography variant="caption">{new Date(incident.createdAt).toLocaleString()}</Typography>
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{incident.details}</Typography>
        {incident.donation && <Box><Button component={Link} to={`/donations/${incident.donation}`}>Open donation</Button></Box>}
        {admin && <>
          {incident.reportedDelivery && <Box><Button component={Link} to={`/deliveries/${incident.reportedDelivery}`}>Open delivery task</Button></Box>}
          {incident.deliveryMessage && <ReportedMessage api={api} caseId={incident._id} />}
          <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>Reporter {incident.reporter}{incident.subject ? ` · Reported account ${incident.subject}` : ''}</Typography>
          {incident.investigation?.map((entry, index) => <Typography key={index} variant="caption" sx={{ overflowWrap: 'anywhere' }}>
            {new Date(entry.at).toLocaleString()} · {readable(entry.status)} · {readable(entry.disposition)} {entry.note && `· ${entry.note}`}
          </Typography>)}
          <Review key={incident.updatedAt} incident={incident} update={(id, action) => mutate(() => api.patch(`${base}/${id}`, action), 'Investigation updated.')} />
        </>}
      </Stack>
    </Paper>)}
    {result?.totalPages > 1 && <Pagination count={result.totalPages} page={page} onChange={(_, value) => setPage(value)} />}
  </Stack>;
}
