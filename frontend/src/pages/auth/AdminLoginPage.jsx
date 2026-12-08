import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  User,
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Terminal,
  HelpCircle,
  X,
  Users,
} from 'lucide-react';
import ThemeToggle from '../../components/common/ThemeToggle';

export const AdminLoginPage = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showForgotModal, setShowForgotModal] = useState(false);

  const { login, logout, user, isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || '/';

  // Load remembered admin username/email on mount
  useEffect(() => {
    const remembered = localStorage.getItem('bugflow_remember_admin');
    if (remembered) {
      setUsername(remembered);
      setRememberMe(true);
    }
  }, []);

  // If already logged in as Admin, redirect to Admin Dashboard
  useEffect(() => {
    if (isAuthenticated && user?.role === 'Admin') {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Please provide your admin username/email and password.');
      return;
    }

    setError('');
    setLoading(true);

    try {
      const res = await login(username.trim(), password);
      const userRole = res.user?.role;

      // Only authenticated users with the Admin role should be allowed
      if (userRole !== 'Admin') {
        logout();
        setError('Access denied. Only authenticated users with the Admin role are allowed to access this console. Please use the User Login page.');
        return;
      }

      // Handle Remember Me
      if (rememberMe) {
        localStorage.setItem('bugflow_remember_admin', username.trim());
      } else {
        localStorage.removeItem('bugflow_remember_admin');
      }

      showToast(`Welcome Administrator ${res.user?.username}! Admin session active.`, 'success');
      navigate(from, { replace: true });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(detail || err.message || 'Authentication failed. Please verify administrator credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = () => {
    logout();
    setError('');
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--bg-primary)',
        padding: '1.5rem',
        position: 'relative',
        transition: 'background-color 0.25s ease',
      }}
    >
      {/* Top right theme toggle */}
      <div style={{ position: 'absolute', top: '1.5rem', right: '1.5rem', zIndex: 10 }}>
        <ThemeToggle />
      </div>

      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '450px',
          padding: '2.5rem',
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-color)',
          borderRadius: '18px',
          boxShadow: 'var(--shadow-xl)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Subtle executive top banner accent */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '4px',
            background: 'linear-gradient(90deg, #dc2626 0%, #ea580c 50%, #f59e0b 100%)',
          }}
        />

        {/* Admin Branding & Header */}
        <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '60px',
              height: '60px',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
              color: '#f59e0b',
              border: '2px solid rgba(245, 158, 11, 0.4)',
              boxShadow: '0 10px 20px -3px rgba(15, 23, 42, 0.5)',
              marginBottom: '1rem',
            }}
          >
            <ShieldAlert size={32} />
          </div>
          <h1 style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
            BugFlow Admin Login
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '0.35rem', marginBottom: 0 }}>
            Restricted System Administration & Security Governance
          </p>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              marginTop: '0.65rem',
              padding: '0.2rem 0.75rem',
              borderRadius: '9999px',
              backgroundColor: 'rgba(220, 38, 38, 0.1)',
              color: '#dc2626',
              fontSize: '0.72rem',
              fontWeight: 700,
              letterSpacing: '0.02em',
            }}
          >
            <ShieldCheck size={13} />
            <span>AUTHORITY LEVEL: ADMINISTRATOR ONLY</span>
          </div>
        </div>

        {/* Currently logged in as non-admin warning notice */}
        {isAuthenticated && user?.role !== 'Admin' && (
          <div
            style={{
              padding: '0.75rem 1rem',
              borderRadius: '10px',
              backgroundColor: 'rgba(234, 88, 12, 0.1)',
              border: '1px solid rgba(234, 88, 12, 0.3)',
              marginBottom: '1.25rem',
              fontSize: '0.825rem',
              color: '#ea580c',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
            }}
          >
            <span>
              Signed in as <strong>{user?.username}</strong> ({user?.role}).
            </span>
            <button
              type="button"
              onClick={handleSwitchAccount}
              style={{
                background: 'none',
                border: 'none',
                color: '#ea580c',
                textDecoration: 'underline',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: '0.825rem',
                padding: 0,
              }}
            >
              Sign Out & Switch
            </button>
          </div>
        )}

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: '1.25rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Admin Login Form */}
        <form onSubmit={handleSubmit}>
          {/* Username or Email Field */}
          <div className="form-group" style={{ marginBottom: '1.15rem' }}>
            <label className="form-label" htmlFor="admin-username">
              Username or Email
            </label>
            <div style={{ position: 'relative' }}>
              <div
                style={{
                  position: 'absolute',
                  left: '0.85rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8',
                }}
              >
                <User size={18} />
              </div>
              <input
                id="admin-username"
                type="text"
                className="form-input"
                style={{ paddingLeft: '2.5rem' }}
                placeholder="Enter administrator username or email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                disabled={loading}
              />
            </div>
          </div>

          {/* Password Field */}
          <div className="form-group" style={{ marginBottom: '1.15rem' }}>
            <label className="form-label" htmlFor="admin-password">
              Password
            </label>
            <div style={{ position: 'relative' }}>
              <div
                style={{
                  position: 'absolute',
                  left: '0.85rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8',
                }}
              >
                <Lock size={18} />
              </div>
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                className="form-input"
                style={{ paddingLeft: '2.5rem', paddingRight: '2.5rem' }}
                placeholder="Enter administrator password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                disabled={loading}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                title={showPassword ? 'Hide password' : 'Show password'}
                style={{
                  position: 'absolute',
                  right: '0.75rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* Remember Me & Forgot Password Options */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '1.5rem',
              fontSize: '0.875rem',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                userSelect: 'none',
                margin: 0,
              }}
            >
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                style={{ accentColor: '#dc2626', cursor: 'pointer' }}
              />
              Remember me
            </label>
            <button
              type="button"
              onClick={() => setShowForgotModal(true)}
              style={{
                background: 'none',
                border: 'none',
                color: '#dc2626',
                cursor: 'pointer',
                padding: 0,
                fontSize: '0.875rem',
                fontWeight: 500,
              }}
            >
              Forgot Password?
            </button>
          </div>

          {/* Secure Admin Login Button */}
          <button
            type="submit"
            className="btn"
            style={{
              width: '100%',
              padding: '0.75rem',
              justifyContent: 'center',
              backgroundColor: '#dc2626',
              color: '#ffffff',
              fontWeight: 600,
              boxShadow: '0 4px 14px 0 rgba(220, 38, 38, 0.39)',
              border: 'none',
            }}
            disabled={loading}
          >
            <ShieldCheck size={18} />
            {loading ? 'Validating Admin Privileges...' : 'Secure Admin Login'}
          </button>
        </form>

        {/* User Login Navigation Link */}
        <div
          style={{
            marginTop: '1.75rem',
            padding: '0.875rem 1rem',
            borderRadius: '12px',
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Users size={17} color="#2563eb" />
            <span style={{ fontSize: '0.825rem', color: 'var(--text-secondary)' }}>
              Regular Team Member?
            </span>
          </div>
          <Link
            to="/login"
            style={{
              fontSize: '0.825rem',
              fontWeight: 600,
              color: '#2563eb',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
            }}
          >
            User Login →
          </Link>
        </div>
      </div>

      {/* Admin Forgot Password Recovery Modal */}
      {showForgotModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '1rem',
          }}
          onClick={() => setShowForgotModal(false)}
        >
          <div
            className="card"
            style={{
              maxWidth: '440px',
              width: '100%',
              padding: '1.75rem',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
              borderRadius: '14px',
              boxShadow: 'var(--shadow-xl)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(220, 38, 38, 0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#dc2626',
                  }}
                >
                  <Terminal size={20} />
                </div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                  Admin Password Recovery
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '4px',
                }}
              >
                <X size={20} />
              </button>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', lineHeight: 1.6, marginBottom: '1rem' }}>
              For high-security protection, Administrator passwords cannot be reset via web forms.
            </p>
            <div
              style={{
                padding: '0.75rem',
                backgroundColor: 'var(--bg-secondary)',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
                marginBottom: '1.25rem',
              }}
            >
              <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                CLI Recovery Procedure:
              </div>
              Run the secure server CLI command inside the project root:
              <pre
                style={{
                  marginTop: '0.5rem',
                  padding: '0.5rem',
                  backgroundColor: '#0f172a',
                  color: '#38bdf8',
                  borderRadius: '6px',
                  fontSize: '0.75rem',
                  overflowX: 'auto',
                }}
              >
                python reset_password.py
              </pre>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => setShowForgotModal(false)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminLoginPage;

