import { useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { apiError, useAuth } from '../context/AuthContext';
export default function OperationsHealth() {
  const { api } = useAuth();
  const [health, setHealth] = useState(null);
  const [weights, setWeights] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Paper variant="outlined" sx={{ p: 2, my: 3 }}>
    <Stack spacing={1}>
      <Typography component="h2" variant="h5">Worker and matching configuration</Typography>
      <Button sx={{ alignSelf: 'start' }} disabled={busy} onClick={async () => {
        setError(''); setBusy(true);
        try {
          const [jobs, config] = await Promise.all([api.get('/admin/jobs/health'), api.get('/admin/matching-config')]);
          setHealth(jobs.data); setWeights(config.data.weights);
        } catch (error) { setError(apiError(error)); }
        finally { setBusy(false); }
      }}>Check operational health</Button>
      {error && <Alert severity="error">{error}</Alert>}
      {health && <><Typography variant="body2">Queue snapshot</Typography><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0 }}>{JSON.stringify(health, null, 2)}</pre></>}
      {weights && <Typography variant="body2">Matching weights · {Object.entries(weights).map(([key, value]) => `${key} ${value}`).join(' · ')}. Set policy weights through deployment configuration.</Typography>}
    </Stack>
  </Paper>;
}
