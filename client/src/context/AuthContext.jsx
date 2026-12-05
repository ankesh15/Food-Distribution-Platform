import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api, apiError, sessionKey, signedOut, sessionId, refreshSession, clearAccessToken, clearSession, saveSession } from './sessionClient';

export { api, apiError, currentAccessToken } from './sessionClient';

const AuthContext = createContext();

// ─── Donation API Methods ───────────────────────────────────

const getDonations = async (filters = {}, signal) => {
  try {
    const response = await api.get('/donations', { params: filters, signal });
    return response.data;
  } catch (error) {
    return { donations: [], totalPages: 0, currentPage: 1, total: 0, error: apiError(error) };
  }
};

const getDonationById = async (id, signal) => {
  try {
    const response = await api.get(`/donations/${id}`, { signal });
    return response.data;
  } catch (error) {
    return { error: apiError(error) };
  }
};

const createDonation = async (donationData) => {
  try {
    const response = await api.post('/donations', donationData);
    return { success: true, donation: response.data.donation };
  } catch (error) {
    const message = apiError(error);
    return { success: false, error: message };
  }
};

const updateDonation = async (id, donationData) => {
  try {
    const response = await api.put(`/donations/${id}`, donationData);
    return { success: true, donation: response.data.donation };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to update donation';
    return { success: false, error: message };
  }
};

const deleteDonation = async (id) => {
  try {
    await api.delete(`/donations/${id}`);
    return { success: true };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to delete donation';
    return { success: false, error: message };
  }
};

const cancelDonation = async (id) => {
  try {
    const response = await api.post(`/donations/${id}/cancel`);
    return { success: true, donation: response.data.donation };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to cancel donation';
    return { success: false, error: message };
  }
};

const claimDonation = async (id) => {
  try {
    const response = await api.post(`/donations/${id}/claim`);
    return { success: true, donation: response.data.donation };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to claim donation';
    return { success: false, error: message };
  }
};

const pickupDonation = async (id) => {
  try {
    const response = await api.post(`/donations/${id}/pickup`);
    return { success: true, donation: response.data.donation };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to mark donation as picked up';
    return { success: false, error: message };
  }
};

const completeDonation = async (id) => {
  try {
    const response = await api.post(`/donations/${id}/complete`);
    return { success: true, donation: response.data.donation };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to complete donation';
    return { success: false, error: message };
  }
};

const getMyDonations = async (filters = {}) => {
  try {
    const response = await api.get('/users/donations', { params: filters });
    return response.data.donations || [];
  } catch {
    return [];
  }
};

const getMyClaimedDonations = async (filters = {}) => {
  try {
    const response = await api.get('/users/claimed-donations', { params: filters });
    return response.data.donations || [];
  } catch {
    return [];
  }
};

// ─── Admin API Methods ──────────────────────────────────────

const getAdminStats = async () => {
  const response = await api.get('/admin/stats');
  return response.data;
};

const getAdminUsers = async (filters = {}) => {
  const response = await api.get('/admin/users', { params: filters });
  return response.data;
};

const getAdminDonations = async (filters = {}) => {
  const response = await api.get('/admin/donations', { params: filters });
  return response.data;
};

const toggleUserStatus = async (userId, isActive) => {
  try {
    const response = await api.patch(`/admin/users/${userId}/status`, { isActive });
    return { success: true, user: response.data.user };
  } catch (error) {
    return { success: false, error: error.response?.data?.message || 'Failed to update user status' };
  }
};

const adminDeleteDonation = async (id) => {
  try {
    await api.delete(`/admin/donations/${id}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.response?.data?.message || 'Failed to delete donation' };
  }
};

const changePassword = async (currentPassword, newPassword) => {
  try {
    const response = await api.put('/users/password', { currentPassword, newPassword });
    return { success: true, message: response.data.message };
  } catch (error) {
    const message = error.response?.data?.message || 'Failed to change password';
    return { success: false, error: message };
  }
};

const getPublicStats = async () => {
  try {
    const response = await api.get('/stats/public');
    return response.data;
  } catch {
    return null;
  }
};

// ─── Auth Provider ──────────────────────────────────────────

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sessionError, setSessionError] = useState('');
  const [sessionNotice, setSessionNotice] = useState('');
  const [sessionExit, setSessionExit] = useState(null);
  const clearSessionExit = useCallback(() => setSessionExit(null), []);
  const currentSession = useRef(sessionId());
  const verification = useRef();

  const verifySession = useCallback(() => {
    const session = sessionId();
    if (session === signedOut) { setLoading(false); return; }
    if (verification.current?.session === session) return verification.current.promise;
    setLoading(true);
    setSessionError('');
    const check = { session };
    check.promise = refreshSession(session).then(data => {
      if (verification.current === check && sessionId() === data.sessionId) {
        currentSession.current = data.sessionId;
        setSessionExit(null);
        setUser(data.user);
      }
    }).catch(error => {
      if (verification.current !== check || sessionId() !== session) return;
      if (error.response?.status === 401) {
        if (session !== null) clearSession();
      }
      else setSessionError(apiError(error));
    }).finally(() => {
      if (verification.current !== check) return;
      verification.current = undefined;
      setLoading(false);
    });
    verification.current = check;
    return check.promise;
  }, []);

  useEffect(() => {
    const reset = () => {
      verification.current = undefined;
      currentSession.current = sessionId();
      setUser(null);
      setSessionError('');
      setLoading(false);
    };
    const synchronize = event => {
      if (event.key !== null && event.key !== sessionKey) return;
      if (currentSession.current === sessionId()) return;
      clearAccessToken();
      reset();
      if (sessionId() !== signedOut) verifySession();
    };
    window.addEventListener('auth-expired', reset);
    window.addEventListener('storage', synchronize);
    verifySession();
    return () => {
      window.removeEventListener('auth-expired', reset);
      window.removeEventListener('storage', synchronize);
    };
  }, [verifySession]);

  const signIn = data => {
    verification.current = undefined;
    saveSession(data);
    currentSession.current = sessionId();
    setUser(data.user);
    setSessionError('');
    setSessionNotice('');
    setSessionExit(null);
    setLoading(false);
  };

  const login = async (identifier, password, code) => {
    try {
      setError(null);
      const response = await api.post('/auth/login', { identifier, password, ...(code ? { code } : {}) });
      
      signIn(response.data);
      
      return { success: true };
    } catch (error) {
      const message = apiError(error);
      setError(message);
      return { success: false, error: message };
    }
  };

  const register = async userData => {
    try {
      setError(null);
      const { data, status } = await api.post('/auth/register', userData);
      if (status === 201) signIn(data);
      return { success: true, authenticated: status === 201, message: data.message };
    } catch (error) {
      const message = apiError(error);
      setError(message);
      return { success: false, error: message };
    }
  };

  const logout = async (localOnly = false, all = false) => {
    const session = sessionId();
    setSessionExit(localOnly ? 'password-change' : 'logout');
    try {
      if (!localOnly) await api.post(all ? '/auth/logout-all' : '/auth/logout');
    } catch {
      if (session === sessionId()) setSessionNotice('Signed out locally. The server could not confirm session revocation.');
    } finally {
      if (session === sessionId()) clearSession();
    }
    return sessionId() === signedOut;
  };

  const updateProfile = async (profileData) => {
    try {
      setError(null);
      const response = await api.put('/users/profile', profileData);
      setUser(response.data.user);
      return { success: true };
    } catch (error) {
      const message = error.response?.data?.message || 'Profile update failed';
      setError(message);
      return { success: false, error: message };
    }
  };

  const requestRecoveryEmail = async (email, password) => {
    const actor = user._id;
    const { data } = await api.post('/auth/email', { email, password });
    setUser(current => current?._id === actor ? { ...current, email: data.email } : current);
    return data;
  };

  const clearError = () => {
    setError(null);
  };

  const value = {
    user,
    loading,
    error,
    sessionError,
    sessionNotice,
    sessionExit,
    clearSessionExit,
    verifySession,
    login,
    register,
    logout,
    updateProfile,
    requestRecoveryEmail,
    clearError,
    api,
    // Donation methods
    getDonations,
    getDonationById,
    createDonation,
    updateDonation,
    deleteDonation,
    cancelDonation,
    claimDonation,
    pickupDonation,
    completeDonation,
    getMyDonations,
    getMyClaimedDonations,
    // Admin methods
    getAdminStats,
    getAdminUsers,
    getAdminDonations,
    toggleUserStatus,
    adminDeleteDonation,
    // Account methods
    changePassword,
    getPublicStats,
    uploadImage: async (file) => {
      try {
        const formData = new FormData();
        formData.append('image', file);
        const response = await api.post('/donations/upload', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        return { success: true, url: response.data.url };
      } catch (error) {
        const msg = error.response?.data?.message || 'Failed to upload image';
        return { success: false, error: msg };
      }
    },
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
