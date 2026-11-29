import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { api, apiError } from '../context/AuthContext';

const titles = {
  'forgot-password': 'Recover your account',
  'resend-verification': 'Resend verification email',
  'verify-email': 'Verify your email',
  'reset-password': 'Reset your password'
};
export default function AccountSecurity({ action }) {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'));
  const [visible, setVisible] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const linkAction = action === 'verify-email' || action === 'reset-password';
  useEffect(() => {
    if (window.location.hash && linkAction) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, [linkAction]);
  async function submit(event) {
    event.preventDefault();
    setError(''); setResult('');
    if (linkAction && !token) { setError('This link is missing or invalid. Request a new one.'); return; }
    if (linkAction && (password !== confirmation || password.length < 8 || new TextEncoder().encode(password).length > 72)) {
      setError('Passwords must match and use at least 8 characters and at most 72 UTF-8 bytes.'); return;
    }
    setBusy(true);
    try {
      const { data } = await api.post(`/auth/${action}`, linkAction ? { token, password } : { email });
      setResult(data.message); setPassword(''); setConfirmation('');
    } catch (failure) { setError(apiError(failure)); }
    finally { setBusy(false); }
  }
  return <Box sx={{ maxWidth: 500, mx: 'auto', px: 2, py: 5 }}>
    <Card><CardContent component="form" onSubmit={submit}>
      <Stack spacing={2}>
        <Typography component="h1" variant="h4">{titles[action]}</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {result && <Alert severity="success">{result}</Alert>}
        {!linkAction && <TextField label="Email address" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />}
        {linkAction && !result && <>
          <TextField label="New password" type={visible ? "text" : "password"} autoComplete="new-password" required value={password} onChange={event => setPassword(event.target.value)} />
          <TextField label="Confirm new password" type={visible ? "text" : "password"} autoComplete="new-password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
        </>}
        {linkAction && !result && <><Typography variant="body2">Use 8 or more characters, up to 72 UTF-8 bytes.</Typography>
          <Button onClick={() => setVisible(value => !value)} aria-pressed={visible}>{visible ? 'Hide passwords' : 'Show passwords'}</Button></>}
        {!(linkAction && result) && <Button type="submit" variant="contained" disabled={busy}>{busy ? 'Working…' : linkAction ? titles[action] : 'Send email'}</Button>}
        <Button component={Link} to="/login">Back to sign in</Button>
      </Stack>
    </CardContent></Card>
  </Box>;
}
