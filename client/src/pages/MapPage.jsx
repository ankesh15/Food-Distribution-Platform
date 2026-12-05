import { useState, useEffect, useCallback } from 'react';
import { MapContainer, TileLayer, Circle } from 'react-leaflet';
import { Box, Typography, Button, Stack, Alert, Switch, FormControlLabel, TextField, MenuItem } from '@mui/material';
import { Link } from 'react-router-dom';
import { useAuth, apiError } from '../context/AuthContext';
import { useTracking } from '../context/TrackingContext';
import DonationMapMarkers from '../components/DonationMapMarkers';
import PageFeedback from '../components/PageFeedback';
import useLatestRequest from '../useLatestRequest';

const point = (coordinates = [], allowOrigin = false) => {
  const [lng, lat] = coordinates;
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 &&
    Math.abs(lat) <= 90 && (allowOrigin || lng !== 0 || lat !== 0) ? [lat, lng] : null;
};

export default function MapPage() {
  const { api, user } = useAuth();
  const { activeDeliveries, error: pickupError, loading: pickupLoading, refresh: refreshPickups } = useTracking();
  const [donations, setDonations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState(true);
  const [bounds, setBounds] = useState(null);
  const [pendingBounds, setPendingBounds] = useState(null);
  const [nearby, setNearby] = useState(null);
  const [radius, setRadius] = useState(user?.preferences?.maxDistance || 50);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [tileError, setTileError] = useState(false);
  const savedPoint = point(user?.profile?.location?.coordinates || undefined);
  const { start, cancel } = useLatestRequest();

  const load = useCallback(async () => {
    if (!available) return;
    const signal = start();
    setLoading(true);
    const params = { status: 'available', limit: 100, ...(bounds || {}) };
    if (nearby) Object.assign(params, { latitude: nearby[0], longitude: nearby[1], maxDistance: radius, sortBy: 'distance', sortOrder: 'asc' });
    try {
      const { data } = bounds || nearby
        ? await api.post('/donations/search', params, { signal })
        : await api.get('/donations', { params, signal });
      if (!signal.aborted) { setDonations(data.donations); setError(''); }
    } catch (err) {
      if (!signal.aborted) { setDonations([]); setError(apiError(err)); }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [api, available, nearby, radius, start, bounds]);
  useEffect(() => { load(); return cancel; }, [load, cancel]);

  const locate = () => {
    if (!navigator.geolocation) { setLocationError('Location access is unavailable. You can browse the food feed instead.'); return; }
    setLocating(true); setLocationError('');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setNearby([coords.latitude, coords.longitude]); setTileError(false); setLocating(false);
    }, () => {
      setLocationError('Location could not be read. Check browser permissions or browse the food feed.');
      setLocating(false);
    }, { timeout: 10000, maximumAge: 60000 });
  };

  const records = [...new Map([...(available && !loading ? donations : []), ...activeDeliveries].map(d => [d._id, d])).values()];
  const mapped = records.map(d => ({ donation: d, position: point(d.location?.coordinates?.coordinates || undefined, d.status === 'available') })).filter(item => item.position);
  const mapCenter = (available && nearby) || mapped[0]?.position;

  return <Box>
    <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1} sx={{ mb: 3 }}>
      <Box><Typography component="h1" variant="h2">Food map</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>Available listings and your active pickup locations.</Typography></Box>
      <Button onClick={() => { load(); refreshPickups?.(); }}>Refresh</Button>
    </Stack>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
      {pendingBounds && <Button onClick={() => setBounds(pendingBounds)}>Search this map area</Button>}
      {bounds && <Button onClick={() => setBounds(null)}>Clear map area</Button>}
      <Button variant="outlined" onClick={locate} disabled={locating || !available}>{locating ? 'Finding location…' : 'Use my location'}</Button>
      {savedPoint && <Button disabled={!available} onClick={() => { setNearby(savedPoint); setLocationError(''); setTileError(false); }}>Use saved location</Button>}
      {nearby && <>
        <TextField size="small" select label="Distance" value={radius} onChange={event => setRadius(Number(event.target.value))} disabled={!available} sx={{ minWidth: 120 }}>
          {[...new Set([10, 25, 50, 100, radius])].sort((a, b) => a - b).map(miles => <MenuItem key={miles} value={miles}>{miles} miles</MenuItem>)}
        </TextField>
        <Button onClick={() => { setNearby(null); setLocationError(''); setTileError(false); }}>Clear nearby filter</Button>
      </>}
    </Stack>
    {locationError && <Alert severity="warning" sx={{ mb: 2 }}>{locationError}</Alert>}
    <FormControlLabel control={<Switch checked={available} onChange={event => setAvailable(event.target.checked)} />} label="Show available donations" />
    <Alert severity="info" sx={{ mb: 2 }}>
      {nearby && available ? `Available donations within ${radius} miles. ` : 'Up to 100 available donations from the food feed. '}
      {records.length - mapped.length} loaded listings have no mapped location. Available listings show approximate locations. <Link to="/donations">Browse locations in the food feed</Link>.
    </Alert>
    <PageFeedback loading={available && loading} error={available ? error : ''} onRetry={load} />
    <PageFeedback loading={pickupLoading} error={pickupError} onRetry={refreshPickups} />
    {tileError && <Alert severity="warning" sx={{ mb: 2 }}>Some map tiles could not load. <Link to="/donations">Browse the food feed</Link>.</Alert>}
    {mapped.length ? <Box sx={{ height: { xs: 430, md: 580 }, overflow: 'hidden', borderRadius: 3, border: '1px solid #cbd5e1' }}>
      <MapContainer key={mapCenter.join(',')} center={mapCenter} zoom={11} style={{ height: '100%', width: '100%' }}>
        <TileLayer referrerPolicy="origin" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" eventHandlers={{ tileerror: () => setTileError(true) }} />
        {nearby && <Circle center={nearby} radius={radius * 1609.344} pathOptions={{ color: '#047857', fillOpacity: 0.04 }} />}
        <DonationMapMarkers records={mapped} onViewport={setPendingBounds} />

      </MapContainer>
    </Box> : (!available || !loading) && !pickupLoading && !pickupError && (!available || !error) && <PageFeedback empty="No listings with stored coordinates match this view." />}
    <Stack component="ul" sx={{ mt: 2 }}>{mapped.map(({ donation }) => <li key={donation._id}><Link to={`/donations/${donation._id}`}>{donation.title}</Link> · {donation.location.address.city}</li>)}</Stack>
  </Box>;
}
