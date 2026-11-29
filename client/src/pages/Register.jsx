import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Alert, Button, Link as MuiLink, MenuItem, TextField, Typography } from '@mui/material';
import { AuthForm, PasswordField } from '../components/AuthForm';
import { useAuth } from '../context/AuthContext';
import { returnDestination } from '../navigation';
import rules from '../../../shared/account-identifiers.json';

const usernamePattern = new RegExp(rules.usernamePattern);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const roles = { donor: 'Donor', recipient: 'Recipient', ngo: 'NGO or recipient organization', volunteer: 'Volunteer' };

function validIdentifier(value, email) {
  return email ? value.length <= rules.maxEmailLength && emailPattern.test(value)
    : usernamePattern.test(value.toLowerCase());
}

export default function Register() {
  const location = useLocation();
  const { user, register, error, clearError } = useAuth();
  const requested = new URLSearchParams(location.search).get('role');
  const [role, setRole] = useState(Object.hasOwn(roles, requested) ? requested : 'donor');
  const [identifier, setIdentifier] = useState('');
  const [secondary, setSecondary] = useState('');
  const [both, setBoth] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [destination, setDestination] = useState(null);
  const primaryEmail = identifier.includes('@');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    clearError();
    setFormError('');
    if (password !== confirmation) return setFormError('Passwords do not match');
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) {
      return setFormError('Use at least 8 characters and at most 72 UTF-8 bytes for your password.');
    }
    const primary = identifier.trim();
    const other = both ? secondary.trim() : '';
    if (!validIdentifier(primary, primaryEmail) || (other && !validIdentifier(other, !primaryEmail))) {
      return setFormError('Enter a valid email address or a username of 3 to 32 letters, numbers, periods, underscores or hyphens. Start usernames with a letter or number.');
    }
    const credentials = { [primaryEmail ? 'email' : 'username']: primary };
    if (other) credentials[primaryEmail ? 'username' : 'email'] = other;

    setDestination(role === 'volunteer' || role === 'ngo' ? '/verification' : returnDestination(location.state?.from));
    setBusy(true);
    try {
      const result = await register({ ...credentials, password, role: role === 'ngo' ? 'recipient' : role });
      if (result.success && !result.authenticated) setNotice(result.message);
    } finally { setBusy(false); }
  }

  if (user) return <Navigate to={destination || returnDestination(location.state?.from)} replace />;

  return <AuthForm title="Create your FoodShare account" onSubmit={submit}>
    {(formError || error) && <Alert severity="error">{formError || error}</Alert>}
    {notice ? <>
      <Alert severity="info">{notice}</Alert>
      <MuiLink component={Link} to="/resend-verification">Request a verification link</MuiLink>
    </> : <>
      <TextField name="identifier" label="Email or username" autoComplete="username" required
        value={identifier} onChange={event => setIdentifier(event.target.value)} slotProps={{ htmlInput: { maxLength: 254 } }} />
      <Button type="button" onClick={() => setBoth(!both)} aria-expanded={both} sx={{ alignSelf: 'start' }}>
        {both ? 'Use one sign-in option' : 'Add another sign-in option'}
      </Button>
      {both && <TextField label={primaryEmail ? 'Optional username' : 'Optional email address'} value={secondary}
        type={primaryEmail ? 'text' : 'email'} autoComplete={primaryEmail ? 'off' : 'email'}
        onChange={event => setSecondary(event.target.value)} />}
      <PasswordField autoComplete="new-password" value={password} visible={visible}
        onChange={event => setPassword(event.target.value)} onToggle={() => setVisible(!visible)}
        helperText="Use at least 8 characters." />
      <TextField label="Confirm password" autoComplete="new-password" required type={visible ? 'text' : 'password'}
        value={confirmation} onChange={event => setConfirmation(event.target.value)} />
      <TextField select label="Account role" value={role} onChange={event => setRole(event.target.value)}>
        {Object.entries(roles).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      <Button type="submit" variant="contained" disabled={busy}>{busy ? 'Creating account…' : 'Create Account'}</Button>
    </>}
    <Typography>Already have an account? <MuiLink component={Link} to="/login" state={location.state}>Sign in</MuiLink></Typography>
  </AuthForm>;
}
