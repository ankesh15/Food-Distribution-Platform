import rules from '../../../shared/food-safety.json';
import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Dialog, DialogTitle, DialogContent, DialogActions,
  Container,
  Typography,
  Box,
  Card,
  CardContent,
  TextField,
  Button,
  Grid,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Checkbox,
  Chip,
  Stack,
  Alert,
  CircularProgress,
  InputAdornment,
  Divider,
} from '@mui/material';
import {
  Restaurant as FoodIcon,
  LocationOn as LocationIcon,
  Schedule as TimeIcon,
  Add as AddIcon,
  Save as SaveIcon,
  ArrowBack as BackIcon,
  WarningAmber as WarningIcon,
} from '@mui/icons-material';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';

const CreateDonation = () => {
  const { createDonation, updateDonation, getDonationById, uploadImage, user } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams();
  const [fetching, setFetching] = useState(Boolean(id));
  const [loadError, setLoadError] = useState('');
  const [editAttempt, setEditAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setFetching(true); setLoadError('');
    getDonationById(id, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      const donation = data?.donation;
      if (!donation || (donation.donor?._id || donation.donor) !== user._id || donation.status !== 'available' || donation.safetyRestricted) {
        setLoadError(data?.error || 'Only your available donations can be edited.');
      } else setFormData({ ...donation, allergens: donation.allergens || [], images: donation.images || [], tags: donation.tags || [], preparationDate: new Date(donation.preparationDate), expiryDate: new Date(donation.expiryDate), pickupWindow: { startTime: new Date(donation.pickupWindow.startTime), endTime: new Date(donation.pickupWindow.endTime) } });
      setFetching(false);
    });
    return () => controller.abort();
  }, [id, getDonationById, user._id, editAttempt]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState('');

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    foodType: '',
    quantity: {
      amount: '',
      unit: 'servings'
    },
    allergens: [],
    preparationDate: new Date(),
    expiryDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
    pickupWindow: {
      startTime: new Date(Date.now() + 2 * 60 * 60 * 1000),
      endTime: new Date(Date.now() + 6 * 60 * 60 * 1000),
    },
    location: {
      address: {
        street: '',
        city: '',
        state: '',
        zipCode: '',
        country: 'USA'
      },
      instructions: ''
    },
    isUrgent: false,
    specialInstructions: '',
    tags: [],
    images: []
  });

  const [newTag, setNewTag] = useState('');

  const { categories: foodTypes, units, allergens: allergenOptions } = rules;

  const handleInputChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleNestedChange = (parent, child, value) => {
    setFormData(prev => ({
      ...prev,
      [parent]: {
        ...prev[parent],
        [child]: value
      }
    }));
  };

  const handleAddressChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      location: {
        ...prev.location,
        coordinates: { type: 'Point', coordinates: [0, 0] },
        address: {
          ...prev.location.address,
          [field]: value
        }
      }
    }));
  };

  const handleAllergenChange = (allergen) => {
    setFormData(prev => {
      if (prev.allergens.includes(allergen)) return { ...prev, allergens: prev.allergens.filter(a => a !== allergen) };
      const allergens = allergen === 'none' ? ['none'] : [...prev.allergens.filter(a => a !== 'none'), allergen];
      return { ...prev, allergens };
    });
  };

  const handleAddTag = () => {
    if (formData.tags.length < 10 && newTag.trim().length <= 40 && newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({
        ...prev,
        tags: [...prev.tags, newTag.trim()]
      }));
      setNewTag('');
    }
  };

  const handleRemoveTag = (tagToRemove) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags.filter(tag => tag !== tagToRemove)
    }));
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (formData.images.length >= 5) { setError('Use at most 5 images'); return; }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be smaller than 5MB');
      return;
    }
    setUploadingImage(true);
    setError('');
    const result = await uploadImage(file);
    if (result.success) {
      setFormData(prev => ({
        ...prev,
        images: [...(prev.images || []), { url: result.url, caption: '' }]
      }));
    } else {
      setError(result.error || 'Failed to upload image');
    }
    setUploadingImage(false);
  };

  const handleRemoveImage = (indexToRemove) => {
    setFormData(prev => ({
      ...prev,
      images: (prev.images || []).filter((_, idx) => idx !== indexToRemove)
    }));
  };

  const validateForm = () => {
    if (!formData.title.trim()) return 'Title is required';
    if (!formData.description.trim()) return 'Description is required';
    if (!formData.safety?.dietary || !formData.safety?.storage || !formData.safety?.packaging ||
        !formData.safety.handlingAcknowledged) return 'Complete the food handling declaration';
    if (formData.safety.packaging === 'compromised') return 'Food with damaged or open packaging cannot be listed';
    if (!formData.foodType) return 'Food type is required';
    if (!Number.isFinite(Number(formData.quantity.amount)) || Number(formData.quantity.amount) < 0.1) return 'Quantity must be at least 0.1';
    if (formData.allergens.includes('none') && formData.allergens.length > 1) return 'None cannot be combined with named allergens';
    if (!formData.location.address.street.trim()) return 'Street address is required';
    if (!formData.location.address.city.trim()) return 'City is required';
    if (!formData.location.address.state.trim()) return 'State is required';
    if (!formData.location.address.zipCode.trim()) return 'ZIP code is required';
    if ([formData.preparationDate, formData.expiryDate, formData.pickupWindow.startTime, formData.pickupWindow.endTime].some(value => !value || Number.isNaN(new Date(value).getTime()))) return 'Enter valid preparation, expiry and pickup dates';
    if (formData.preparationDate >= formData.expiryDate) return 'Expiry must follow preparation';
    if (formData.pickupWindow.startTime < formData.preparationDate) return 'Pickup cannot precede preparation';
    if (formData.pickupWindow.endTime > formData.expiryDate) return 'Pickup must end before expiry';
    if (formData.pickupWindow.startTime >= formData.pickupWindow.endTime) {
      return 'Pickup end time must be after start time';
    }
    if (formData.expiryDate <= new Date() || formData.pickupWindow.endTime <= new Date()) return 'Expiry and pickup end must be in the future';
    return null;
  };

  const handleSubmit = async (e, confirmed = false) => {
    e.preventDefault();
    if (loading) return;
    setError('');

    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    if (!confirmed) { setReviewOpen(true); return; }
    setReviewOpen(false);
    setLoading(true);
    try {
      const payload = {
        ...formData,
        quantity: {
          amount: parseFloat(formData.quantity.amount),
          unit: formData.quantity.unit
        },
        preparationDate: new Date(formData.preparationDate).toISOString(),
        expiryDate: new Date(formData.expiryDate).toISOString(),
        pickupWindow: {
          startTime: new Date(formData.pickupWindow.startTime).toISOString(),
          endTime: new Date(formData.pickupWindow.endTime).toISOString(),
        }
      };

      const result = id ? await updateDonation(id, payload) : await createDonation(payload);
      if (result.success) {
        navigate(`/donations/${result.donation._id}`);
      } else {
        setError(result.error);
      }
    } catch {
      setError('Unable to save the donation. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (fetching) return <Box role="status" sx={{ p: 5, textAlign: 'center' }}><CircularProgress /></Box>;
  if (loadError) return <Alert severity="error" action={<Button color="inherit" onClick={() => setEditAttempt(attempt => attempt + 1)}>Retry</Button>}>{loadError}</Alert>;
  if (!user || (user.role !== 'donor' && user.role !== 'admin')) {
    return (
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Alert severity="error" variant="outlined" sx={{ borderRadius: 2.5 }}>
          A donor account is required to share food.
        </Alert>
      </Container>
    );
  }

  return (
    <LocalizationProvider dateAdapter={AdapterDateFns}>
      <Dialog open={reviewOpen} onClose={() => setReviewOpen(false)} aria-labelledby="review-food-title" fullWidth maxWidth="sm">
        <DialogTitle id="review-food-title">Review your donation</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <Typography fontWeight={700}>{formData.title}</Typography>
            <Typography>{formData.quantity.amount} {formData.quantity.unit} · {formData.foodType}</Typography>
            <Typography>{formData.safety?.dietary} · {formData.safety?.storage} · {formData.safety?.packaging}</Typography>
            <Typography>Allergens · {formData.allergens.length ? formData.allergens.join(', ') : 'Unknown'}</Typography>
            <Typography>Safe consumption deadline · {new Date(formData.expiryDate).toLocaleString()}</Typography>
            <Typography>Pickup · {new Date(formData.pickupWindow.startTime).toLocaleString()} – {new Date(formData.pickupWindow.endTime).toLocaleString()}</Typography>
            <Typography>{formData.location.address.street}, {formData.location.address.city}</Typography>
            <Alert severity="info">Confirm the handling information and collection window before publishing.</Alert>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}><Button onClick={() => setReviewOpen(false)}>Back to edit</Button>
          <Button variant="contained" disabled={loading} onClick={event => handleSubmit(event, true)}>Confirm and save donation</Button></DialogActions>
      </Dialog>

      <Box sx={{ width: '100%' }}>
        {/* Navigation Action */}
        <Box sx={{ mb: 4 }}>
          <Button
            startIcon={<BackIcon />}
            onClick={() => navigate('/dashboard')}
            sx={{ 
              fontWeight: 700, 
              color: 'text.secondary',
              '&:hover': { color: 'primary.main', bgcolor: 'rgba(16,185,129,0.05)' } 
            }}
          >
            Dashboard
          </Button>
          <Typography component="h1" variant="h4" sx={{ fontWeight: 800, mt: 1, letterSpacing: '-0.5px' }}>
            {id ? 'Edit your donation' : 'Share surplus food'}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.9rem' }}>
            Provide accurate metrics and pickup timelines to ensure smooth distribution.
          </Typography>
        </Box>

        {/* Alerts */}
        {error && (
          <Alert severity="error" variant="outlined" sx={{ mb: 3, borderRadius: 2 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        <Card sx={{ border: '1px solid #e2e8f0', bgcolor: 'white', borderRadius: 3 }}>
          <CardContent sx={{ p: { xs: 3, md: 5 } }}>
            <form onSubmit={handleSubmit}>
              <Grid container spacing={3.5}>
                
                {/* 1. Food Details */}
                <Grid size={{ xs: 12 }} >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                    <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: 'rgba(16, 185, 129, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <FoodIcon sx={{ fontSize: 18, color: '#10b981' }} />
                    </Box>
                    <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                      Food Information
                    </Typography>
                  </Box>
                  <Divider sx={{ mt: 1.5 }} />
                </Grid>

                <Grid size={{ xs: 12 }} >
                  <TextField
                    fullWidth
                    label="Donation Title"
                    value={formData.title}
                    onChange={(e) => handleInputChange('title', e.target.value)}
                    placeholder="e.g., Fresh Artisan Bread & Loaves"
                    required
                  />
                </Grid>

                <Grid size={{ xs: 12 }} >
                  <TextField
                    fullWidth
                    label="Description"
                    value={formData.description}
                    onChange={(e) => handleInputChange('description', e.target.value)}
                    placeholder="Provide condition details, preparation notes, refrigeration guidelines, etc."
                    multiline
                    rows={3}
                    required
                  />
                </Grid>

                {/* Donation Image Upload */}
                <Grid size={{ xs: 12 }} >
                  <Box sx={{ p: 2, border: '1px dashed #cbd5e1', borderRadius: 2, bgcolor: '#f8fafc' }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary', mb: 0.5 }}>
                      Donation Image (Optional)
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1.5 }}>
                      Upload photos of the food surplus (JPEG, PNG, WEBP, up to 5MB)
                    </Typography>
                    <Button
                      variant="outlined"
                      component="label"
                      disabled={uploadingImage}
                      size="small"
                      sx={{ mr: 2 }}
                    >
                      {uploadingImage ? 'Uploading...' : 'Choose Image'}
                      <input
                        type="file"
                        hidden
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        onChange={handleImageUpload}
                      />
                    </Button>
                    {formData.images && formData.images.length > 0 && (
                      <Stack direction="row" spacing={1.5} sx={{ mt: 2 }} flexWrap="wrap">
                        {formData.images.map((img, idx) => (
                          <Chip
                            key={idx}
                            label={`Image ${idx + 1}`}
                            onDelete={() => handleRemoveImage(idx)}
                            color="primary"
                            variant="outlined"
                          />
                        ))}
                      </Stack>
                    )}
                  </Box>
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} >
                  <FormControl fullWidth required>
                    <InputLabel id="food-type-label">Food Category</InputLabel>
                    <Select
                      labelId="food-type-label"
                      value={formData.foodType}
                      onChange={(e) => handleInputChange('foodType', e.target.value)}
                      label="Food Category"
                      sx={{ borderRadius: 2 }}
                    >
                      {foodTypes.map(type => (
                        <MenuItem key={type} value={type}>
                          {type.charAt(0).toUpperCase() + type.slice(1)}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} >
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={formData.isUrgent}
                        onChange={(e) => handleInputChange('isUrgent', e.target.checked)}
                        sx={{ color: '#cbd5e1', '&.Mui-checked': { color: '#ef4444' } }}
                      />
                    }
                    label={
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: formData.isUrgent ? '#ef4444' : '#475569' }}>
                          Mark as Urgent
                        </Typography>
                        <WarningIcon sx={{ fontSize: 16, color: '#ef4444', display: formData.isUrgent ? 'inline-block' : 'none' }} />
                      </Box>
                    }
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} >
                  <TextField
                    fullWidth
                    label="Quantity"
                    type="number"
                    inputProps={{ min: 0.1, step: "any" }}
                    value={formData.quantity.amount}
                    onChange={(e) => handleNestedChange('quantity', 'amount', e.target.value)}
                    required
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <FormControl sx={{ minWidth: 110 }} size="small">
                            <Select
                              inputProps={{ 'aria-label': 'Quantity unit' }}
                          value={formData.quantity.unit}
                              onChange={(e) => handleNestedChange('quantity', 'unit', e.target.value)}
                              sx={{ border: 'none', '& .MuiOutlinedInput-notchedOutline': { border: 'none' } }}
                            >
                              {units.map(unit => (
                                <MenuItem key={unit} value={unit}>
                                  {unit}
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>
                        </InputAdornment>
                      ),
                    }}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} />

                <Grid size={{ xs: 12, sm: 6 }} >
                  <DateTimePicker
                    label="Preparation Time"
                    value={formData.preparationDate}
                    onChange={(newValue) => handleInputChange('preparationDate', newValue)}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} >
                  <DateTimePicker
                    label="Safe consumption deadline"
                    value={formData.expiryDate}
                    onChange={(newValue) => handleInputChange('expiryDate', newValue)}
                    minDateTime={new Date()}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                </Grid>

                {[
                  ['dietary', 'Dietary classification', rules.dietary],
                  ['storage', 'Required storage', rules.storage],
                  ['packaging', 'Packaging condition', rules.packaging]
                ].map(([key, label, options]) => (
                  <Grid key={key} size={{ xs: 12, sm: 4 }}>
                    <TextField select required fullWidth label={label} value={formData.safety?.[key] || ''}
                      onChange={event => handleNestedChange('safety', key, event.target.value)}>
                      {options.map(option => (
                        <MenuItem key={option} value={option}>{option === 'compromised' ? 'Damaged or open' : option}</MenuItem>
                      ))}
                    </TextField>
                  </Grid>
                ))}
                <Grid size={12}>
                  <FormControlLabel
                    control={<Checkbox checked={formData.safety?.handlingAcknowledged === true}
                      onChange={event => handleNestedChange('safety', 'handlingAcknowledged', event.target.checked)} />}
                    label="I confirm I followed appropriate handling and storage practices and entered an accurate safe consumption deadline."
                  />
                </Grid>

                {/* Allergens selection */}
                <Grid size={{ xs: 12 }} >
                  <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.5, color: '#475569' }}>
                    Allergen declaration (leave blank if unknown)
                  </Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {allergenOptions.map(allergen => {
                      const selected = formData.allergens.includes(allergen);
                      return (
                        <Chip
                          key={allergen}
                          label={allergen.toUpperCase()}
                          onClick={() => handleAllergenChange(allergen)}
                          aria-pressed={selected}
                          color={selected ? 'primary' : 'default'}
                          variant={selected ? 'filled' : 'outlined'}
                          sx={{ 
                            fontWeight: 700, 
                            fontSize: '0.75rem', 
                            height: 28,
                            borderColor: selected ? 'primary.main' : '#cbd5e1',
                            bgcolor: selected ? 'primary.main' : 'transparent',
                            color: selected ? 'white' : '#64748b'
                          }}
                        />
                      );
                    })}
                  </Stack>
                </Grid>

                {/* 2. Logistics & Pickup Window */}
                <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                    <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: 'rgba(245, 158, 11, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <TimeIcon sx={{ fontSize: 18, color: '#f59e0b' }} />
                    </Box>
                    <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                      Logistic Pickup Windows
                    </Typography>
                  </Box>
                  <Divider sx={{ mt: 1.5 }} />
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} >
                  <DateTimePicker
                    label="Pickup Window Start"
                    value={formData.pickupWindow.startTime}
                    onChange={(newValue) => handleNestedChange('pickupWindow', 'startTime', newValue)}
                    minDateTime={new Date()}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }} >
                  <DateTimePicker
                    label="Pickup Window End"
                    value={formData.pickupWindow.endTime}
                    onChange={(newValue) => handleNestedChange('pickupWindow', 'endTime', newValue)}
                    minDateTime={formData.pickupWindow.startTime}
                    slotProps={{ textField: { fullWidth: true } }}
                  />
                </Grid>

                {/* 3. Address & Coordinates */}
                <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                    <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: 'rgba(16, 185, 129, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <LocationIcon sx={{ fontSize: 18, color: '#10b981' }} />
                    </Box>
                    <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '-0.3px' }}>
                      Pickup location
                    </Typography>
                  </Box>
                  <Divider sx={{ mt: 1.5 }} />
                </Grid>

                <Grid size={{ xs: 12 }} >
                  <TextField
                    fullWidth
                    label="Street Address"
                    value={formData.location.address.street}
                    onChange={(e) => handleAddressChange('street', e.target.value)}
                    placeholder="e.g., 100 Main St Suite 4B"
                    required
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4 }} >
                  <TextField
                    fullWidth
                    label="City"
                    value={formData.location.address.city}
                    onChange={(e) => handleAddressChange('city', e.target.value)}
                    required
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4 }} >
                  <TextField
                    fullWidth
                    label="State"
                    value={formData.location.address.state}
                    onChange={(e) => handleAddressChange('state', e.target.value)}
                    required
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4 }} >
                  <TextField
                    fullWidth
                    label="ZIP Code"
                    value={formData.location.address.zipCode}
                    onChange={(e) => handleAddressChange('zipCode', e.target.value)}
                    required
                  />
                </Grid>

                <Grid size={{ xs: 12 }}><TextField fullWidth required label="Country" value={formData.location.address.country || ''} onChange={event => handleAddressChange('country', event.target.value)} inputProps={{ maxLength: 80 }} /></Grid>
                <Grid size={{ xs: 12 }} >
                  <TextField
                    fullWidth
                    label="Additional Coordination Notes"
                    value={formData.location.instructions}
                    onChange={(e) => handleNestedChange('location', 'instructions', e.target.value)}
                    placeholder="e.g., Back door loading dock, ring intercom 23..."
                    multiline
                    rows={2}
                  />
                </Grid>

                {/* 4. Tags & Extra Metadata */}
                <Grid size={{ xs: 12 }} sx={{ mt: 2 }}>
                  <Typography variant="h6" sx={{ fontWeight: 800, mb: 1, letterSpacing: '-0.3px' }}>
                    Metadata Tags
                  </Typography>
                  <Divider sx={{ mb: 2 }} />
                </Grid>

                <Grid size={{ xs: 12 }} >
                  <TextField
                    fullWidth
                    label="Extra Instructions"
                    value={formData.specialInstructions}
                    onChange={(e) => handleInputChange('specialInstructions', e.target.value)}
                    placeholder="Special requests or handling rules..."
                    multiline
                    rows={2}
                    sx={{ mb: 3 }}
                  />

                  <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.5, mb: 2.5, alignItems: { xs: 'stretch', sm: 'center' } }}>
                    <TextField
                      label="Add Keyword Tag"
                      placeholder="e.g., refrigerated, organic"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTag())}
                      size="small"
                      sx={{ minWidth: 0, width: { xs: '100%', sm: 240 } }}
                    />
                    <Button
                      variant="outlined"
                      onClick={handleAddTag}
                      startIcon={<AddIcon />}
                      sx={{ py: 1 }}
                    >
                      Add Tag
                    </Button>
                  </Box>
                  
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {formData.tags.map(tag => (
                      <Chip
                        key={tag}
                        label={tag}
                        onDelete={() => handleRemoveTag(tag)}
                        color="primary"
                        variant="outlined"
                        sx={{ fontWeight: 600 }}
                      />
                    ))}
                  </Stack>
                </Grid>

                {/* Submissions Control */}
                <Grid size={{ xs: 12 }} >
                  <Divider sx={{ my: 2 }} />
                  <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end', flexWrap: 'wrap', mt: 1 }}>
                    <Button
                      variant="outlined"
                      onClick={() => navigate('/dashboard')}
                      disabled={loading || uploadingImage}
                      sx={{ color: '#475569', borderColor: '#cbd5e1' }}
                    >
                      Cancel Listing
                    </Button>
                    <Button
                      type="submit"
                      variant="contained"
                      startIcon={loading ? <CircularProgress size={20} sx={{ color: 'white' }} /> : <SaveIcon />}
                      disabled={loading || uploadingImage}
                      sx={{ px: 4 }}
                    >
                      {loading ? 'Saving…' : id ? 'Save changes' : 'Publish donation'}
                    </Button>
                  </Box>
                </Grid>

              </Grid>
            </form>
          </CardContent>
        </Card>
      </Box>
    </LocalizationProvider>
  );
};

export default CreateDonation;
