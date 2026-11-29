import { useState } from 'react';
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../context/AuthContext';

export default function RecoveryEmail({ user }) {
  const { requestRecoveryEmail } = useAuth();
  const [email, setEmail] = useState(user.email || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setFeedback(null);
    setBusy(true);
    try {
      const result = await requestRecoveryEmail(email.trim(), password);
      setEmail(result.email);
      setFeedback({ severity: 'info', message: result.verificationRequested
        ? 'Verification requested. Check your email for the link.'
        : 'Email saved. Verification mail is currently unavailable. Try again later.' });
    } catch (error) {
      setFeedback({ severity: 'error', message: apiError(error) });
    } finally { setPassword(''); setBusy(false); }
  }

  return <Paper variant="outlined" sx={{ p: 2, my: 3 }}>
    <Stack spacing={2}>
      <Typography component="h2" variant="h5">Recovery email</Typography>
      {user.username && <Typography>Username: {user.username}</Typography>}
      {user.role === 'admin' ? <Typography>{user.email} · Managed by your operator</Typography>
        : user.isVerified ? <Typography>{user.email} · Verified</Typography>
        : <>
          <Typography variant="body2">Verify an email address to enable password recovery when mail is available.</Typography>
          <Stack component="form" spacing={2} onSubmit={submit} sx={{ maxWidth: 440 }}>
            {feedback && <Alert severity={feedback.severity}>{feedback.message}</Alert>}
            <TextField label="Recovery email address" autoComplete="email" type="email" required
              value={email} onChange={event => setEmail(event.target.value)} disabled={Boolean(user.email)} />
            <TextField label="Current password for email verification" autoComplete="current-password" type="password"
              value={password} onChange={event => setPassword(event.target.value)} required />
            <Button type="submit" variant="outlined" disabled={busy} sx={{ alignSelf: 'start' }}>
              {busy ? 'Working…' : user.email ? 'Request verification link' : 'Add recovery email'}
            </Button>
          </Stack>
        </>}
    </Stack>
  </Paper>;
}
