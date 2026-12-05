import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Alert, Box, Button, CircularProgress, Stack } from '@mui/material';

const ProtectedRoute = ({ children, roles }) => {
  const { user, loading, sessionError, sessionExit, verifySession } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <CircularProgress aria-label="Restoring session" />
      </Box>
    );
  }

  if (!user && sessionError) {
    return <Stack spacing={2} sx={{ maxWidth: 480, mx: 'auto', p: 3 }}>
      <Alert severity="error">{sessionError}</Alert>
      <Button onClick={verifySession}>Retry session</Button>
      <Button component={Link} to="/login" state={{ from: location }}>Sign in</Button>
    </Stack>;
  }

  if (!user) {
    if (sessionExit === 'logout') return <Navigate to="/" replace />;
    if (sessionExit === 'password-change') return <Navigate to="/login" state={{ passwordChanged: true }} replace />;
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

export default ProtectedRoute;
