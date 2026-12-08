import rules from '../../../shared/food-safety.json';
import { allowsDonationAction } from '../donationActions';
import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  Typography,
  Grid,
  Card,
  CardContent,
  CardActions,
  Button,
  Box,
  Chip,
  TextField,
  InputAdornment,
  Stack,
  Alert,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Pagination,
  Skeleton,
} from '@mui/material';
import {
  Search as SearchIcon,
  Fastfood as FoodIcon,
  LocationOn as LocationIcon,
  Schedule as TimeIcon,
  Warning as UrgentIcon,
  ArrowForward as ArrowIcon,
} from '@mui/icons-material';
import { useSearchParams, useNavigate } from 'react-router-dom';
import StatusChip, { donationStatuses, statusLabel } from '../components/StatusChip';
import useLatestRequest from '../useLatestRequest';

const Donations = () => {
  const { getDonations, user, claimDonation } = useAuth();
  const [donations, setDonations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [urlParams, setUrlParams] = useSearchParams();
  const search = urlParams.get('search') || '';
  const [draftSearch, setDraftSearch] = useState(search);
  const [foodTypeFilter, setFoodTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('available');
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [claimingId, setClaimingId] = useState(null);
  const navigate = useNavigate();
  const { start, cancel } = useLatestRequest();

  const fetchDonations = useCallback(async () => {
    const signal = start();
    setLoading(true);
    setError(null);
    const filters = { page, limit: 9 };
    if (search.trim()) filters.search = search.trim();
    if (foodTypeFilter) filters.foodType = foodTypeFilter;
    if (statusFilter) filters.status = statusFilter;

    const data = await getDonations(filters, signal);
    if (signal.aborted) return;
    if (data.error) setError(data.error);
    if (!data.error && page > Math.max(data.totalPages || 1, 1)) {
      setPage(Math.max(data.totalPages || 1, 1));
      return;
    }
    setDonations(data.donations || []);
    setTotalPages(data.totalPages || 1);
    setTotal(data.total || 0);
    setLoading(false);
  }, [getDonations, page, search, foodTypeFilter, statusFilter, start]);

  useEffect(() => {
    const timer = setTimeout(fetchDonations, 250);
    return () => { clearTimeout(timer); cancel(); };
  }, [fetchDonations, cancel]);
  useEffect(() => { setDraftSearch(search); setPage(1); }, [search]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const term = draftSearch.trim();
    if (term === search && page === 1) return;
    if (term !== search) setUrlParams(term ? { search: term } : {});
    setPage(1);
  };

  const handleClaim = async (id) => {
    setError(null);
    setClaimingId(id);
    const result = await claimDonation(id);
    if (result.success) {
      fetchDonations();
    } else {
      setError(result.error);
    }
    setClaimingId(null);
  };

  const handlePageChange = (event, value) => {
    setPage(value);
  };

  const foodTypes = rules.categories;


  return (
    <Box sx={{ width: '100%' }}>
      {/* Title Header */}
      <Box sx={{ mb: 4 }}>
        <Typography component="h1" variant="h4" sx={{ fontWeight: 800, mb: 1, letterSpacing: '-0.5px' }}>
          Browse Live Food Feed
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.9rem' }}>
          {total} donation listing{total !== 1 ? 's' : ''} matching your filters
        </Typography>
      </Box>

      {/* Modern Filter Card */}
      <Card sx={{ mb: 4, p: 2.5, border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="center">
          <Box component="form" onSubmit={handleSearchSubmit} sx={{ flex: 1, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.5, width: '100%' }}>
            <TextField
              label="Search food or city"
              placeholder="Search food or city…"
              value={draftSearch}
              onChange={(e) => setDraftSearch(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon sx={{ color: '#94a3b8' }} />
                  </InputAdornment>
                ),
              }}
              size="small"
              fullWidth
            />
            <Button type="submit" variant="contained" size="medium" sx={{ px: 3 }}>
              Search
            </Button>
          </Box>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ width: { xs: '100%', md: 'auto' } }}>
            <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 150 }, flexGrow: 1 }}>
              <InputLabel id="label-category">Category</InputLabel>
              <Select labelId="label-category"
                value={foodTypeFilter}
                onChange={(e) => { setFoodTypeFilter(e.target.value); setPage(1); }}
                label="Category"
                sx={{ borderRadius: 2 }}
              >
                <MenuItem value="">All Categories</MenuItem>
                {foodTypes.map(type => (
                  <MenuItem key={type} value={type}>
                    {type.charAt(0).toUpperCase() + type.slice(1)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 130 }, flexGrow: 1 }}>
              <InputLabel id="label-status">Status</InputLabel>
              <Select labelId="label-status"
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                label="Status"
                sx={{ borderRadius: 2 }}
              >
                <MenuItem value="">All Listings</MenuItem>
                {donationStatuses.map(status => <MenuItem key={status} value={status} sx={{ textTransform: 'capitalize' }}>{statusLabel(status)}</MenuItem>)}
              </Select>
            </FormControl>
          </Stack>
        </Stack>
      </Card>

      {/* Error display */}
      {error && (
        <Alert severity="error" variant="outlined" sx={{ mb: 3, borderRadius: 2 }} action={<Button color="inherit" onClick={fetchDonations}>Retry</Button>}>
          {error}
        </Alert>
      )}

      {/* Content Feed */}
      {loading ? (
        <Grid container spacing={3}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Grid size={{ xs: 12, sm: 6, md: 4 }} key={i}>
              <Card sx={{ border: '1px solid #e2e8f0', p: 1 }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Skeleton variant="text" width="80%" height={28} sx={{ mb: 1.5 }} />
                  <Skeleton variant="text" width="100%" height={20} />
                  <Skeleton variant="text" width="60%" height={20} sx={{ mb: 3 }} />
                  <Stack direction="row" spacing={1} sx={{ mb: 3.5 }}>
                    <Skeleton variant="rectangular" width={60} height={20} sx={{ borderRadius: 1 }} />
                    <Skeleton variant="rectangular" width={80} height={20} sx={{ borderRadius: 1 }} />
                  </Stack>
                  <Skeleton variant="text" width="40%" height={16} />
                  <Skeleton variant="text" width="50%" height={16} />
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
      ) : donations.length === 0 && error ? null : donations.length === 0 ? (
        <Card sx={{ p: 6, textAlign: 'center', border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
          <FoodIcon sx={{ fontSize: 56, color: '#94a3b8', mb: 2 }} />
          <Typography variant="h6" sx={{ fontWeight: 800, mb: 1, letterSpacing: '-0.3px' }}>
            No Donations Found
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {search || foodTypeFilter || statusFilter
              ? 'Try widening your filters or resetting the keyword search query.'
              : 'New food listings will appear here.'}
          </Typography>
        </Card>
      ) : (
        <>
          <Grid container spacing={3}>
            {donations.map((donation) => (
              <Grid size={{ xs: 12, sm: 6, md: 4 }} key={donation._id}>
                <Card 
                  className="glass-card-hover"
                  sx={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    bgcolor: 'white',
                    borderRadius: 3,
                    border: donation.isUrgent ? '1.5px solid #ef4444' : '1px solid #e2e8f0',
                    position: 'relative'
                  }}
                >
                  <CardContent sx={{ p: 3 }}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1, mb: 2 }}>
                      <Typography variant="h6" sx={{ fontWeight: 800, fontSize: '1rem', letterSpacing: '-0.3px', flex: 1, lineHeight: 1.4 }}>
                        {donation.title}
                      </Typography>
                      {donation.isUrgent && (
                        <Chip
                          icon={<UrgentIcon sx={{ fontSize: '12px !important' }} />}
                          label="URGENT"
                          color="error"
                          size="small"
                          sx={{ fontWeight: 800, fontSize: '0.65rem', height: 20 }}
                        />
                      )}
                    </Box>

                    <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3, fontSize: '0.85rem', lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {donation.description}
                    </Typography>

                    <Stack direction="row" spacing={1} sx={{ mb: 3, flexWrap: 'wrap' }} useFlexGap>
                      <Chip label={donation.foodType.toUpperCase()} color="primary" size="small" variant="outlined" sx={{ fontWeight: 700, fontSize: '0.65rem', height: 22 }} />
                      <Chip
                        label={donation.quantity ? `${donation.quantity.amount} ${donation.quantity.unit}` : 'Quantity unavailable'}
                        color="secondary"
                        size="small"
                        variant="outlined"
                        sx={{ fontWeight: 700, fontSize: '0.65rem', height: 22 }}
                      />
                      <StatusChip status={donation.status} sx={{ fontSize: '0.65rem', height: 22 }} />
                    </Stack>

                    <Stack spacing={1} sx={{ borderTop: '1px solid #f1f5f9', pt: 2 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
                        <LocationIcon sx={{ fontSize: 15, color: '#64748b' }} />
                        <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.8rem', fontWeight: 500 }}>
                          {[donation.location?.address?.city, donation.location?.address?.state].filter(Boolean).join(', ') || 'Location unavailable'}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
                        <TimeIcon sx={{ fontSize: 15, color: '#64748b' }} />
                        <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.8rem', fontWeight: 500 }}>
                          Expires: {donation.expiryDate ? new Date(donation.expiryDate).toLocaleDateString() : 'Today'}
                        </Typography>
                      </Box>
                      {donation.donor && (
                        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>
                          By: {donation.donor.profile?.firstName} {donation.donor.profile?.lastName}
                          {donation.donor.profile?.organization && ` (${donation.donor.profile.organization})`}
                        </Typography>
                      )}
                    </Stack>
                  </CardContent>

                  <CardActions sx={{ px: 3, pb: 3, pt: 0, justifyContent: 'space-between', alignItems: 'center' }}>
                    <Button
                      variant="text"
                      size="small"
                      onClick={() => navigate(`/donations/${donation._id}`)}
                      endIcon={<ArrowIcon sx={{ fontSize: 14 }} />}
                      sx={{ fontWeight: 700 }}
                    >
                      View Details
                    </Button>
                    {user && ['recipient', 'admin'].includes(user.role) && user._id !== (donation.donor?._id || donation.donor) && allowsDonationAction('claim', donation.status) && (
                      <Button
                        size="small"
                        color="primary"
                        variant="contained"
                        onClick={() => handleClaim(donation._id)}
                        disabled={Boolean(claimingId)}
                        sx={{ py: 0.8, px: 2, fontSize: '0.8rem' }}
                      >
                        {claimingId === donation._id ? 'Claiming...' : 'Claim'}
                      </Button>
                    )}
                  </CardActions>
                </Card>
              </Grid>
            ))}
          </Grid>

          {/* Pagination control */}
          {totalPages > 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 5 }}>
              <Pagination
                count={totalPages}
                page={page}
                onChange={handlePageChange}
                color="primary"
                size="large"
                sx={{
                  '& .MuiPaginationItem-root': {
                    fontWeight: 700,
                  }
                }}
              />
            </Box>
          )}
        </>
      )}
    </Box>
  );
};

export default Donations;
