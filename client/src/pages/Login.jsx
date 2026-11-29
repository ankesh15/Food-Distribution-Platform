import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Link as MuiLink, TextField, Typography } from '@mui/material';
import { AuthForm, PasswordField } from '../components/AuthForm';
import { useAuth } from '../context/AuthContext';
import { returnDestination } from '../navigation';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, error, clearError } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [administrator, setAdministrator] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    clearError();
    try {
      const result = await login(identifier.trim(), password, administrator ? code : undefined);
      if (result.success) navigate(returnDestination(location.state?.from), { replace: true });
    } finally { setBusy(false); }
  }

  return <AuthForm title="Sign in to FoodShare" onSubmit={submit}>
    {error && <Alert severity="error">{error}</Alert>}
    <TextField name="identifier" label="Email or username" autoComplete="username" required
      value={identifier} onChange={event => setIdentifier(event.target.value)} slotProps={{ htmlInput: { maxLength: 254 } }} />
    <PasswordField name="password" autoComplete="current-password" value={password}
      onChange={event => setPassword(event.target.value)} visible={visible} onToggle={() => setVisible(!visible)} />
    <Button type="button" aria-expanded={administrator} onClick={() => setAdministrator(!administrator)} sx={{ alignSelf: 'start' }}>
      {administrator ? 'Hide administrator options' : 'Administrator sign-in'}
    </Button>
    {administrator && <TextField name="code" label="Authenticator code" autoComplete="one-time-code" required
      value={code} onChange={event => setCode(event.target.value)}
      slotProps={{ htmlInput: { inputMode: 'numeric', pattern: '[0-9]{6}', maxLength: 6 } }} />}
    <Button type="submit" variant="contained" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
    <MuiLink component={Link} to="/forgot-password">Forgot password?</MuiLink>
    <Typography>Don’t have an account? <MuiLink component={Link} to="/register" state={location.state}>Sign up</MuiLink></Typography>
  </AuthForm>;
}
