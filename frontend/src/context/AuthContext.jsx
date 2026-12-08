import React, { createContext, useContext, useState, useEffect } from 'react';
import authService from '../services/authService';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Initial check for active session
    const currentToken = authService.getToken();
    const currentUser = authService.getCurrentUser();

    if (currentToken && currentUser) {
      setToken(currentToken);
      setUser(currentUser);
    } else {
      authService.logout();
    }
    setLoading(false);
  }, []);

  const login = async (username, password) => {
    const data = await authService.login(username, password);
    setToken(data.token);
    setUser(data.user);
    return data;
  };

  const register = async (username, email, password, fullName = '') => {
    return await authService.register(username, email, password, fullName);
  };

  const logout = () => {
    authService.logout();
    setToken(null);
    setUser(null);
  };

  const role = user?.role;
  const isAdmin = role === 'Admin';
  const isManager = role === 'Project Manager';
  const isDeveloper = role === 'Developer';
  const isTester = role === 'Tester';

  // Role permissions based on backend requirements
  // Admin & Project Manager can delete and assign bugs
  const canDelete = isAdmin || isManager;
  const canAssign = isAdmin || isManager;
  // Admin & PM can edit any bug, Developer can edit assigned bugs
  const canEditAnyBug = isAdmin || isManager;

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: !!user,
        login,
        register,
        logout,
        isAdmin,
        isManager,
        isDeveloper,
        isTester,
        canDelete,
        canAssign,
        canEditAnyBug,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
