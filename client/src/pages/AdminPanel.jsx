import { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Typography, Stack, Button, Card, CardContent, Grid, Tabs, Tab, Table, TableContainer, TableHead, TableBody, TableRow, TableCell, TextField, MenuItem, Pagination } from '@mui/material';
import { useAuth, apiError } from '../context/AuthContext';
import PageFeedback from '../components/PageFeedback';
import OperationsHealth from '../components/OperationsHealth';
import StatusChip, { donationStatuses, statusLabel } from '../components/StatusChip';
import useLatestRequest from '../useLatestRequest';

export default function AdminPanel() {
  const { api } = useAuth();
  const [tab, setTab] = useState(0);
  const [page, setPage] = useState(1);
  const [memberSearch, setMemberSearch] = useState('');
  const [listingSearch, setListingSearch] = useState('');
  const [role, setRole] = useState('');
  const [account, setAccount] = useState('');
  const [donationStatus, setDonationStatus] = useState('');
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { start: startList, cancel: cancelList } = useLatestRequest();
  const { start: startStats, cancel: cancelStats } = useLatestRequest();
  const usersTab = tab === 0;
  const search = usersTab ? memberSearch : listingSearch;
  const activeRole = usersTab ? role : '';
  const activeAccount = usersTab ? account : '';
  const activeStatus = usersTab ? '' : donationStatus;

  const loadStats = useCallback(async () => {
    const signal = startStats();
    try {
      const { data } = await api.get('/admin/stats', { signal });
      if (!signal.aborted) { setStats(data.overview); setStatsError(''); }
    } catch (err) {
      if (!signal.aborted) { setStats(null); setStatsError(apiError(err)); }
    }
  }, [api, startStats]);

  const loadList = useCallback(async () => {
    const signal = startList();
    setLoading(true); setError('');
    const params = { page, limit: 20 };
    if (search.trim()) params.search = search.trim();
    if (activeRole) params.role = activeRole;
    if (activeAccount) params.isActive = activeAccount;
    if (activeStatus) params.status = activeStatus;
    try {
      const { data } = await api.get(usersTab ? '/admin/users' : '/admin/donations', { params, signal });
      if (signal.aborted) return;
      const lastPage = Math.max(data.totalPages, 1);
      if (page > lastPage) { setPage(lastPage); return; }
      setData(data);
    } catch (err) {
      if (!signal.aborted) { setData(null); setError(apiError(err)); }
    } finally { if (!signal.aborted) setLoading(false); }
  }, [activeAccount, activeRole, activeStatus, api, page, search, startList, usersTab]);

  const currentList = useRef(loadList);
  currentList.current = loadList;
  useEffect(() => { loadStats(); return cancelStats; }, [loadStats, cancelStats]);
  useEffect(() => {
    setLoading(true);
    const timer = setTimeout(loadList, 250);
    return () => { clearTimeout(timer); cancelList(); };
  }, [loadList, cancelList]);

  const changeFilter = setter => event => { setter(event.target.value); setPage(1); };
  const mutate = async (method, path, payload) => {
    if (busy) return;
    setBusy(true); setActionError('');
    try {
      await api[method](path, payload);
      await Promise.all([loadStats(), currentList.current()]);
    } catch (err) { setActionError(apiError(err)); }
    finally { setBusy(false); }
  };
  const labels = usersTab ? ['Member', 'Role', 'Account', 'Actions'] : ['Donation', 'Status', 'Donor', 'Actions'];
  const rows = usersTab ? data?.users : data?.donations;

  return <Box>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ mb: 3 }}>
      <Box><Typography component="h1" variant="h2">Platform administration</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>Manage accounts and listings.</Typography></Box>
      <Stack direction="row" useFlexGap flexWrap="wrap">
        <Button component={Link} to="/deliveries">Delivery operations</Button>
        <Button onClick={() => { loadStats(); loadList(); }}>Refresh</Button>
      </Stack>
    </Stack>
    {statsError && <Alert severity="error" sx={{ mb: 2 }}>Statistics could not load. {statsError}</Alert>}
    {stats && <Grid container spacing={2} sx={{ mb: 3 }}>
      {[
        ['Members', stats.totalUsers], ['Active accounts', stats.activeUsers], ['Donations', stats.totalDonations], ['Completed', stats.completedDonations]
      ].map(([label, value]) => <Grid key={label} size={{ xs: 6, md: 3 }}><Card><CardContent><Typography color="text.secondary">{label}</Typography><Typography variant="h2">{value}</Typography></CardContent></Card></Grid>)}
    </Grid>}
    <OperationsHealth />
    <Tabs
      value={tab}
      onChange={(event, value) => { setTab(value); setPage(1); setActionError(''); }}
      aria-label="Administration sections"
      sx={theme => ({
        mb: 2,
        [theme.breakpoints.down('sm')]: {
          '& .MuiTab-root': { flex: 1, minWidth: 0, px: 1 },
        },
      })}
    >
      <Tab label="User accounts" /><Tab label="Donation listings" />
    </Tabs>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
      <TextField fullWidth size="small" label={usersTab ? 'Search members' : 'Search donations'} value={search} onChange={changeFilter(usersTab ? setMemberSearch : setListingSearch)} inputProps={{ maxLength: 100 }} />
      {usersTab ? <>
        <TextField select size="small" label="Role" value={role} onChange={changeFilter(setRole)} sx={{ minWidth: 130 }}>
          <MenuItem value="">All roles</MenuItem>
          {['donor', 'recipient', 'volunteer', 'admin'].map(value => <MenuItem key={value} value={value} sx={{ textTransform: 'capitalize' }}>{value}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Account status" value={account} onChange={changeFilter(setAccount)} sx={{ minWidth: 160 }}>
          <MenuItem value="">All accounts</MenuItem><MenuItem value="true">Active</MenuItem><MenuItem value="false">Deactivated</MenuItem>
        </TextField>
      </> : <TextField select size="small" label="Listing status" value={donationStatus} onChange={changeFilter(setDonationStatus)} sx={{ minWidth: 150 }}>
        <MenuItem value="">All statuses</MenuItem>
        {donationStatuses.map(status => <MenuItem key={status} value={status} sx={{ textTransform: 'capitalize' }}>{statusLabel(status)}</MenuItem>)}
      </TextField>}
    </Stack>
    {actionError && <Alert severity="error" sx={{ mb: 2 }}>{actionError}</Alert>}
    <PageFeedback loading={loading} error={error} onRetry={loadList} />
    {!loading && !error && rows && <Card>
      <TableContainer><Table size="small"><TableHead><TableRow>{labels.map(label => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {usersTab ? rows.map(member => <TableRow key={member._id}>
            <TableCell><Typography fontWeight={700}>{member.profile.firstName} {member.profile.lastName}</Typography><Typography variant="caption">{member.email || member.username}</Typography></TableCell>
            <TableCell>{member.role}</TableCell><TableCell>{member.isActive ? 'Active' : 'Deactivated'}</TableCell>
            <TableCell><Button color={member.isActive ? 'error' : 'primary'} disabled={busy || member.role === 'admin'} onClick={() => {
              if (window.confirm(`${member.isActive ? 'Deactivate' : 'Activate'} this account? Its existing sessions will be revoked.`)) mutate('patch', `/admin/users/${member._id}/status`, { isActive: !member.isActive });
            }}>{member.isActive ? 'Deactivate' : 'Activate'}</Button></TableCell>
          </TableRow>) : rows.map(donation => <TableRow key={donation._id}>
            <TableCell>{donation.title}<Typography variant="caption" display="block">{donation.location?.address?.city}</Typography></TableCell>
            <TableCell><StatusChip status={donation.status} />
              {donation.safetyRestricted && <Typography color="warning.main" variant="caption" display="block">Safety hold</Typography>}
            </TableCell>
            <TableCell>{donation.donor?.profile?.organization || donation.donor?.profile?.firstName || 'Account unavailable'}</TableCell>
            <TableCell><Button component={Link} to={`/donations/${donation._id}`}>View</Button><Button color="error" disabled={busy || donation.safetyRestricted} onClick={() => {
              if (window.confirm('Remove this listing as an administrator?')) mutate('delete', `/admin/donations/${donation._id}`);
            }}>Remove</Button></TableCell>
          </TableRow>)}
        </TableBody>
      </Table></TableContainer>
      {!rows.length && <Box sx={{ p: 4, textAlign: 'center' }}>No matching records.</Box>}
    </Card>}
    {!loading && data?.totalPages > 1 && <Pagination sx={{ mt: 3 }} page={page} count={data.totalPages} siblingCount={0} onChange={(event, value) => setPage(value)} />}
  </Box>;
}
