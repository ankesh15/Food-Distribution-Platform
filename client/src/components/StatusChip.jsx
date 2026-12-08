import { Chip } from '@mui/material';
import statusNames from '../../../shared/donation-statuses.json';

export const donationStatuses = Object.keys(statusNames);
export const statusLabel = status => (status || 'unknown').replace('-', ' ');

export default function StatusChip({ status, sx }) {
  const color = { available: 'success', claimed: 'warning', 'picked-up': 'info', completed: 'success', cancelled: 'default', expired: 'error', open: 'info', committed: 'warning', filled: 'success' }[status] || 'default';
  return <Chip size="small" color={color} label={statusLabel(status)} sx={{ textTransform: 'capitalize', fontWeight: 700, ...sx }} />;
}
