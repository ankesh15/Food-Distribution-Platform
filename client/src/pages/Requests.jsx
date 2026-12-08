import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Box, Typography, Stack, Button, Card, CardContent, Grid, Dialog, DialogTitle, DialogContent, DialogActions, TextField, MenuItem, Alert, Pagination, Checkbox, FormControlLabel } from '@mui/material';
import { useAuth, apiError } from '../context/AuthContext';
import { Choices } from './verificationFields';
import safetyRules from '../../../shared/food-safety.json';
import PageFeedback from '../components/PageFeedback';
import StatusChip from '../components/StatusChip';
import useLatestRequest from '../useLatestRequest';
const initial = { title: '', description: '', foodType: 'other', quantity: '', location: '', publicArea: '', urgency: 'medium', amount: '', unit: 'servings', peopleServed: '', expiresAt: '', earliestAt: '', latestAt: '', storage: [], excludedAllergens: [], vegetarianOnly: false };
export default function Requests() {
  const { user, api } = useAuth();
  const [requests, setRequests] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [params] = useSearchParams();
  const requestId = params.get('request');
  const { start, cancel } = useLatestRequest();
  const load = useCallback(async () => {
    const signal = start();
    setLoading(true);
    try {
      const { data } = await api.get('/requests', { params: requestId ? { request: requestId } : { page }, signal });
      if (!signal.aborted) { setRequests(data.requests); setTotalPages(data.totalPages); setError(''); }
    } catch (err) { if (!signal.aborted) { setRequests([]); setError(apiError(err)); } }
    finally { if (!signal.aborted) setLoading(false); }
  }, [api, page, requestId, start]);
  useEffect(() => { load(); return cancel; }, [load, cancel]);
  const submit = async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setFormError('');
    try {
      const payload = { ...form, expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : undefined,
        structuredQuantity: form.amount ? { amount: Number(form.amount), unit: form.unit, peopleServed: form.peopleServed ? Number(form.peopleServed) : undefined } : undefined,
        requirements: { vegetarianOnly: form.vegetarianOnly, storage: form.storage, excludedAllergens: form.excludedAllergens,
          earliestAt: form.earliestAt ? new Date(form.earliestAt).toISOString() : undefined,
          latestAt: form.latestAt ? new Date(form.latestAt).toISOString() : undefined } };
      await api.post('/requests', payload); setOpen(false); setForm(initial); if (page > 1) setPage(1); else await load(); }
    catch (err) { setFormError(apiError(err)); } finally { setBusy(false); }
  };
  const transition = async (request, status) => {
    setBusy(true); setError('');
    try {
      if (['commit', 'reopen'].includes(status)) await api.post(`/requests/${request._id}/${status}`);
      else await api.patch(`/requests/${request._id}/status`, { status });
      await load();
    } catch (err) { setError(apiError(err)); } finally { setBusy(false); }
  };
  return <Box>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between" sx={{ mb: 3 }}><Box><Typography component="h1" variant="h2">Community food requests</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>Tell local donors what your community needs, and coordinate a supply commitment.</Typography></Box>{['recipient', 'admin'].includes(user.role) && <Button variant="contained" onClick={() => { setFormError(''); setOpen(true); }}>Submit request</Button>}</Stack>
    {requestId && <Button component={Link} to="/requests" sx={{ mb: 2 }}>View all requests</Button>}
    <PageFeedback loading={loading} error={error} onRetry={load} empty={!requests.length && (requestId ? 'This request is unavailable.' : 'No community requests yet. New requests will appear here.')} />
    {!loading && <Grid container spacing={3} sx={{ mt: 1 }}>{requests.map(request => <Grid key={request._id} size={{ xs: 12, md: 6, lg: 4 }}><Card sx={{ height: '100%' }}><CardContent sx={{ p: 3 }}>
      <Stack direction="row" spacing={1} sx={{ mb: 2 }}><StatusChip status={request.status} /><Typography variant="caption" sx={{ color: request.urgency === 'high' ? '#b91c1c' : '#475569', py: 0.5 }}>{request.urgency} priority</Typography></Stack>
      <Typography component="h2" variant="h3">{request.title}</Typography><Typography variant="body2" color="text.secondary" sx={{ my: 1 }}>{request.recipient?.profile?.organization || request.recipient?.profile?.firstName || 'Community member'}</Typography><Typography sx={{ my: 2 }}>{request.description}</Typography><Typography fontWeight={700}>{request.quantity}</Typography><Typography color="text.secondary">{request.location || request.publicArea || 'Collection details shared with participants'}</Typography>
      {[['Recipient', request.recipient], ['Donor', request.committedBy]].map(([label, member]) => member?.profile?.phone ? <Typography variant="body2" sx={{ mt: 1 }} key={label}>{label}: <a href={`tel:${member.profile.phone}`}>{member.profile.phone}</a></Typography> : null)}
      {request.recipient?._id === user._id && request.status === 'open' && <Button component={Link} to={`/recommendations?request=${request._id}`}>Find matching food</Button>}
      {request.status === 'committed' && <Typography variant="body2" sx={{ mt: 2 }}>Supplies committed by {request.committedBy?.profile?.organization || request.committedBy?.profile?.firstName || 'a donor'}. Coordinate collection directly.</Typography>}
      {['donor', 'admin'].includes(user.role) && request.status === 'open' && request.recipient?._id !== user._id && <Button disabled={busy} variant="outlined" sx={{ mt: 2 }} onClick={() => transition(request, 'commit')}>Commit supplies</Button>}
      {request.status === 'committed' && request.committedBy?._id === user._id && <Button disabled={busy} sx={{ mt: 2 }} onClick={() => transition(request, 'reopen')}>Release commitment</Button>}
      {request.recipient?._id === user._id && ['open', 'committed'].includes(request.status) && <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 2 }}>
        {request.status === 'committed' && <><Button disabled={busy} onClick={() => transition(request, 'filled')}>Confirm received</Button><Button disabled={busy} onClick={() => transition(request, 'reopen')}>Reopen request</Button></>}
        <Button color="error" disabled={busy} onClick={() => transition(request, 'cancelled')}>Cancel request</Button>
      </Stack>}
    </CardContent></Card></Grid>)}</Grid>}
    {totalPages > 1 && <Pagination sx={{ mt: 3 }} page={page} count={totalPages} onChange={(event, value) => setPage(value)} />}
    <Dialog open={open} onClose={() => !busy && setOpen(false)} fullWidth maxWidth="sm" aria-labelledby="request-title"><Box component="form" onSubmit={submit}><DialogTitle id="request-title">What does your community need?</DialogTitle><DialogContent>
      {formError && <Alert severity="error">{formError}</Alert>}
      {[
        ['title', 'Request title', 100, true], ['description', 'Requirements and dietary needs', 500, false], ['quantity', 'Quantity, including units', 80, true], ['publicArea', 'Public city or area (optional)', 100, false], ['location', 'Private collection address', 200, true]
      ].map(([key, label, maxLength, required]) => <TextField key={key} label={label} value={form[key]} onChange={event => setForm(prev => ({ ...prev, [key]: event.target.value }))} required={required} inputProps={{ maxLength }} multiline={key === 'description'} rows={key === 'description' ? 3 : 1} margin="normal" fullWidth />)}
      <TextField select fullWidth margin="normal" label="Food category" value={form.foodType} onChange={event => setForm(prev => ({ ...prev, foodType: event.target.value }))}>{['prepared', 'fresh', 'canned', 'frozen', 'baked', 'dairy', 'produce', 'meat', 'pantry', 'other'].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}</TextField>
      <TextField fullWidth margin="normal" label="Measured quantity (optional)" type="number" value={form.amount}
        slotProps={{ htmlInput: { min: 0.1, max: 100000, step: 'any' } }} onChange={event => setForm(prev => ({ ...prev, amount: event.target.value }))} />
      <Choices label="Measurement unit" options={safetyRules.units} value={form.unit} onChange={event => setForm(prev => ({ ...prev, unit: event.target.value }))} />
      <TextField fullWidth margin="normal" label="People served (declared, optional)" type="number" value={form.peopleServed}
        slotProps={{ htmlInput: { min: 1, max: 100000 } }} onChange={event => setForm(prev => ({ ...prev, peopleServed: event.target.value }))} />
      {[['expiresAt', 'Request expiry'], ['earliestAt', 'Preferred collection start'], ['latestAt', 'Preferred completion end']].map(([key, label]) =>
        <TextField key={key} fullWidth margin="normal" label={label} type="datetime-local" value={form[key]}
          slotProps={{ inputLabel: { shrink: true } }} onChange={event => setForm(prev => ({ ...prev, [key]: event.target.value }))} />)}
      {[['storage', 'Supported storage', safetyRules.storage], ['excludedAllergens', 'Exclude allergens', safetyRules.allergens.filter(item => item !== 'none')]].map(([key, label, options]) =>
        <Choices key={key} label={label} margin="normal" options={options} value={form[key]} slotProps={{ select: { multiple: true } }}
          onChange={event => setForm(prev => ({ ...prev, [key]: event.target.value }))} />)}
      <FormControlLabel label="Vegetarian food only" control={<Checkbox checked={form.vegetarianOnly} onChange={event => setForm(prev => ({ ...prev, vegetarianOnly: event.target.checked }))} />} />
      <TextField select fullWidth margin="normal" label="Priority" value={form.urgency} onChange={event => setForm(prev => ({ ...prev, urgency: event.target.value }))}>{['low', 'medium', 'high'].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}</TextField>
    </DialogContent><DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" variant="contained" disabled={busy}>{busy ? 'Publishing…' : 'Publish request'}</Button></DialogActions></Box></Dialog>
  </Box>;
}
