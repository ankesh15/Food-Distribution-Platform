import { useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Divider, MenuItem, Pagination, Paper, Stack, TextField, Typography } from '@mui/material';
import { apiError, useAuth } from '../context/AuthContext';
import rules from '../../../shared/food-safety.json';
import { Choices, readable } from './verificationFields';

const statuses = ['pending', 'under-review', 'verified', 'rejected'];
const nextStatuses = { pending: ['under-review'], 'under-review': ['verified', 'rejected'], verified: ['under-review'], rejected: ['under-review'] };
const newProfile = () => ({
  type: '', name: '', contact: { email: '', phone: '' }, registration: { number: '', authority: '' },
  serviceArea: '', representatives: [{ name: '', role: '' }],
  receiving: { storage: [], categories: [], excludedAllergens: [], vegetarianOnly: false, maxQuantity: '', unit: 'servings' }
});
function initialForm(record) {
  const defaults = newProfile();
  if (!record) return defaults;
  return {
    type: record.type, name: record.name, serviceArea: record.serviceArea || '',
    contact: { ...defaults.contact, ...record.contact }, registration: { ...defaults.registration, ...record.registration },
    representatives: record.representatives?.length ? record.representatives : defaults.representatives,
    receiving: { ...defaults.receiving, ...record.receiving, vegetarianOnly: record.receiving?.vegetarianOnly || false }
  };
}

function DocumentButtons({ record, download, disabled, disabledUpload, upload }) {
  const slots = ['individual-donor', 'individual-volunteer'].includes(record.type) ? ['identity'] : ['registration', 'authorization'];
  return <Stack spacing={1}>
    {slots.map(slot => {
      const document = record.documents.find(item => item.slot === slot);
      return <Stack key={slot} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Typography variant="body2" sx={{ flex: 1 }}>{readable(slot)} evidence {document && `· available until ${new Date(document.expiresAt).toLocaleDateString()}`}</Typography>
        {document && <Button onClick={() => download(record._id, document)} disabled={disabled}>Download {slot}</Button>}
        {upload && <Button component="label" disabled={disabled || disabledUpload} variant="outlined">
          {document ? 'Replace' : 'Upload'} {slot}
          <input type="file" aria-label={`Upload ${slot}`} hidden disabled={disabled || disabledUpload} accept="image/jpeg,image/png" onChange={event => {
            const file = event.target.files[0];
            event.target.value = '';
            if (file) upload(slot, file);
          }} />
        </Button>}
      </Stack>;
    })}
  </Stack>;
}

function ProfileEditor({ api, user, download }) {
  const [record, setRecord] = useState(null);
  const [form, setForm] = useState(newProfile);
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/organizations/me', { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setRecord(data.organization);
      setForm(initialForm(data.organization));
      setReady(true);
    }).catch(error => {
      if (!controller.signal.aborted) setError(apiError(error));
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [api, retry]);

  function edit(values) {
    setForm(current => ({ ...current, ...values }));
    setDirty(true);
  }

  const generalField = (label, field, max, required = true) => <TextField label={label} fullWidth required={required}
    value={form[field]} slotProps={{ htmlInput: { maxLength: max } }} onChange={event => edit({ [field]: event.target.value })} />;
  const nestedField = (label, group, field, max, required = true, type = 'text') => <TextField label={label} fullWidth
    required={required} type={type} value={form[group][field]} slotProps={{ htmlInput: { maxLength: max } }}
    onChange={event => edit({ [group]: { ...form[group], [field]: event.target.value } })} />;
  async function change(request, message) {
    setBusy(true); setError(''); setNotice('');
    try { const { data } = await request(); setRecord(data.organization); setNotice(message); }
    catch (error) { setError(apiError(error)); }
    finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    const receiving = { ...form.receiving };
    if (receiving.maxQuantity === '' || receiving.maxQuantity == null) {
      delete receiving.maxQuantity; delete receiving.unit;
    } else receiving.maxQuantity = Number(receiving.maxQuantity);
    await change(async () => {
      const result = await api.put('/organizations/me', { ...form, receiving });
      setDirty(false);
      return result;
    }, 'Profile saved.');
  }

  async function upload(slot, file) {
    const body = new FormData();
    body.append('document', file);
    await change(() => api.post(`/organizations/me/documents/${slot}`, body), 'Evidence uploaded.');
  }

  if (!ready) return busy ? <CircularProgress aria-label="Loading verification profile" /> :
    <Alert severity="error" action={<Button color="inherit" onClick={() => { setError(''); setBusy(true); setRetry(value => value + 1); }}>Retry</Button>}>{error}</Alert>;

  return <Stack spacing={2}>
    {record && <Stack direction="row" spacing={1} alignItems="center"><Typography>Verification status</Typography>
      <Chip label={readable(record.status)} color={record.status === 'verified' ? 'success' : 'default'} /></Stack>}
    {!record && user.role === 'recipient' && <Typography variant="body2">Individual recipients can keep claiming donations with their existing account. Enrolling an organization requires review before it can claim food.</Typography>}
    {record?.status === 'verified' && <Alert severity="info">Saving changes returns this profile to review and may pause current handovers until it is verified again.</Alert>}
    {record?.review?.reason && <Alert severity="info">{record.review.reason}</Alert>}
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    <Box component="form" onSubmit={save}>
      <Stack component="fieldset" spacing={2} disabled={busy || record?.status === 'under-review'} sx={{ p: 0, m: 0, border: 0, minWidth: 0 }}>
        <Choices label="Profile type" required options={rules.organizationTypes[user.role]} value={form.type} onChange={event => edit({ type: event.target.value })} />
        {generalField(['individual-donor', 'individual-volunteer'].includes(form.type) ? (form.type === 'individual-volunteer' ? 'Full name' : 'Donor name') : 'Organization name', 'name', 120)}
        {nestedField('Contact email', 'contact', 'email', 254, true, 'email')}
        {nestedField('Contact phone', 'contact', 'phone', 24, false, 'tel')}
        {form.type && !['individual-donor', 'individual-volunteer'].includes(form.type) && <>
          {nestedField('Registration reference', 'registration', 'number', 100)}
          {nestedField('Registering authority', 'registration', 'authority', 120)}
          {generalField('Service area', 'serviceArea', 180)}
          <Typography variant="subtitle2">Authorized representatives</Typography>
          {form.representatives.map((representative, index) => <Stack key={index} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {['name', 'role'].map(field => <TextField key={field} label={`Representative ${index + 1} ${field}`} fullWidth required
              value={representative[field]} slotProps={{ htmlInput: { maxLength: 100 } }} onChange={event => edit({
                representatives: form.representatives.map((entry, i) => i === index ? { ...entry, [field]: event.target.value } : entry)
              })} />)}
            {form.representatives.length > 1 && <Button onClick={() => edit({ representatives: form.representatives.filter((_, i) => i !== index) })}>Remove</Button>}
          </Stack>)}
          {form.representatives.length < 5 && <Button onClick={() => edit({ representatives: [...form.representatives, { name: '', role: '' }] })}>Add representative</Button>}
        </>}
        {user.role === 'recipient' && <>
          <Typography variant="subtitle2">Receiving requirements</Typography>
          {[
            ['storage', 'Supported storage', rules.storage],
            ['categories', 'Accepted food categories', rules.categories],
            ['excludedAllergens', 'Allergens to exclude', rules.allergens.filter(item => item !== 'none')]
          ].map(([field, title, choices]) => <Choices key={field} label={title} options={choices}
            required={field === 'storage'} value={form.receiving[field]} slotProps={{ select: { multiple: true, renderValue: options => options.map(readable).join(', ') } }}
            onChange={event => edit({ receiving: { ...form.receiving, [field]: event.target.value } })} />)}
          <TextField select label="Dietary requirement" value={form.receiving.vegetarianOnly ? 'vegetarian' : 'any'}
            onChange={event => edit({ receiving: { ...form.receiving, vegetarianOnly: event.target.value === 'vegetarian' } })}>
            <MenuItem value="any">Any classification</MenuItem><MenuItem value="vegetarian">Vegetarian only</MenuItem>
          </TextField>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            <TextField fullWidth type="number" label="Maximum quantity per donation (optional)" value={form.receiving.maxQuantity}
              slotProps={{ htmlInput: { min: 0.1, max: 100000, step: 'any' } }}
              onChange={event => edit({ receiving: { ...form.receiving, maxQuantity: event.target.value } })} />
            <Choices label="Capacity unit" options={rules.units} value={form.receiving.unit}
              onChange={event => edit({ receiving: { ...form.receiving, unit: event.target.value } })} />
          </Stack>
        </>}
        <Button type="submit" variant="contained" disabled={busy || !dirty || record?.status === 'under-review'} sx={{ alignSelf: 'start' }}>Save profile</Button>
      </Stack>
    </Box>
    {record && <>
      <Divider />
      <Typography variant="h6">Verification evidence</Typography>
      <Typography variant="body2">Upload one JPEG or PNG per slot, up to 2 MB. Reviewers can access these files until the displayed date. Use only the evidence requested for review.</Typography>
      <DocumentButtons record={record} download={download} disabled={busy} disabledUpload={dirty || record.status !== 'pending'} upload={upload} />
    </>}
  </Stack>;
}

function ReviewCard({ record, download, review }) {
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return <Paper variant="outlined" sx={{ p: 2 }}>
    <Stack spacing={1.5} component="form" onSubmit={async event => {
      event.preventDefault(); setBusy(true);
      if (await review(record._id, { status, reason })) { setStatus(''); setReason(''); }
      setBusy(false);
    }}>
      <Stack direction="row" spacing={2} alignItems="center"><Typography variant="h6">{record.name}</Typography><Chip label={readable(record.status)} /></Stack>
      <Typography>{readable(record.type)}{record.serviceArea ? ` · ${record.serviceArea}` : ''}</Typography>
      {record.registration?.number && <Typography variant="body2">Registration {record.registration.number} · {record.registration.authority}</Typography>}
      {record.representatives?.length > 0 && <Typography variant="body2">{record.representatives.map(person => `${person.name} (${person.role})`).join(', ')}</Typography>}
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{record.contact.email} {record.contact.phone}</Typography>
      {record.review?.reason && <Typography variant="body2">{record.review.reason}</Typography>}
      <DocumentButtons record={record} download={download} disabled={busy} />
      <Choices label="Next review status" required value={status} options={nextStatuses[record.status]} onChange={event => setStatus(event.target.value)} />
      <TextField label="Review note (visible to applicant)" value={reason} required={status === 'rejected' || record.status === 'verified'}
        slotProps={{ htmlInput: { maxLength: 500 } }} onChange={event => setReason(event.target.value)} />
      <Button variant="contained" type="submit" disabled={busy || !status} sx={{ alignSelf: 'start' }}>Save decision</Button>
    </Stack>
  </Paper>;
}

function VerificationQueue({ api, download }) {
  const [filter, setFilter] = useState('pending');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    api.get('/admin/organizations', { params: { status: filter, page, limit: 10 }, signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      if (page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));
      else setResult(data);
    }).catch(error => { if (!controller.signal.aborted) setError(apiError(error)); });
    return () => controller.abort();
  }, [api, filter, page, reload]);

  async function review(id, action) {
    setError('');
    try { await api.patch(`/admin/organizations/${id}`, action); setReload(value => value + 1); return true; }
    catch (error) { setError(apiError(error)); return false; }
  }

  return <Stack spacing={2}>
    <Typography>Review identity and registration evidence before recording a decision.</Typography>
    <Choices label="Filter verification status" value={filter} options={statuses} onChange={event => { setError(''); setFilter(event.target.value); setPage(1); }} />
    {error && <Alert severity="error" action={<Button color="inherit" onClick={() => { setError(''); setReload(value => value + 1); }}>Retry</Button>}>{error}</Alert>}
    {!result && !error && <CircularProgress aria-label="Loading verification queue" />}
    {result?.organizations.length === 0 && <Typography>No profiles in this status.</Typography>}
    {result?.organizations.map(record => <ReviewCard key={record._id} record={record} download={download} review={review} />)}
    {result?.totalPages > 1 && <Pagination count={result.totalPages} page={page} onChange={(_, value) => setPage(value)} />}
  </Stack>;
}

export default function Verification() {
  const { api, user } = useAuth();
  const [error, setError] = useState('');
  async function download(id, evidence) {
    setError('');
    try {
      const { data } = await api.get(`/organizations/${id}/documents/${evidence.documentId}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `verification-${evidence.slot}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setError(apiError(error)); }
  }

  return <Stack spacing={2.5} sx={{ maxWidth: 820, mx: 'auto' }}>
    <Typography variant="h4" component="h1">{user.role === 'admin' ? 'Verification queue' : 'Donor and organization verification'}</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {user.role === 'admin' ? <VerificationQueue api={api} download={download} /> :
      <ProfileEditor key={user._id} api={api} user={user} download={download} />}
  </Stack>;
}
