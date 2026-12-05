import { useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { useAuth, apiError } from '../context/AuthContext';

export default function AllocationSuggestions({ donation }) {
  const { api } = useAuth();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Paper variant="outlined" sx={{ p: 2, my: 2 }}>
    <Stack spacing={1}>
      <Typography variant="h6" component="h2">Organizations suited to this food</Typography>
      <Typography variant="body2">Consenting verified organizations are ranked by collection fit and recent allocations. The recipient confirms their own claim.</Typography>
      <Button disabled={busy} onClick={async () => {
        setError(''); setBusy(true);
        try { setResult((await api.get(`/matching/allocations/${donation}`)).data); }
        catch (error) { setError(apiError(error)); }
        finally { setBusy(false); }
      }}>Find organization matches</Button>
      {error && <Alert severity="error">{error}</Alert>}
      {result?.suggestions.length === 0 && <Typography>No consenting organization could be matched with verified travel estimates.</Typography>}
      {result?.suggestions.map(item => <Typography key={item.recipient}>{item.organization.name} · {item.score}/100</Typography>)}
      {result?.truncated && <Typography variant="caption">This is a bounded shortlist. Additional organizations may be eligible.</Typography>}
    </Stack>
  </Paper>;
}
