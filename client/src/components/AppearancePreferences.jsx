import { useEffect, useState } from 'react';
import { MenuItem, Stack, TextField, Typography } from '@mui/material';
export default function AppearancePreferences() {
  const [density, setDensity] = useState(() => {
    try { return localStorage.getItem('foodshare-density') === 'compact' ? 'compact' : 'comfortable'; }
    catch { return 'comfortable'; }
  });
  useEffect(() => {
    document.documentElement.dataset.density = density;
    try { localStorage.setItem('foodshare-density', density); } catch { /* Preference stays in memory. */ }
  }, [density]);
  return <Stack spacing={1} sx={{ my: 3 }}>
    <Typography component="h2" variant="h5">Display preferences</Typography>
    <TextField select label="Table density" value={density} onChange={event => setDensity(event.target.value)} sx={{ maxWidth: 320 }}>
      <MenuItem value="comfortable">Comfortable</MenuItem><MenuItem value="compact">Compact</MenuItem>
    </TextField>
  </Stack>;
}
