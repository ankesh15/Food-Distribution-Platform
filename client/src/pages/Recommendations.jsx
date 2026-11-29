import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Button, Checkbox, FormControlLabel, Grid, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../context/AuthContext';
import { Choices } from './verificationFields';
import rules from '../../../shared/food-safety.json';

const initial = { origin: ['', ''], capacity: { amount: '', unit: 'servings' }, storage: [], categories: [],
  allocationConsent: false, excludedAllergens: [], radiusMiles: 10, maxTravelMinutes: 30, handlingMinutes: 10, vegetarianOnly: false, routeConsent: false };
export default function Recommendations() {
  const { api } = useAuth();
  const [params] = useSearchParams();
  const [preferences, setPreferences] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/matching/preferences', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setPreferences(data.preferences || initial);
    }).catch(error => { if (!controller.signal.aborted) setError(apiError(error)); });
    return () => controller.abort();
  }, [api]);
  async function load(event) {
    event.preventDefault(); setBusy(true); setError(''); setResult(null);
    try {
      await api.put('/matching/preferences', { ...preferences, origin: preferences.origin.map(Number),
        capacity: { ...preferences.capacity, amount: Number(preferences.capacity.amount) } });
      const { data } = await api.get('/matching', { params: { requestId: params.get('request') || undefined } });
      setResult(data);
    } catch (error) { setError(apiError(error)); }
    finally { setBusy(false); }
  }
  function change(key, value) { setPreferences(previous => ({ ...previous, [key]: value })); setResult(null); }
  return <Stack spacing={3}>
    <Typography component="h1" variant="h3">Food matched to your requirements</Typography>
    <Typography>Plan a car collection and return to your saved point. Estimates use the configured road provider. Check actual traffic and food conditions before travelling.</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {preferences && <Paper variant="outlined" sx={{ p: 3 }}><Stack component="form" aria-label="Collection requirements" onSubmit={load} spacing={2}>
      <Grid container spacing={2}>
        {['Longitude', 'Latitude'].map((label, index) => <Grid key={label} size={{ xs: 12, sm: 6 }}>
          <TextField label={label} type="number" fullWidth required value={preferences.origin[index]}
            slotProps={{ htmlInput: { min: index ? -90 : -180, max: index ? 90 : 180, step: 'any' } }}
            onChange={event => change('origin', preferences.origin.map((value, i) => i === index ? event.target.value : value))} />
        </Grid>)}
        {[['radiusMiles', 'Radius in miles'], ['maxTravelMinutes', 'Maximum outbound minutes'], ['handlingMinutes', 'Pickup handling minutes']].map(([key, label]) =>
          <Grid key={key} size={{ xs: 12, sm: 4 }}><TextField fullWidth label={label} type="number" required value={preferences[key]}
            slotProps={{ htmlInput: { min: 1, max: key === 'radiusMiles' ? 100 : key === 'handlingMinutes' ? 60 : 240 } }}
            onChange={event => change(key, Number(event.target.value))} /></Grid>)}
      </Grid>
      <TextField label="Receiving capacity" type="number" required value={preferences.capacity.amount}
        slotProps={{ htmlInput: { min: 0.1, max: 100000, step: 'any' } }}
        onChange={event => change('capacity', { ...preferences.capacity, amount: event.target.value })} />
      <Choices label="Capacity unit" options={rules.units} value={preferences.capacity.unit}
        onChange={event => change('capacity', { ...preferences.capacity, unit: event.target.value })} />
      {[
        ['storage', 'Supported storage', rules.storage], ['categories', 'Accepted categories', rules.categories],
        ['excludedAllergens', 'Exclude allergens', rules.allergens.filter(item => item !== 'none')]
      ].map(([key, label, options]) => <Choices key={key} label={label} options={options} value={preferences[key]}
        slotProps={{ select: { multiple: true } }} onChange={event => change(key, event.target.value)} />)}
      <FormControlLabel label="Allow donors to see my verified organization in allocation suggestions"
        control={<Checkbox checked={preferences.allocationConsent === true} onChange={event => change('allocationConsent', event.target.checked)} />} />
      <FormControlLabel label="Vegetarian food only" control={<Checkbox checked={preferences.vegetarianOnly} onChange={event => change('vegetarianOnly', event.target.checked)} />} />
      <FormControlLabel label="Allow the configured road provider to process my collection point and candidate pickup coordinates" control={
        <Checkbox checked={preferences.routeConsent} onChange={event => change('routeConsent', event.target.checked)} />} />
      <Button type="submit" variant="contained" disabled={busy || !preferences.routeConsent}>{busy ? 'Checking routes…' : 'Save and find matches'}</Button>
    </Stack></Paper>}
    {result && <>
      {result.unavailable && <Alert severity="info">Road routing is unavailable. Matches need verified travel estimates.</Alert>}
      {result.unavailableCandidates > 0 && <Alert severity="warning">Some routes could not be checked. Those listings are excluded.</Alert>}
      {result.truncated && <Alert severity="info">Results cover the next 20 listings by expiry. Narrow your requirements for a focused search.</Alert>}
      {result.recommendations.length === 0 && <Typography>No eligible matches were found.</Typography>}
      {result.recommendations.map(item => <Paper key={item._id} variant="outlined" sx={{ p: 3 }}>
        <Typography component="h2" variant="h5">{item.title}</Typography>
        <Typography>{item.match.score}/100 · {item.match.straightLineMiles} miles straight line · {Math.ceil(item.match.outboundSeconds / 60)} estimated road minutes outbound</Typography>
        <ul>{item.match.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        <Button component={Link} to={`/donations/${item._id}`}>Review food details</Button>
        <Button disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try { await api.post(`/matching/${item._id}/claim`, { requestId: params.get('request') || undefined }); setResult(null); }
          catch (error) { setError(apiError(error)); }
          finally { setBusy(false); }
        }}>Claim this match</Button>
      </Paper>)}
    </>}
  </Stack>;
}
