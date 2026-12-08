import api from './api';
import { jwtDecode } from 'jwt-decode';

export const authService = {
  async login(username, password) {
    const response = await api.post('/auth/login', {
      username,
      password,
    });

    const { access_token, user } = response.data;
    if (access_token) {
      localStorage.setItem('bugflow_token', access_token);
      
      let userData = user;
      if (!userData) {
        try {
          const decoded = jwtDecode(access_token);
          userData = {
            username: decoded.sub,
            role: decoded.role,
            exp: decoded.exp,
          };
        } catch (e) {
          console.error('Failed to decode token payload:', e);
          userData = { username, role: 'Developer' };
        }
      }
      localStorage.setItem('bugflow_user', JSON.stringify(userData));
      return { token: access_token, user: userData };
    }
    return response.data;
  },

  async register(username, email, password, fullName = '') {
    const response = await api.post('/auth/register', {
      username,
      email,
      password,
      full_name: fullName,
    });
    return response.data;
  },

  logout() {
    localStorage.removeItem('bugflow_token');
    localStorage.removeItem('bugflow_user');
  },

  getCurrentUser() {
    const userStr = localStorage.getItem('bugflow_user');
    if (userStr) {
      try {
        const user = JSON.parse(userStr);
        // Check if token expired
        const token = localStorage.getItem('bugflow_token');
        if (token) {
          const decoded = jwtDecode(token);
          if (decoded.exp * 1000 < Date.now()) {
            this.logout();
            return null;
          }
          return {
            ...user,
            username: decoded.sub || user.username,
            role: decoded.role || user.role,
            exp: decoded.exp,
          };
        }
      } catch (e) {
        this.logout();
        return null;
      }
    }
    return null;
  },

  getToken() {
    return localStorage.getItem('bugflow_token');
  },

  isAuthenticated() {
    return !!this.getCurrentUser();
  },
};

export default authService;
