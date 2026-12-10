import axios from 'axios';

const getApiBaseUrl = () => {
  if (import.meta.env.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location) {
    const { hostname } = window.location;
    if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
      if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname)) {
        return `http://${hostname}:8000`;
      }
      console.warn('VITE_API_BASE_URL is not configured for production deployment.');
    }
  }
  return 'http://127.0.0.1:8000';
};

const API_BASE_URL = getApiBaseUrl();

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

// Request Interceptor: Attach JWT Bearer Token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('bugflow_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response Interceptor: Format error messages and handle 401/403/422/500
api.interceptors.response.use(
  (response) => response,
  (error) => {
    let errorMessage = 'An unexpected error occurred';

    if (error.response) {
      const { status, data } = error.response;

      if (status === 401) {
        // Clear invalid / expired session
        localStorage.removeItem('bugflow_token');
        localStorage.removeItem('bugflow_user');
        errorMessage = (data && data.detail) || 'Session expired or invalid credentials. Please log in again.';
        if (!window.location.pathname.includes('/login') && !window.location.pathname.includes('/register')) {
          window.location.href = '/login?expired=1';
        }
      } else if (status === 403) {
        errorMessage = (data && data.detail) || 'Access denied: You do not have permission for this action.';
      } else if (status === 404) {
        errorMessage = (data && data.detail) || 'The requested resource was not found.';
      } else if (status === 422) {
        // FastAPI validation errors
        if (Array.isArray(data?.detail)) {
          errorMessage = data.detail.map((err) => `${err.loc?.slice(-1)[0] || 'Field'}: ${err.msg}`).join(', ');
        } else {
          errorMessage = data?.detail || 'Validation error in submitted data.';
        }
      } else if (status >= 500) {
        errorMessage = (data && data.detail) || 'Server error occurred. Please check backend logs or try again.';
      } else if (data && data.detail) {
        errorMessage = data.detail;
      }
    } else if (error.request) {
      errorMessage = 'Cannot connect to backend server. Ensure FastAPI is running at ' + API_BASE_URL;
    } else {
      errorMessage = error.message;
    }

    const enhancedError = new Error(errorMessage);
    enhancedError.status = error.response ? error.response.status : null;
    enhancedError.originalError = error;
    return Promise.reject(enhancedError);
  }
);

export default api;
