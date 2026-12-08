import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import dashboardService from '../../services/dashboardService';
import RoleBadge from '../../components/common/RoleBadge';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import {
  Users,
  Shield,
  KeyRound,
  CheckCircle2,
  XCircle,
  Info,
  UserCheck,
  Code2,
  AlertTriangle,
} from 'lucide-react';

export const UsersPage = () => {
  const { user } = useAuth();
  const [adminMetrics, setAdminMetrics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchMetrics = async () => {
      setLoading(true);
      try {
        if (user?.role === 'Admin') {
          const data = await dashboardService.getAdminDashboard();
          setAdminMetrics(data);
        } else {
          const data = await dashboardService.getManagerDashboard();
          setAdminMetrics(data);
        }
      } catch (err) {
        console.warn('Admin metrics not accessible:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchMetrics();
  }, [user]);

  if (loading) {
    return <LoadingSpinner message="Loading user management data..." />;
  }

  const roleMatrix = [
    {
      role: 'Admin',
      description: 'System Administrator with unrestricted access across all platform modules',
      permissions: {
        createIssue: true,
        editAnyIssue: true,
        deleteIssue: true,
        assignDeveloper: true,
        comment: true,
        viewStats: true,
      },
    },
    {
      role: 'Project Manager',
      description: 'Project leadership managing defect triage, team workload, and issue assignments',
      permissions: {
        createIssue: true,
        editAnyIssue: true,
        deleteIssue: true,
        assignDeveloper: true,
        comment: true,
        viewStats: true,
      },
    },
    {
      role: 'Developer',
      description: 'Engineering team member responsible for debugging, fixing, and updating assigned defects',
      permissions: {
        createIssue: true,
        editAnyIssue: false, // only assigned
        deleteIssue: false,
        assignDeveloper: false,
        comment: true,
        viewStats: false,
      },
    },
    {
      role: 'Tester',
      description: 'Quality Assurance specialist reporting defects and validating bug fixes',
      permissions: {
        createIssue: true,
        editAnyIssue: false,
        deleteIssue: false,
        assignDeveloper: false,
        comment: true,
        viewStats: false,
      },
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
          User & Role Access Management
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
          Role-Based Access Control (RBAC) rules enforced by FastAPI backend
        </p>
      </div>

      {/* Admin Metrics Card */}
      {adminMetrics && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div className="card-header">
            <h3 className="card-title">
              <Users size={18} color="#2563eb" />
              <span>Registered User Statistics (Live Backend)</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Endpoint: <code>/admin/dashboard</code>
            </span>
          </div>

          <div className="grid-3">
            <div style={{ padding: '1.25rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                Total Registered Users
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.25rem 0' }}>
                {adminMetrics.total_users ?? '7+'}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#2563eb' }}>Managed in PostgreSQL</span>
            </div>

            <div style={{ padding: '1.25rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                Total System Defects
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.25rem 0' }}>
                {adminMetrics.total_bugs ?? 0}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#10b981' }}>Active defect repository</span>
            </div>

            <div style={{ padding: '1.25rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                Total Comments & Notes
              </div>
              <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.25rem 0' }}>
                {adminMetrics.total_comments ?? 0}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#8b5cf6' }}>Audit collaboration records</span>
            </div>
          </div>
        </div>
      )}

      {/* Backend API Documentation Notice */}
      <div
        className="card"
        style={{
          borderLeft: '4px solid #f59e0b',
          backgroundColor: '#fffbeb',
          marginBottom: '1.5rem',
          padding: '1.25rem 1.5rem',
        }}
      >
        <div style={{ display: 'flex', gap: '0.85rem' }}>
          <Info size={22} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#92400e', marginBottom: '0.25rem' }}>
              Backend API Status: User Directory Endpoints
            </h3>
            <p style={{ fontSize: '0.875rem', color: '#78350f', lineHeight: 1.5 }}>
              The existing FastAPI backend provides user authentication (<code>/auth/login</code>), user registration (<code>/auth/register</code>), and total user statistics (<code>/admin/dashboard</code>). An individual user management REST collection (e.g. <code>GET /users</code> or <code>DELETE /users/:id</code>) is not implemented in the current backend API code. Passwords can be reset using the backend CLI script <code>reset_password.py</code>.
            </p>
          </div>
        </div>
      </div>

      {/* RBAC Permission Matrix */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="card-header">
          <h3 className="card-title">
            <Shield size={18} color="#2563eb" />
            <span>Role-Based Access Control (RBAC) Matrix</span>
          </h3>
        </div>

        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: '160px' }}>Role</th>
                <th>Role Description</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Create Issue</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Edit All</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Delete Issue</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Assign Dev</th>
                <th style={{ textAlign: 'center', width: '100px' }}>Comment</th>
              </tr>
            </thead>
            <tbody>
              {roleMatrix.map((item) => (
                <tr key={item.role}>
                  <td>
                    <RoleBadge role={item.role} />
                  </td>
                  <td style={{ color: '#475569', fontSize: '0.85rem' }}>
                    {item.description}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {item.permissions.createIssue ? (
                      <CheckCircle2 size={18} color="#16a34a" style={{ display: 'inline' }} />
                    ) : (
                      <XCircle size={18} color="#dc2626" style={{ display: 'inline' }} />
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {item.permissions.editAnyIssue ? (
                      <CheckCircle2 size={18} color="#16a34a" style={{ display: 'inline' }} />
                    ) : (
                      <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Assigned only</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {item.permissions.deleteIssue ? (
                      <CheckCircle2 size={18} color="#16a34a" style={{ display: 'inline' }} />
                    ) : (
                      <XCircle size={18} color="#dc2626" style={{ display: 'inline' }} />
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {item.permissions.assignDeveloper ? (
                      <CheckCircle2 size={18} color="#16a34a" style={{ display: 'inline' }} />
                    ) : (
                      <XCircle size={18} color="#dc2626" style={{ display: 'inline' }} />
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    {item.permissions.comment ? (
                      <CheckCircle2 size={18} color="#16a34a" style={{ display: 'inline' }} />
                    ) : (
                      <XCircle size={18} color="#dc2626" style={{ display: 'inline' }} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Available Developer Accounts for Bug Assignment Reference */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            <UserCheck size={18} color="#2563eb" />
            <span>Eligible Assignees (Developer Accounts in Database)</span>
          </h3>
        </div>

        <p style={{ fontSize: '0.875rem', color: '#475569', marginBottom: '1rem' }}>
          When assigning defects, use the numeric User ID of eligible developers:
        </p>

        <div className="grid-3">
          <div style={{ padding: '0.85rem 1rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontWeight: 700, color: '#0f172a' }}>bugflow_student</div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>User ID: <strong>#3</strong> • Role: Developer</div>
          </div>
          <div style={{ padding: '0.85rem 1rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontWeight: 700, color: '#0f172a' }}>bugflow_test2</div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>User ID: <strong>#5</strong> • Role: Developer</div>
          </div>
          <div style={{ padding: '0.85rem 1rem', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontWeight: 700, color: '#0f172a' }}>developer_test</div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>User ID: <strong>#7</strong> • Role: Developer</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UsersPage;
