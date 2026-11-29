import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Grid, MenuItem, Pagination, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../context/AuthContext';
import PageFeedback from '../components/PageFeedback';
import useLatestRequest from '../useLatestRequest';
import rules from '../../../shared/food-safety.json';

const number = value => value == null ? 'Unavailable' : Number(value.toFixed(2)).toLocaleString();
function Breakdown({ title, rows, valueKey = 'count', labelKey = '_id' }) {
  const max = Math.max(1, ...rows.map(row => row[valueKey] || 0));
  return <Card sx={{ height: '100%' }}><CardContent><Typography component="h2" variant="h5" sx={{ mb: 2 }}>{title}</Typography>
    {!rows.length ? <Typography color="text.secondary">No records in this period.</Typography> : <TableContainer tabIndex={0} role="region" aria-label={`${title} data table`}><Table size="small" aria-label={title}>
      <TableHead><TableRow><TableCell>Category / period</TableCell><TableCell align="right">Recorded value</TableCell></TableRow></TableHead>
      <TableBody>{rows.map((row, index) => <TableRow key={index}><TableCell sx={{ minWidth: 120 }}>
        {String(row[labelKey] ?? 'Unknown')}
        <Box aria-hidden="true" sx={{ mt: 1, height: 6, bgcolor: '#edf3eb', borderRadius: 1 }}><Box sx={{ width: `${(row[valueKey] || 0) / max * 100}%`, height: '100%', bgcolor: 'primary.main', borderRadius: 1 }} /></Box>
      </TableCell><TableCell align="right">{number(row[valueKey])}</TableCell></TableRow>)}</TableBody>
    </Table></TableContainer>}
  </CardContent></Card>;
}
function Forecast({ api, role, filters }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  if (!['donor', 'recipient', 'admin'].includes(role)) return null;
  return <Card sx={{ mt: 3 }}><CardContent><Typography component="h2" variant="h5">Planning forecasts</Typography>
    <Typography color="text.secondary" sx={{ my: 1 }}>Historical baselines need at least 84 complete days, 50 active days and 200 records. Estimates never replace food safety checks.</Typography>
    <Stack direction="row" flexWrap="wrap" gap={1}>{(role === 'admin' ? ['demand', 'surplus'] : [role === 'recipient' ? 'demand' : 'surplus']).map(kind => <Button key={kind} disabled={busy || (kind === 'demand' && !filters.unit)} onClick={async () => {
      setBusy(true); setError(''); setData(null);
      try { const { data } = await api.get(`/analytics/forecast/${kind}`, { params: filters }); setData(data); }
      catch (error) { setError(apiError(error)); } finally { setBusy(false); }
    }}>Assess {kind} forecast</Button>)}</Stack>
    {role !== 'donor' && !filters.unit && <Typography variant="body2">Choose one measurement unit to assess demand.</Typography>}
    {error && <Alert severity="error">{error}</Alert>}
    {data && <><Alert severity={data.status === 'available' ? 'info' : 'warning'} sx={{ my: 2 }}>{data.status === 'available' ? `Baseline estimate · ${data.method} · ${data.unit}` : data.reason}</Alert>
      <Typography variant="body2">Coverage: {data.coverage.days} days, {data.coverage.nonzeroDays} active days, {data.coverage.observations} records.</Typography>
      {data.predictions && <><Typography variant="body2">Holdout MAE {number(data.evaluation.mae)} · RMSE {number(data.evaluation.rmse)}. {data.uncertainty}</Typography>
        <Breakdown title="Predicted next seven days (estimates)" rows={data.predictions.map(row => ({ _id: `${row.date} · ${number(row.lower)}–${number(row.upper)}`, count: row.estimate }))} /></>}
    </>}
  </CardContent></Card>;
}
function EventHistory({ api, filters }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  async function load(next) {
    setBusy(true); setError('');
    try { const { data } = await api.get('/analytics/events', { params: { from: filters.from, to: filters.to, page: next } }); setData(data); setPage(next); }
    catch (error) { setError(apiError(error)); } finally { setBusy(false); }
  }
  return <Card sx={{ mt: 3 }}><CardContent><Typography component="h2" variant="h5">Sanitized operational event history</Typography>
    <Typography variant="body2" color="text.secondary">Source facts with deduplicated IDs, retained for 400 days. Authentication audit logs remain in protected server logs.</Typography>
    <Button disabled={busy} onClick={() => load(1)}>Load event history</Button>{error && <Alert severity="error">{error}</Alert>}
    {data && <><Breakdown title="Operational events" rows={data.events.map(row => ({ _id: `${new Date(row.at).toLocaleString()} · ${row.kind}`, count: row.amount ?? 1 }))} />
      {data.totalPages > 1 && <Pagination count={Math.min(data.totalPages, 999)} page={page} siblingCount={0} onChange={(_, next) => load(next)} />}</>}
  </CardContent></Card>;
}
export default function Analytics() {
  const { api, user } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const [filters, setFilters] = useState({ from: new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10), to: today, interval: 'week', category: '', unit: '' });
  const [applied, setApplied] = useState(filters), [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [exporting, setExporting] = useState(false);
  const { start, cancel } = useLatestRequest();
  const params = Object.fromEntries(Object.entries(applied).filter(([, value]) => value !== ''));
  const queryKey = JSON.stringify(params);
  const load = useCallback(async () => {
    const signal = start(); setLoading(true); setError('');
    try { const response = await api.get('/analytics/summary', { params: JSON.parse(queryKey), signal }); if (!signal.aborted) setData(response.data); }
    catch (error) { if (!signal.aborted) { setError(apiError(error)); setData(null); } } finally { if (!signal.aborted) setLoading(false); }
  }, [api, queryKey, start]);
  useEffect(() => { load(); return cancel; }, [load, cancel]);
  const field = key => event => setFilters(current => ({ ...current, [key]: event.target.value }));
  const cards = data ? user.role === 'volunteer' ? [['Delivered', data.deliveries.states.delivered || 0], ['Accepted assignments', data.deliveries.acceptedAssignments], ['Delivery success', data.deliveries.successRate == null ? 'Unavailable' : `${data.deliveries.successRate}%`]] : [['Donations', data.donations.total], ['Completed', data.donations.states.completed || 0], ['Completion rate', data.donations.completionRate == null ? 'Unavailable' : `${data.donations.completionRate}%`], ['Expired', data.donations.states.expired || 0]] : [];
  return <Box>
    <Typography component="h1" variant="h2">Impact you can measure</Typography><Typography color="text.secondary" sx={{ mt: 1, mb: 3 }}>Actual records for {data?.scope || 'your authorized scope'}. Dates and groups use UTC.</Typography>
    <Stack component="form" onSubmit={event => { event.preventDefault(); setApplied({ ...filters }); }} direction="row" flexWrap="wrap" gap={2} sx={{ mb: 3 }}>
      <TextField label="From (UTC)" type="date" value={filters.from} onChange={field('from')} slotProps={{ inputLabel: { shrink: true } }} required />
      <TextField label="Through (UTC)" type="date" value={filters.to} onChange={field('to')} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }} required />
      <TextField select label="Group by" value={filters.interval} onChange={field('interval')} sx={{ minWidth: 130 }}>{['day','week','month'].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}</TextField>
      <TextField select label="Category" value={filters.category} onChange={field('category')} sx={{ minWidth: 150 }}><MenuItem value="">All categories</MenuItem>{rules.categories.map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}</TextField>
      <TextField select label="Measurement unit" value={filters.unit} onChange={field('unit')} sx={{ minWidth: 150 }}><MenuItem value="">All units, kept separate</MenuItem>{rules.units.map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}</TextField>
      <Button type="submit" variant="contained" disabled={loading}>Apply dates and filters</Button><Button onClick={load} disabled={loading}>Refresh</Button>
      <Button disabled={!data || loading || exporting} onClick={async () => {
        setExporting(true); setError('');
        try { const response = await api.get('/analytics/export', { params, responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = 'foodshare-impact.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
        catch (error) { setError(apiError(error)); } finally { setExporting(false); }
      }}>Download CSV</Button>
    </Stack>
    <PageFeedback loading={loading} error={error} onRetry={load} />
    {data && !loading && <>
      <Grid container spacing={2} sx={{ mb: 3 }}>{cards.map(([label,value]) => <Grid key={label} size={{ xs: 12, sm: 6, lg: 3 }}><Card><CardContent><Typography color="text.secondary">{label}</Typography><Typography variant="h3">{value}</Typography></CardContent></Card></Grid>)}</Grid>
      {data.comparison && <Typography sx={{ mb: 2 }}>Previous equal period: {data.comparison.previousTotal} listings · Change: {data.comparison.changeInListings} listings. Both cohorts use current status.</Typography>}
      <Alert severity="info" sx={{ mb: 3 }}>{data.definitions.cohort} {data.definitions.units}</Alert>
      <Grid container spacing={2}>
        {(user.role !== 'volunteer' ? [['Donation creation trends', data.donations.trend.map(row => ({ _id: `${row._id.slice(0,10)} · ${row.completed} complete · ${row.expired} expired`, count: row.count }))], ['Donation categories', data.donations.categories], ['Food redistributed by unit', data.donations.quantities.map(row => ({ ...row, count: row.amount }))], ['Donation states', Object.entries(data.donations.states).map(([_id,count])=>({_id,count}))]] : []).concat([
          ['Delivery states', Object.entries(data.deliveries.states).map(([_id,count])=>({_id,count}))], ['Food transported by unit', data.deliveries.quantities.map(row=>({...row,count:row._id === 'unmeasured' ? row.requests : row.amount}))], ['Food request categories', data.requests.categories], ['Remaining demand by unit', data.requests.outstanding.map(row=>({_id:`${row._id} · ${row.requests} requests`,count:row._id === 'unmeasured' ? row.requests : row.amount}))]
        ]).map(([title,rows])=><Grid key={title} size={{ xs:12,md:6 }}><Breakdown title={title} rows={rows}/></Grid>)}
      </Grid>
      <Card sx={{ mt: 3 }}><CardContent><Typography component="h2" variant="h5">Timing and matching outcomes</Typography>
        <Typography>Creation to claim: {number(data.donations.timing.minutesToClaim)} minutes · Claim to pickup: {number(data.donations.timing.minutesClaimToPickup)} minutes</Typography>
        <Typography>Pickup to delivery: {number(data.deliveries.timing.minutesPickupToDelivery)} minutes · Request fulfillment: {number(data.requests.timing.minutesToFulfill)} minutes</Typography>
        <Typography>Requests fulfilled: {data.requests.states.filled || 0}/{data.requests.total} · Fulfillment rate {number(data.requests.fulfillmentRate)}%</Typography>
        <Typography>Recommendations: {data.matching.generated} · Accepted {data.matching.accepted} · Completed {data.matching.completed} · Average accepted score {number(data.matching.acceptedScore)}</Typography>
        <Typography>Allocation fairness (Jain index, allocated recipients only): {number(data.donations.fairness?.jainIndex)}</Typography>
        <Typography variant="body2" color="text.secondary">{data.definitions.recommendations} {data.definitions.travel}</Typography>
      </CardContent></Card>
      {data.operational && <><Grid container spacing={2} sx={{ mt: 1 }}>{[
        ['Registered accounts (current)',Object.entries(data.operational.registeredAccounts || {}).map(([_id,count])=>({_id,count}))],
        ['Current active accounts',Object.entries(data.operational.activeAccounts).map(([_id,count])=>({_id,count}))],
        ['Current organization status',Object.entries(data.operational.organizationStates).map(([_id,count])=>({_id,count}))],
        ['Declared regional demand',data.requests.regions],['Incident states',data.operational.incidents.states],['Verification activity',data.operational.verificationActivity],
        ['Background job states',data.operational.jobStates.map(row=>({_id:`${row._id.kind} · ${row._id.state}`,count:row.count}))]
      ].map(([title,rows])=><Grid key={title} size={{ xs:12,md:6 }}><Breakdown title={title} rows={rows}/></Grid>)}</Grid><Alert severity="info" sx={{ mt:2 }}>{data.operational.note}</Alert>
        <Typography sx={{ mt: 2 }}>Approved volunteers: {data.operational.approvedVolunteers} · Active assignments: {data.operational.activeVolunteerAssignments}</Typography>
        <EventHistory key={queryKey} api={api} filters={params}/></>}
      <Forecast key={queryKey} api={api} role={user.role} filters={params}/>
    </>}
  </Box>;
}
