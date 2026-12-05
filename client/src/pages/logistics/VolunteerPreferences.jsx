import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Box, CircularProgress, Checkbox, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError } from '../../context/AuthContext';
import { Choices, readable } from '../verificationFields';
import logistics from '../../../../shared/logistics.json';
import safety from '../../../../shared/food-safety.json';

function localTime(value) {
  const date = new Date(value);
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const empty = {
  maxRouteMinutes: 120, routeConsent: false, transportation: '', capacity: { amount: '', unit: 'servings' },
  serviceCenter: ['', ''], serviceCity: '', radiusMiles: 10, storage: ['ambient'], availability: []
};

export default function VolunteerPreferences({ api, onSaved, onVerification }) {
  const [form, setForm] = useState(null);
  const [verification, setVerification] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/deliveries/volunteer/profile', { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const profile = data.profile;
      setVerification(data.verification);
      onVerification(data.verification);
      setForm(profile ? { ...profile, availability: profile.availability.filter(window => +new Date(window.end) > Date.now())
        .map(window => ({ start: localTime(window.start), end: localTime(window.end) })) } : empty);
    }).catch(error => { if (!controller.signal.aborted) setError(apiError(error)); });
    return () => controller.abort();
  }, [api, attempt, onVerification]);

  function edit(key, value) {
    setSaved(false);
    setForm(previous => ({ ...previous, [key]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true); setError(''); setSaved(false);
    try {
      const settings = { ...form, serviceCenter: form.serviceCenter.map(Number), radiusMiles: Number(form.radiusMiles),
        capacity: { ...form.capacity, amount: Number(form.capacity.amount) },
        availability: form.availability.map(window => ({ start: new Date(window.start).toISOString(), end: new Date(window.end).toISOString() })) };
      await api.put('/deliveries/volunteer/profile', settings);
      setSaved(true); onSaved(verification);
    } catch (error) { setError(apiError(error)); }
    finally { setBusy(false); }
  }

  if (!form) return error ? <Alert severity="error" action={<Button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry</Button>}>{error}</Alert> : <CircularProgress aria-label="Loading volunteer preferences" />;
  return <Paper sx={{ p: { xs: 2, sm: 3 } }} variant="outlined">
    <Stack spacing={2}>
      <Typography component="h2" variant="h5">Volunteer profile and availability</Typography>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
        <Typography>Verification · {readable(verification)}</Typography>
        <Button component={Link} to="/verification">{verification === 'verified' ? 'View verification' : 'Complete verification'}</Button>
      </Stack>
      {verification !== 'verified' && <Alert severity="info">An administrator must approve your identity evidence before you can accept deliveries.</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {saved && <Alert severity="success">Volunteer preferences saved.</Alert>}
      <Box component="form" onSubmit={save}>
        <Stack spacing={2}>
          <Choices label="Transportation" required options={logistics.transport} value={form.transportation} onChange={event => edit('transportation', event.target.value)} />
          <Stack spacing={2} direction={{ xs: 'column', sm: 'row' }}>
            <TextField fullWidth label="Carrying capacity" type="number" required value={form.capacity.amount}
              slotProps={{ htmlInput: { min: 0.1, max: 100000, step: 'any' } }}
              onChange={event => edit('capacity', { ...form.capacity, amount: event.target.value })} />
            <Choices label="Capacity unit" required options={safety.units} value={form.capacity.unit}
              onChange={event => edit('capacity', { ...form.capacity, unit: event.target.value })} />
          </Stack>
          <TextField select label="Storage you can maintain in transit" value={form.storage} required
            slotProps={{ select: { multiple: true, renderValue: values => values.map(readable).join(', ') } }}
            onChange={event => edit('storage', event.target.value)}>
            {safety.storage.map(value => <MenuItem key={value} value={value}>{readable(value)}</MenuItem>)}
          </TextField>
          <Stack spacing={2} direction={{ xs: 'column', sm: 'row' }}>
            <TextField fullWidth label="Service city" required value={form.serviceCity} onChange={event => edit('serviceCity', event.target.value)}
              slotProps={{ htmlInput: { maxLength: 80 } }} />
            <TextField fullWidth label="Service radius (miles)" type="number" required value={form.radiusMiles}
              slotProps={{ htmlInput: { min: 1, max: 100, step: 'any' } }} onChange={event => edit('radiusMiles', event.target.value)} />
          </Stack>
          <Typography variant="body2">Choose an approximate service center. Its coordinates stay private and are used to find pickup tasks.</Typography>
          <Stack spacing={2} direction={{ xs: 'column', sm: 'row' }}>
            {['Longitude', 'Latitude'].map((label, index) => <TextField key={label} label={`Service center ${label.toLowerCase()}`}
              fullWidth type="number" required value={form.serviceCenter[index]} slotProps={{ htmlInput: { min: index ? -90 : -180, max: index ? 90 : 180, step: 'any' } }}
              onChange={event => edit('serviceCenter', form.serviceCenter.map((value, i) => i === index ? event.target.value : value))} />)}
            {navigator.geolocation && <Button onClick={() => navigator.geolocation.getCurrentPosition(position => {
              edit('serviceCenter', [position.coords.longitude.toFixed(2), position.coords.latitude.toFixed(2)]);
            }, () => setError('Enter service center coordinates or grant browser location permission.'))}>Use my area</Button>}
          </Stack>
          <TextField label="Maximum journey minutes" type="number" required value={form.maxRouteMinutes ?? 120}
            slotProps={{ htmlInput: { min: 10, max: 480 } }} onChange={event => edit('maxRouteMinutes', Number(event.target.value))} />
          <FormControlLabel label="Allow the road provider to use my service center and task pickup and drop-off points for journey estimates"
            control={<Checkbox checked={form.routeConsent === true} onChange={event => edit('routeConsent', event.target.checked)} />} />
          <Typography variant="subtitle2">Availability in your local time zone</Typography>
          {form.availability.map((window, index) => <Stack spacing={2} direction={{ xs: 'column', sm: 'row' }} key={index}>
            {['start', 'end'].map(field => <TextField key={field} fullWidth required type="datetime-local"
              label={`Window ${index + 1} ${field}`} value={window[field]} slotProps={{ inputLabel: { shrink: true } }}
              onChange={event => edit('availability', form.availability.map((other, i) => index === i ? { ...other, [field]: event.target.value } : other))} />)}
            <Button onClick={() => edit('availability', form.availability.filter((_, i) => i !== index))}>Remove</Button>
          </Stack>)}
          {form.availability.length < 24 && <Button onClick={() => edit('availability', [...form.availability, { start: '', end: '' }])}
            sx={{ alignSelf: 'start' }}>Add availability window</Button>}
          <Button variant="contained" type="submit" disabled={busy} sx={{ alignSelf: 'start' }}>Save volunteer profile</Button>
        </Stack>
      </Box>
    </Stack>
  </Paper>;
}
