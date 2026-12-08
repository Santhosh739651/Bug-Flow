import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import RoleBadge from '../../components/common/RoleBadge';
import dashboardService from '../../services/dashboardService';
import {
  User,
  Shield,
  Key,
  Clock,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Terminal,
} from 'lucide-react';

export const ProfilePage = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [roleMetrics, setRoleMetrics] = useState(null);

  useEffect(() => {
    const fetchProfileDetails = async () => {
      if (user?.role) {
        try {
          const metrics = await dashboardService.getRoleDashboard(user.role);
          setRoleMetrics(metrics);
        } catch (e) {
          console.warn('Role metrics unavailable:', e);
        }
      }
    };

    fetchProfileDetails();
  }, [user]);

  const handleLogout = () => {
    const wasAdmin = user?.role === 'Admin';
    logout();
    navigate(wasAdmin ? '/admin' : '/login');
  };

  const getExpirationString = (exp) => {
    if (!exp) return 'Active session';
    const expireDate = new Date(exp * 1000);
    return expireDate.toLocaleTimeString() + ' on ' + expireDate.toLocaleDateString();
  };

  return (
    <div style={{ maxWidth: '850px', margin: '0 auto' }}>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
          User Profile & Credentials
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
          Current session details, permissions, and security settings
        </p>
      </div>

      {/* Main Profile Card */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', marginBottom: '1.5rem' }}>
          <div
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              fontSize: '1.75rem',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textTransform: 'uppercase',
              boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
            }}
          >
            {user?.username?.charAt(0) || 'U'}
          </div>
          <div>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {user?.username}
            </h2>
            <div style={{ marginTop: '0.35rem' }}>
              <RoleBadge role={user?.role} />
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
          <div>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Authentication Method
            </span>
            <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>
              FastAPI JWT Bearer Token (HS256)
            </div>
          </div>

          <div>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Session Expiration
            </span>
            <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Clock size={16} color="#2563eb" />
              <span>{getExpirationString(user?.exp)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Role-Specific Overview */}
      {roleMetrics && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div className="card-header">
            <h3 className="card-title">
              <Shield size={18} color="#2563eb" />
              <span>Role Permissions & Activity ({user?.role})</span>
            </h3>
          </div>

          <div style={{ color: '#334155', fontSize: '0.9rem', lineHeight: 1.6 }}>
            {user?.role === 'Admin' && (
              <p>
                As an <strong>Administrator</strong>, you have full privileges to triage, assign, update, and delete defects across the entire BugFlow database.
              </p>
            )}
            {user?.role === 'Project Manager' && (
              <p>
                As a <strong>Project Manager</strong>, you are authorized to assign defects to developers, update status workflows, and remove obsolete defects.
              </p>
            )}
            {user?.role === 'Developer' && (
              <p>
                You are registered as a <strong>Developer</strong>. You currently have{' '}
                <strong style={{ color: '#2563eb' }}>{roleMetrics.assigned_bugs ?? 0} defects</strong> directly assigned to your account. You can update statuses and details on all assigned issues.
              </p>
            )}
            {user?.role === 'Tester' && (
              <p>
                You are registered as a <strong>Tester</strong>. You can report defects, test bug resolution flows, and add reproduction comments.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Security & Password Reset Documentation */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="card-header">
          <h3 className="card-title">
            <Key size={18} color="#2563eb" />
            <span>Password Security & Management</span>
          </h3>
        </div>

        <p style={{ fontSize: '0.875rem', color: '#475569', lineHeight: 1.5, marginBottom: '1rem' }}>
          Passwords in BugFlow are secured using Argon2 password hashing via <code>pwdlib</code>. To reset a forgotten password or change an existing account's credentials, use the included secure administrative CLI script:
        </p>

        <div
          style={{
            backgroundColor: '#0f172a',
            color: '#f8fafc',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.85rem',
            padding: '1rem',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            marginBottom: '1rem',
          }}
        >
          <Terminal size={18} color="#60a5fa" />
          <span>python reset_password.py</span>
        </div>

        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
          This script interactively prompts for the username and applies salted password hashes directly to PostgreSQL.
        </span>
      </div>

      {/* Sign Out Action */}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          onClick={handleLogout}
          className="btn btn-outline-danger"
          style={{ padding: '0.65rem 1.25rem' }}
        >
          <LogOut size={16} />
          <span>Sign Out of BugFlow</span>
        </button>
      </div>
    </div>
  );
};

export default ProfilePage;
