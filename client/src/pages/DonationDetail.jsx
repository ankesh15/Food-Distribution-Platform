import { allowsDonationAction } from '../donationActions';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { assetUrl } from '../config';
import { useAuth } from '../context/AuthContext';
import AllocationSuggestions from '../components/AllocationSuggestions';
import StatusChip from '../components/StatusChip';
import useLatestRequest from '../useLatestRequest';
import {
  Typography,
  Box,
  Card,
  CardContent,
  Grid,
  Chip,
  Button,
  Stack,
  Alert,
  Skeleton,
  Divider,
  Paper,
} from '@mui/material';
import {
  ArrowBack as BackIcon,
  LocationOn as LocationIcon,
  Schedule as TimeIcon,
  Person as PersonIcon,
  Warning as UrgentIcon,
  CheckCircle as CompletedIcon,
  LocalShipping as PickupIcon,
  Assignment as ClaimIcon,
} from '@mui/icons-material';

const DonationDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { getDonationById, claimDonation, pickupDonation, completeDonation, cancelDonation, deleteDonation, user } = useAuth();
  const [donation, setDonation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const { start, cancel } = useLatestRequest();
  const scope = useRef();
  scope.current = `${id}/${user?._id || ''}`;

  const fetchDonation = useCallback(async () => {
    const signal = start();
    setLoading(true);
    const data = await getDonationById(id, signal);
    if (signal.aborted) return;
    if (data && data.donation) {
      setDonation(data.donation);
    } else {
      setDonation(null);
      setError(data?.error || 'Donation not found');
    }
    setLoading(false);
  }, [getDonationById, id, start]);

  useEffect(() => {
    setError(''); setSuccess(''); setActionLoading(false);
    fetchDonation();
    return cancel;
  }, [fetchDonation, cancel, user?._id]);

  const handleAction = async (action, actionFn) => {
    setActionLoading(true);
    setError('');
    setSuccess('');
    const current = scope.current;
    const result = await actionFn(id);
    if (scope.current !== current) return;
    if (result.success) {
      setSuccess(`Donation ${action} successfully!`);
      fetchDonation();
    } else { setError(result.error); fetchDonation(); }
    setActionLoading(false);
  };

  if (loading || (donation && donation._id !== id)) {
    return (
      <Box sx={{ width: '100%' }}>
        <Skeleton variant="text" width="20%" height={32} sx={{ mb: 3 }} />
        <Grid container spacing={4}>
          <Grid size={{ xs: 12, md: 8 }} >
            <Skeleton variant="rectangular" width="100%" height={350} sx={{ borderRadius: 3 }} />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }} >
            <Skeleton variant="rectangular" width="100%" height={200} sx={{ borderRadius: 3, mb: 3 }} />
            <Skeleton variant="rectangular" width="100%" height={200} sx={{ borderRadius: 3 }} />
          </Grid>
        </Grid>
      </Box>
    );
  }

  if (!donation) {
    return (
      <Box sx={{ width: '100%' }}>
        <Alert severity="error" variant="outlined" sx={{ mb: 3, borderRadius: 2.5 }}>
          {error || 'Donation not found.'}
        </Alert>
        <Button onClick={() => { setError(''); fetchDonation(); }}>Retry</Button>
        <Button startIcon={<BackIcon />} onClick={() => navigate('/donations')}>
          Back to Live Feed
        </Button>
      </Box>
    );
  }

  const isRecipient = user && ['recipient', 'admin'].includes(user.role);
  const isClaimedByMe = Boolean(user && (donation.claimedBy?.recipient?._id || donation.claimedBy?.recipient) === user._id);
  const isOwner = Boolean(user && (donation.donor?._id || donation.donor) === user._id);
  const hasClaim = Boolean(donation.claimedBy?.recipient);
  const allows = action => !donation.safetyRestricted && !donation.deliveryId && allowsDonationAction(action, donation.status, hasClaim);
  const ownerActions = isOwner && ['edit', 'cancel', 'delete'].some(allows);
  const canClaim = allows('claim') && (!user || (isRecipient && !isOwner));
  const claimantActions = isRecipient && isClaimedByMe && ['pickup', 'complete'].some(allows);
  const now = Date.now();
  const closed = new Date(donation.expiryDate).getTime() <= now || new Date(donation.pickupWindow?.endTime).getTime() <= now;
  const allergens = donation.allergens || [];
  const namedAllergens = [...new Set(allergens.filter(allergen => allergen !== 'none'))];

  return (
    <Box sx={{ width: '100%' }}>
      {/* Back to feed navigation */}
      <Box sx={{ mb: 4 }}>
        <Button
          startIcon={<BackIcon />}
          onClick={() => navigate('/donations')}
          sx={{ 
            fontWeight: 700, 
            color: 'text.secondary',
            '&:hover': { color: 'primary.main', bgcolor: 'rgba(16,185,129,0.05)' } 
          }}
        >
          Back to Live Feed
        </Button>
      </Box>

      {error && <Alert severity="error" variant="outlined" sx={{ mb: 3, borderRadius: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" variant="outlined" sx={{ mb: 3, borderRadius: 2 }}>{success}</Alert>}

      <Grid container spacing={4}>
        {/* Main Details Panel */}
        <Grid size={{ xs: 12, md: 8 }} >
          <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
            <CardContent sx={{ p: { xs: 3, md: 5 } }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 3.5, flexWrap: 'wrap', gap: 2 }}>
                <Box>
                  <Typography component="h1" variant="h4" sx={{ fontWeight: 800, mb: 1.5, letterSpacing: '-0.5px', lineHeight: 1.3 }}>
                    {donation.title}
                  </Typography>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <StatusChip status={donation.status} sx={{ fontSize: '0.65rem', height: 22 }} />
                    <Chip label={donation.foodType.toUpperCase()} variant="outlined" size="small" sx={{ fontWeight: 700, fontSize: '0.65rem', height: 22 }} />
                    {donation.isUrgent && (
                      <Chip icon={<UrgentIcon sx={{ fontSize: '12px !important' }} />} label="URGENT" color="error" size="small" sx={{ fontWeight: 800, fontSize: '0.65rem', height: 22 }} />
                    )}
                  </Stack>
                </Box>
              </Box>

              {donation.images?.map((image, index) => <Box key={image.url} component="img" loading="lazy" src={assetUrl(image.url)} alt={image.caption || `Food donation ${index + 1}`} sx={{ width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 2, mb: 2 }} />)}
              <Typography variant="body1" sx={{ mb: 4, lineHeight: 1.8, fontSize: '0.95rem', color: 'text.primary' }}>
                {donation.description}
              </Typography>

              <Divider sx={{ my: 4 }} />

              {/* Specific Food details */}
              <Grid container spacing={3.5}>
                <Grid size={{ xs: 6, sm: 6 }} >
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Available Quantity
                  </Typography>
                  <Typography variant="body1" sx={{ fontWeight: 800, mt: 0.5, color: 'text.primary' }}>
                    {donation.quantity?.amount} {donation.quantity?.unit}
                  </Typography>
                </Grid>

                <Grid size={{ xs: 6, sm: 6 }} >
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Preparation Time
                  </Typography>
                  <Typography variant="body1" sx={{ fontWeight: 700, mt: 0.5, color: 'text.primary' }}>
                    {new Date(donation.preparationDate).toLocaleString()}
                  </Typography>
                </Grid>

                <Grid size={{ xs: 6, sm: 6 }} >
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Safe consumption deadline
                  </Typography>
                  <Typography 
                    variant="body1" 
                    sx={{ 
                      fontWeight: 700, 
                      mt: 0.5, 
                      color: new Date(donation.expiryDate) < new Date() ? '#ef4444' : 'text.primary' 
                    }}
                  >
                    {new Date(donation.expiryDate).toLocaleString()}
                  </Typography>
                </Grid>

                <Grid size={{ xs: 6, sm: 6 }} >
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    Food Class
                  </Typography>
                  <Typography variant="body1" sx={{ fontWeight: 700, mt: 0.5, color: 'text.primary' }}>
                    {donation.foodType?.charAt(0).toUpperCase() + donation.foodType?.slice(1)}
                  </Typography>
                </Grid>

                  <Grid size={{ xs: 12 }} >
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', mb: 1 }}>
                      Allergen declaration
                    </Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      {namedAllergens.map(allergen => (
                        <Chip key={allergen} label={allergen.toUpperCase()} size="small" color="warning" variant="outlined" sx={{ fontWeight: 700, fontSize: '0.65rem' }} />
                      ))}
                      {!namedAllergens.length && <Typography variant="body2">{allergens.includes('none') ? 'No allergens declared by the donor' : 'Not specified by the donor'}</Typography>}
                    </Stack>
                    {namedAllergens.length > 0 && allergens.includes('none') && <Alert severity="warning" sx={{ mt: 1 }}>This listing has conflicting allergen information. Verify it with the donor.</Alert>}
                  </Grid>

                <Box sx={{ mt: 2 }}>
                  <Typography variant="subtitle2">Donor handling declaration</Typography>
                  {donation.safety ? <>
                    <Typography variant="body2">Dietary classification: {donation.safety.dietary}. Required storage: {donation.safety.storage}. Packaging: {donation.safety.packaging}.</Typography>
                    <Typography variant="body2" color="text.secondary">The donor supplied this information. Check the food, packaging and storage conditions before accepting it.</Typography>
                  </> : <Typography variant="body2" color="text.secondary">No handling declaration was provided for this listing.</Typography>}
                </Box>
                {donation.specialInstructions && (
                  <Grid size={{ xs: 12 }} >
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', mb: 0.5 }}>
                      Handling Instructions
                    </Typography>
                    <Typography variant="body2" sx={{ lineHeight: 1.6, color: 'text.secondary' }}>
                      {donation.specialInstructions}
                    </Typography>
                  </Grid>
                )}

                {donation.tags && donation.tags.length > 0 && (
                  <Grid size={{ xs: 12 }} >
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', mb: 1 }}>
                      Keywords
                    </Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      {donation.tags.map(tag => (
                        <Chip key={tag} label={tag} size="small" variant="outlined" sx={{ fontWeight: 600 }} />
                      ))}
                    </Stack>
                  </Grid>
                )}
              </Grid>
            </CardContent>
          </Card>
        </Grid>

        {/* Sidebar Logistics */}
        <Grid size={{ xs: 12, md: 4 }} >
          <Stack spacing={3}>
            
            {/* 1. Pickup Window */}
            <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
              <CardContent sx={{ p: 3 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <TimeIcon sx={{ color: '#f59e0b', fontSize: 20 }} />
                  <Typography variant="subtitle1" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                    Pickup Schedule
                  </Typography>
                </Box>
                <Box sx={{ mb: 1.5 }}>
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>Start</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700, mt: 0.2 }}>
                    {new Date(donation.pickupWindow?.startTime).toLocaleString()}
                  </Typography>
                </Box>
                <Box sx={{ mb: 1 }}>
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>End</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700, mt: 0.2 }}>
                    {new Date(donation.pickupWindow?.endTime).toLocaleString()}
                  </Typography>
                </Box>
              </CardContent>
            </Card>

            {/* 2. Coordinates Location */}
            <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
              <CardContent sx={{ p: 3 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                  <LocationIcon sx={{ color: '#10b981', fontSize: 20 }} />
                  <Typography variant="subtitle1" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                    Pickup location
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary' }}>
                  {donation.location?.address?.street || 'Exact pickup details are shared with the donor and claimant.'}
                </Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.2 }}>
                  {donation.location?.address?.city}, {donation.location?.address?.state} {donation.location?.address?.zipCode}
                </Typography>
                {donation.location?.instructions && (
                  <Paper variant="outlined" sx={{ mt: 2, p: 2, bgcolor: '#f8fafc', borderColor: '#f1f5f9' }}>
                    <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700, display: 'block', mb: 0.5, textTransform: 'uppercase' }}>
                      Instructions
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.8rem', lineHeight: 1.5 }}>
                      {donation.location.instructions}
                    </Typography>
                  </Paper>
                )}
              </CardContent>
            </Card>

            {/* 3. Donor details */}
            {donation.donor && (
              <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
                <CardContent sx={{ p: 3 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                    <PersonIcon sx={{ color: '#64748b', fontSize: 20 }} />
                    <Typography variant="subtitle1" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                      Donor
                    </Typography>
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary' }}>
                    {donation.donor.profile?.firstName} {donation.donor.profile?.lastName}
                  </Typography>
                  {donation.verifiedDonor && <Chip sx={{ mt: 1 }} color="success" variant="outlined" label={donation.verifiedDonor.name ? `Verified profile · ${donation.verifiedDonor.name}` : 'Verified donor'} />}
                  {donation.donor.profile?.phone && <Typography sx={{ mt: 1 }}><a href={`tel:${donation.donor.profile.phone}`}>{donation.donor.profile.phone}</a></Typography>}
                  {donation.donor.profile?.organization && (
                    <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.2 }}>
                      {donation.donor.profile.organization}
                    </Typography>
                  )}
                </CardContent>
              </Card>
            )}

            {/* 4. Claim logs details */}
            {donation.claimedBy?.recipient && (
              <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
                <CardContent sx={{ p: 3 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                    <ClaimIcon sx={{ color: '#f59e0b', fontSize: 20 }} />
                    <Typography variant="subtitle1" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                      Claim Logistics
                    </Typography>
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary' }}>
                    {donation.claimedBy.recipient.profile?.firstName} {donation.claimedBy.recipient.profile?.lastName}
                  </Typography>
                  {donation.claimedBy.recipient.profile?.phone && <Typography sx={{ mt: 1 }}><a href={`tel:${donation.claimedBy.recipient.profile.phone}`}>{donation.claimedBy.recipient.profile.phone}</a></Typography>}
                  {donation.claimedBy.recipient.profile?.organization && (
                    <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.2 }}>
                      {donation.claimedBy.recipient.profile.organization}
                    </Typography>
                  )}
                  <Typography variant="caption" sx={{ color: '#94a3b8', display: 'block', mt: 1.5 }}>
                    Claimed: {new Date(donation.claimedBy.claimedAt).toLocaleString()}
                  </Typography>
                  {donation.claimedBy.pickupTime && <Typography variant="caption" display="block">Picked up: {new Date(donation.claimedBy.pickupTime).toLocaleString()}</Typography>}
                  {donation.claimedBy.completedAt && <Typography variant="caption" display="block">Completed: {new Date(donation.claimedBy.completedAt).toLocaleString()}</Typography>}
                </CardContent>
              </Card>
            )}

            {isOwner && donation.status === 'available' && <AllocationSuggestions donation={id} />}
            {donation.deliveryId && <Button component={Link} to={`/deliveries/${donation.deliveryId}`} variant="outlined" sx={{ mb: 2 }}>Manage volunteer delivery</Button>}
            {!donation.deliveryId && !donation.safetyRestricted && isClaimedByMe && donation.status === 'claimed' &&
              <Button component={Link} to={`/deliveries?donation=${id}`} variant="outlined" sx={{ mb: 2 }}>Request volunteer delivery</Button>}
            {donation.safetyRestricted && <Alert severity="warning">This donation is on safety hold. Do not hand over or distribute it.</Alert>}
            {user && user.role !== 'admin' && <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} sx={{ mb: 2 }}>
              <Button component={Link} to={`/safety?donation=${id}`}>Report a concern</Button>
              {isClaimedByMe && !donation.safetyRestricted && ['claimed', 'picked-up', 'expired'].includes(donation.status) &&
                <Button color="error" component={Link} to={`/safety?donation=${id}&type=donation-rejection`}>Reject donation</Button>}
            </Stack>}
            {isClaimedByMe && donation.status === 'expired' && <Alert severity="info">The pickup window has closed. This donation can no longer be collected.</Alert>}
            {/* 5. Control buttons actions (BUG-13) */}
            {(ownerActions || canClaim || claimantActions) && (
              <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
                <CardContent sx={{ p: 3 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 2, letterSpacing: '-0.3px' }}>
                    Actions
                  </Typography>
                  <Stack spacing={1.5}>
                    {isOwner && allows('edit') && <Button onClick={() => navigate(`/donations/${id}/edit`)}>Edit donation</Button>}
                    {isOwner && allows('cancel') && <Button color="error" disabled={actionLoading} onClick={() => { if (window.confirm('Cancel this donation?')) handleAction('cancelled', cancelDonation); }}>Cancel donation</Button>}
                    {isOwner && allows('delete') && <Button color="error" disabled={actionLoading} onClick={async () => { if (!window.confirm('Delete this listing?')) return; setActionLoading(true); const current = scope.current; const result = await deleteDonation(id); if (scope.current !== current) return; if (result.success) navigate('/dashboard'); else setError(result.error); setActionLoading(false); }}>Delete listing</Button>}
                    {isClaimedByMe && allows('pickup') && <Typography variant="body2" color="text.secondary">Confirm pickup during the scheduled window. Contact your donor if arrangements change.</Typography>}
                    {!user && canClaim && (
                      <Button
                        variant="contained"
                        color="primary"
                        fullWidth
                        onClick={() => navigate('/login', { state: { from: { pathname: `/donations/${id}` } } })}
                        sx={{ py: 1.2, fontWeight: 700 }}
                      >
                        Login to Claim
                      </Button>
                    )}
                    {user && isRecipient && !isOwner && allows('edit') && (
                      <Button
                        variant="contained"
                        color="primary"
                        fullWidth
                        startIcon={<ClaimIcon />}
                        onClick={() => handleAction('claimed', claimDonation)}
                        disabled={actionLoading || closed}
                        sx={{ py: 1.2, fontWeight: 700 }}
                      >
                        {actionLoading ? 'Processing...' : 'Claim Listing'}
                      </Button>
                    )}
                    {user && isRecipient && isClaimedByMe && allows('pickup') && (
                      <Button
                        variant="contained"
                        color="info"
                        fullWidth
                        startIcon={<PickupIcon />}
                        onClick={() => handleAction('picked up', pickupDonation)}
                        disabled={actionLoading || closed || new Date(donation.pickupWindow.startTime).getTime() > now}
                        sx={{ py: 1.2, fontWeight: 700 }}
                      >
                        {actionLoading ? 'Processing...' : 'Mark Picked Up'}
                      </Button>
                    )}
                    {user && isRecipient && isClaimedByMe && allows('complete') && (
                      <Button
                        variant="contained"
                        color="success"
                        fullWidth
                        startIcon={<CompletedIcon />}
                        onClick={() => handleAction('completed', completeDonation)}
                        disabled={actionLoading}
                        sx={{ py: 1.2, fontWeight: 700 }}
                      >
                        {actionLoading ? 'Processing...' : 'Mark Completed'}
                      </Button>
                    )}
                  </Stack>
                </CardContent>
              </Card>
            )}
          </Stack>
        </Grid>
      </Grid>
    </Box>
  );
};

export default DonationDetail;
