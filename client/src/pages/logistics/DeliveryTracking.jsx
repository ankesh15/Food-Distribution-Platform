import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import { apiError } from '../../context/AuthContext';
import useDeliveryRefresh from './useDeliveryRefresh';

const asLatLng = point => [point[1], point[0]];

function Viewport({ points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 14);
    else if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
  }, [map, points]);
  return null;
}

function addressText({ street, city, state, country, zipCode }) {
  return [street, city, state, zipCode, country].filter(Boolean).join(', ');
}

function directions(address) {
  const destination = address.coordinates ? asLatLng(address.coordinates).join(',') : addressText(address);
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination, dir_action: 'navigate' })}`;
}

function Map({ pickup, dropoff, fix, route }) {
  const pins = [
    ...(pickup.coordinates ? [{ point: asLatLng(pickup.coordinates), title: 'Pickup' }] : []),
    ...(dropoff.coordinates ? [{ point: asLatLng(dropoff.coordinates), title: 'Drop-off' }] : []),
    ...(fix ? [{ point: asLatLng(fix.coordinates), title: 'Volunteer device', color: '#1d4ed8' }] : [])
  ];
  const line = route?.coordinates.map(asLatLng) || [];
  const bounds = [...pins.map(pin => pin.point), ...line];
  if (!bounds.length) return null;
  return <MapContainer center={bounds[0]} zoom={13} scrollWheelZoom={false} style={{ height: 330, width: '100%', borderRadius: 10 }}>
    <Viewport points={bounds} />
    <TileLayer referrerPolicy="origin" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
    {line.length > 0 && <Polyline positions={line} pathOptions={{ color: '#047857' }} />}
    {pins.map(pin => <CircleMarker center={pin.point} key={pin.title} radius={8} pathOptions={{ color: pin.color || '#047857' }}>
      <Popup>{pin.title}</Popup>
    </CircleMarker>)}
  </MapContainer>;
}

const routeMessages = {
  'routing-not-configured': 'Road routing is unavailable on this deployment.',
  'missing-address-coordinates': 'Road routing needs a mapped pickup and drop-off.',
  'routing-mode-unavailable': 'The configured road router supports car and van assignments.',
  'road-route-unavailable': 'The road provider found no route between these stops.'
};

export default function DeliveryTracking({ api, delivery, volunteer }) {
  const id = delivery._id;
  const [tracking, setTracking] = useState(null);
  const [error, setError] = useState('');
  const [route, setRoute] = useState(null);
  const [routeMessage, setRouteMessage] = useState('');
  const [plan, setPlan] = useState(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [pendingConsent, setPendingConsent] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const { pickup, dropoff } = delivery;
  const watch = useRef(null);
  const viewRequest = useRef(null);
  const mounted = useRef(false);

  const refresh = useCallback(async () => {
    viewRequest.current?.abort();
    const controller = new AbortController();
    viewRequest.current = controller;
    try {
      const { data } = await api.get(`/deliveries/${id}/tracking`, { signal: controller.signal });
      if (!controller.signal.aborted) setTracking(data);
    } catch (error) { if (!controller.signal.aborted) setError(apiError(error)); }
  }, [api, id]);
  useDeliveryRefresh('delivery-tracking-changed', refresh, id, 20_000);

  const stop = useCallback(async (confirmOnServer = true) => {
    const current = watch.current;
    watch.current = null;
    if (current?.handle != null) navigator.geolocation?.clearWatch(current.handle);
    if (current) current.controller.abort();
    if (mounted.current) setSharing(false);
    if (!confirmOnServer) return;
    if (current && !current.id) return; // The pending start revokes its own consent once issued.
    try {
      await api.put(`/deliveries/${id}/tracking/consent`, { enabled: false, consentId: current?.id });
      if (mounted.current) refresh();
    } catch {
      if (mounted.current) { setError('The browser stopped sharing. Try stopping again to confirm removal of the last location from the server.'); }
    }
  }, [api, id, refresh]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    const timer = setInterval(() => setClock(Date.now()), 10_000);
    return () => {
      mounted.current = false;
      viewRequest.current?.abort();
      clearInterval(timer);
      if (watch.current) stop();
    };
  }, [refresh, stop]);

  useEffect(() => {
    if (watch.current?.id && (tracking?.available === false || tracking?.sharing === false)) stop(false);
  }, [tracking?.available, tracking?.sharing, stop]);

  async function start() {
    if (!navigator.geolocation) { setError('This browser does not support device location.'); return; }
    const owner = { handle: null, id: null, last: 0, controller: new AbortController() };
    watch.current = owner;
    setError(''); setPendingConsent(true);
    try {
      const { data } = await api.put(`/deliveries/${id}/tracking/consent`, { enabled: true });
      if (watch.current !== owner) {
        await api.put(`/deliveries/${id}/tracking/consent`, { enabled: false, consentId: data.consentId });
        return;
      }
      owner.id = data.consentId;
      owner.handle = navigator.geolocation.watchPosition(async position => {
        if (watch.current !== owner || Date.now() - owner.last < 8000) return;
        owner.last = Date.now();
        try {
          await api.put(`/deliveries/${id}/tracking`, {
            consentId: owner.id, coordinates: [position.coords.longitude, position.coords.latitude],
            accuracy: position.coords.accuracy, capturedAt: new Date(position.timestamp).toISOString()
          }, { signal: owner.controller.signal });
        } catch (error) {
          if (watch.current !== owner || error.response?.status === 429) return;
          setError(apiError(error));
          stop();
        }
      }, () => {
        if (watch.current !== owner) return;
        setError('Browser location is unavailable or permission was withdrawn.');
        stop();
      }, { enableHighAccuracy: false, maximumAge: 5000, timeout: 20_000 });
      setSharing(true);
      refresh();
    } catch (error) {
      if (watch.current === owner) { setError(apiError(error)); await stop(); }
    } finally { if (mounted.current) setPendingConsent(false); }
  }

  async function loadRoute() {
    setRouteBusy(true); setRouteMessage('');
    try {
      const { data } = await api.get(`/deliveries/${id}/route`);
      setRoute(data.route); setRouteMessage(data.reason ? routeMessages[data.reason] : '');
    } catch (error) { setRoute(null); setRouteMessage(apiError(error)); }
    finally { setRouteBusy(false); }
  }

  const fix = tracking?.location && clock - Date.parse(tracking.location.capturedAt) < 90_000 ? tracking.location : null;
  return <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">Pickup, drop-off and tracking</Typography>
      <Typography><strong>Pickup</strong> · {addressText(pickup)}{pickup.instructions && ` · ${pickup.instructions}`}</Typography>
      <Typography><strong>Drop-off</strong> · {addressText(dropoff)}{dropoff.instructions && ` · ${dropoff.instructions}`}</Typography>
      {error && <Alert severity="warning">{error}</Alert>}
      {volunteer && <>
        <Stack useFlexGap flexWrap="wrap" direction="row" gap={1}>
          <Button href={directions(pickup)} target="_blank" rel="noopener noreferrer">Pickup directions in Google Maps</Button>
          <Button href={directions(dropoff)} target="_blank" rel="noopener noreferrer">Drop-off directions in Google Maps</Button>
        </Stack>
        <Typography variant="body2">Share your device location with the donor and recipient during this task. You can stop sharing at any time.</Typography>
        <Stack useFlexGap flexWrap="wrap" direction="row" spacing={1}>
          <Button onClick={start} disabled={sharing || pendingConsent || tracking?.available === false}>Start location sharing</Button>
          <Button onClick={() => stop()} color="warning" disabled={!sharing && !pendingConsent && !tracking?.sharing}>Stop location sharing</Button>
        </Stack>
      </>}
      <Typography variant="body2" role="status">
        {fix ? `Live location · Updated ${new Date(fix.capturedAt).toLocaleTimeString()} · reported accuracy ${Math.round(fix.accuracy)} m` :
          tracking?.sharing ? 'Waiting for a recent device location.' : 'Live location is off.'}
      </Typography>
      <Button onClick={loadRoute} disabled={routeBusy || tracking?.available === false} sx={{ alignSelf: 'start' }}>Show road route</Button>
      {routeMessage && <Alert severity="info">{routeMessage}</Alert>}
      {route && <Typography variant="body2">Route distance · {(route.distanceMeters / 1000).toFixed(1)} km · estimated {Math.ceil(route.durationSeconds / 60)} minutes</Typography>}
      <Button onClick={async () => {
        try { setPlan((await api.get(`/deliveries/${id}/plan`)).data); }
        catch (error) { setRouteMessage(apiError(error)); }
      }} sx={{ alignSelf: 'start' }}>Check remaining stops</Button>
      {plan && <Alert severity={plan.feasible ? 'info' : 'warning'}>
        {plan.feasible ? `Estimated finish ${new Date(plan.estimatedCompletion).toLocaleString()}` : 'The remaining journey cannot be confirmed as feasible.'}
        {plan.stops?.map((stop, index) => <Typography key={stop.kind} variant="body2">{index + 1}. {stop.kind} · {new Date(stop.estimatedAt).toLocaleTimeString()}</Typography>)}
        {plan.assumption}
      </Alert>}
      <Map pickup={pickup} dropoff={dropoff} fix={fix} route={route} />
    </Stack>
  </Paper>;
}
