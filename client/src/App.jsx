import AppErrorBoundary from './components/AppErrorBoundary';
import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { theme } from './design/theme';
import CssBaseline from '@mui/material/CssBaseline';
import { Alert, Box, CircularProgress } from '@mui/material';
import { returnDestination } from './navigation';

// Components
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import DashboardLayout from './components/DashboardLayout';
import Home from './pages/Home';
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Donations = lazy(() => import('./pages/Donations'));
const DonationDetail = lazy(() => import('./pages/DonationDetail'));
const CreateDonation = lazy(() => import('./pages/CreateDonation'));
const Profile = lazy(() => import('./pages/Profile'));
const AdminPanel = lazy(() => import('./pages/AdminPanel'));
const Requests = lazy(() => import('./pages/Requests'));
const Volunteers = lazy(() => import('./pages/Volunteers'));
const Analytics = lazy(() => import('./pages/Analytics'));
const MapPage = lazy(() => import('./pages/MapPage'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Verification = lazy(() => import('./pages/Verification'));
const SafetyCases = lazy(() => import('./pages/SafetyCases'));
const AccountSecurity = lazy(() => import('./pages/AccountSecurity'));

// Context
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { TrackingProvider } from './context/TrackingContext';

const Recommendations = lazy(() => import('./pages/Recommendations'));
const DeliveryDashboard = lazy(() => import('./pages/logistics/DeliveryDashboard'));
const DeliveryDetail = lazy(() => import('./pages/logistics/DeliveryDetail'));

// A wrapper that handles conditional layout based on auth status
const LayoutWrapper = ({ children, isPublicOnly, isSignup }) => {
  const { user, loading, sessionNotice, sessionExit, clearSessionExit } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (loading || location.hash !== '#features') return;
    const target = document.getElementById('features');
    target?.scrollIntoView?.();
    target?.focus({ preventScroll: true });
  }, [loading, location.key, location.hash]);
  useEffect(() => {
    if ((location.pathname === '/' && sessionExit === 'logout') || (location.pathname === '/login' && sessionExit === 'password-change')) clearSessionExit();
  }, [clearSessionExit, location.pathname, sessionExit]);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', backgroundColor: '#f8fafc' }}>
        <CircularProgress aria-label="Restoring session" />
      </Box>
    );
  }

  if (user && isPublicOnly) {
    return <Navigate to={returnDestination(location.state?.from)} replace />;
  }

  if (user && !isSignup) {
    return <DashboardLayout>{children}</DashboardLayout>;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: '#f8fafc' }}>
      <Navbar />
      <Box component="main" id="main-content" sx={{ flex: 1 }} className="mesh-bg animate-fade-in">
        {sessionNotice && <Alert severity="warning">{sessionNotice}</Alert>}
        {children}
      </Box>
      <Footer />
    </Box>
  );
};

function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline /><a className="skip-link" href="#main-content">Skip to content</a>
      <AppErrorBoundary><AuthProvider>
        <NotificationProvider>
          <TrackingProvider>
            <Router>
              <Suspense fallback={<Box role="status" sx={{ p: 5 }}><CircularProgress aria-label="Loading page" /></Box>}><Routes>
                {/* Public Marketing Routes */}
                <Route path="/" element={<LayoutWrapper isPublicOnly><Home /></LayoutWrapper>} />
                <Route path="/login" element={<LayoutWrapper isPublicOnly><Login /></LayoutWrapper>} />
                <Route path="/register" element={<LayoutWrapper isSignup><Register /></LayoutWrapper>} />

                {['verify-email', 'resend-verification', 'forgot-password', 'reset-password'].map(action =>
                  <Route key={action} path={`/${action}`} element={<LayoutWrapper><AccountSecurity key={action} action={action} /></LayoutWrapper>} />)}

                {/* Hybrid Browse Routes */}
                <Route path="/donations" element={<LayoutWrapper><Donations /></LayoutWrapper>} />
                <Route path="/donations/:id" element={<LayoutWrapper><DonationDetail /></LayoutWrapper>} />

                <Route path="/donations/:id/edit" element={<ProtectedRoute roles={['donor', 'admin']}><DashboardLayout><CreateDonation /></DashboardLayout></ProtectedRoute>} />
                <Route path="/recommendations" element={<ProtectedRoute roles={['recipient', 'admin']}><DashboardLayout><Suspense fallback={<CircularProgress />}><Recommendations /></Suspense></DashboardLayout></ProtectedRoute>} />
                <Route path="/deliveries" element={<ProtectedRoute><DashboardLayout><Suspense fallback={<CircularProgress aria-label="Loading delivery logistics" />}><DeliveryDashboard /></Suspense></DashboardLayout></ProtectedRoute>} />
                <Route path="/deliveries/:id" element={<ProtectedRoute><DashboardLayout><Suspense fallback={<CircularProgress aria-label="Loading delivery logistics" />}><DeliveryDetail /></Suspense></DashboardLayout></ProtectedRoute>} />
                <Route path="/verification" element={<ProtectedRoute><DashboardLayout><Verification /></DashboardLayout></ProtectedRoute>} />
                <Route path="/safety" element={<ProtectedRoute><DashboardLayout><SafetyCases /></DashboardLayout></ProtectedRoute>} />
                <Route path="/notifications" element={<ProtectedRoute><DashboardLayout><Notifications /></DashboardLayout></ProtectedRoute>} />
                <Route path="*" element={<LayoutWrapper><Box sx={{ p: 6, textAlign: 'center' }}><h1>Page not found</h1><p>This page may have moved. <a href="/donations">Browse available food</a>.</p></Box></LayoutWrapper>} />
                {/* Protected Portal Routes */}
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout>
                        <Dashboard />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/requests"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout>
                        <Requests />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/volunteers"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout>
                        <Volunteers />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/analytics"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout>
                        <Analytics />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/map"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout>
                        <MapPage />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/create-donation"
                  element={
                    <ProtectedRoute roles={['donor', 'admin']}>
                      <DashboardLayout>
                        <CreateDonation />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/profile"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout>
                        <Profile />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute roles={['admin']}>
                      <DashboardLayout>
                        <AdminPanel />
                      </DashboardLayout>
                    </ProtectedRoute>
                  }
                />
              </Routes></Suspense>
            </Router>
          </TrackingProvider>
        </NotificationProvider>
      </AuthProvider></AppErrorBoundary>
    </ThemeProvider>
  );
}

export default App;
