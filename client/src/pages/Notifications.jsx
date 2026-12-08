import { Box, Chip, Typography, Button, Stack, Card, CardContent, Pagination } from '@mui/material';
import { Link } from 'react-router-dom';
import { notificationPath, useNotifications } from '../context/NotificationContext';
import PageFeedback from '../components/PageFeedback';

export default function Notifications() {
  const { notifications, unreadCount, loading, error, refresh, markAllAsRead, markAsRead, deleteNotification, busy, page, totalPages, setPage, socket } = useNotifications();
  return <Box>
    <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={2} sx={{ mb: 3 }}>
      <Box>
        <Typography variant="h2" component="h1">Your inbox</Typography>
        <Typography color="text.secondary">{unreadCount} unread · Retained for 90 days</Typography>
      </Box>
      <Typography variant="body2" color="text.secondary">{socket ? 'Live updates connected' : 'Reconnecting to live updates; use Refresh to check the inbox.'}</Typography><Button onClick={refresh} disabled={loading}>Refresh</Button><Button onClick={markAllAsRead} disabled={loading || busy || !unreadCount}>Mark all read</Button>
    </Stack>
    <PageFeedback loading={loading} error={error} onRetry={refresh} empty={!notifications.length && 'You’re all caught up. Updates about your donations and requests will appear here.'} />
    {!loading && <Stack spacing={2} sx={{ mt: 2 }}>
      {notifications.map(n => {
        const destination = notificationPath(n);
        return <Card key={n.id} sx={{ borderLeft: n.read ? undefined : '4px solid #047857' }}>
          <CardContent>
            <Chip size="small" label={n.type || 'info'} sx={{ mb: 1 }} /><Typography variant="h3" component="h2">{n.title}</Typography>
            <Typography sx={{ my: 1 }}>{n.message}</Typography>
            <Typography variant="caption" color="text.secondary">{new Date(n.timestamp).toLocaleString()}</Typography>
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
              {destination && <Button component={Link} to={destination} onClick={() => { if (!n.read) markAsRead(n.id); }}>{n.deliveryId ? 'View delivery' : n.donationId ? 'View donation' : 'View request'}</Button>}
              {!n.read && <Button onClick={() => markAsRead(n.id)} disabled={busy}>Mark read</Button>}
              <Button color="error" onClick={() => deleteNotification(n.id)} disabled={busy}>Delete</Button>
            </Stack>
          </CardContent>
        </Card>;
      })}
    </Stack>}
    {totalPages > 1 && <Pagination sx={{ mt: 3 }} page={page} count={totalPages} siblingCount={0} onChange={(event, value) => setPage(value)} />}
  </Box>;
}
