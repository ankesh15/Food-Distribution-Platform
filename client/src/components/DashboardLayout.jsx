import { Box, Breadcrumbs, Button, Divider, Stack, Typography } from '@mui/material';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { navigation } from '../design/navigation';
import Navbar from './Navbar';
import ConnectionStatus from './ConnectionStatus';

export default function DashboardLayout({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const links = navigation(user?.role);
  const page = links.find(([, target]) => target === pathname)?.[0] ||
    (pathname.startsWith('/donations/') ? 'Donation details' : pathname.startsWith('/deliveries/') ? 'Delivery details' : 'Workspace');
  return <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
    <Navbar />
    <Box sx={{ display: 'flex', maxWidth: 1700, mx: 'auto' }}>
      <Box component="aside" aria-label="Workspace navigation" sx={{ width: 236, flexShrink: 0, display: { xs: 'none', lg: 'block' },
        px: 2, py: 3, borderRight: 1, borderColor: 'divider', minHeight: 'calc(100vh - 72px)', bgcolor: '#fff' }}>
        <Box sx={{ position: 'sticky', top: 100 }}>
          <Typography variant="overline" color="text.secondary" sx={{ px: 2 }}>{user?.role} workspace</Typography>
          <Stack spacing={0.5} sx={{ mt: 1 }}>
            {links.map(([label, target]) => <Button key={target} component={Link} to={target}
              aria-current={pathname === target ? 'page' : undefined}
              sx={{ justifyContent: 'flex-start', color: pathname === target ? 'primary.main' : 'text.secondary',
                bgcolor: pathname === target ? '#e7f4ec' : undefined, borderRadius: 2 }}>
              {label}
            </Button>)}
          </Stack>
          <Divider sx={{ my: 2 }} />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2 }}>Share thoughtfully. Confirm every handover.</Typography>
        </Box>
      </Box>
      <Box component="main" id="main-content" tabIndex={-1} sx={{ minWidth: 0, flex: 1, p: { xs: 2, sm: 3, xl: 5 } }}>
        <ConnectionStatus />
        <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 3 }}>
          <Link to={user?.role === 'volunteer' ? '/deliveries' : '/dashboard'}>FoodShare</Link>
          <Typography variant="body2" color="text.secondary">{page}</Typography>
        </Breadcrumbs>
        <Box sx={{ maxWidth: 1250, mx: 'auto' }}>{children}</Box>
      </Box>
    </Box>
  </Box>;
}
