import React from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import RoleBadge from '../common/RoleBadge';
import {
  LayoutDashboard,
  Bug,
  PlusCircle,
  FolderKanban,
  Users,
  UserCheck,
  LogOut,
  ShieldCheck,
  CheckCircle,
  BarChart3,
  Layers,
  GitBranch,
  Activity,
  TrendingUp,
} from 'lucide-react';

export const Sidebar = () => {
  const { user, logout, isAdmin, isManager } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    const wasAdmin = user?.role === 'Admin';
    logout();
    navigate(wasAdmin ? '/admin' : '/login');
  };

  const isItemActive = (path) => {
    if (path === '/') {
      return location.pathname === '/';
    }
    if (path === '/issues/create') {
      return location.pathname === '/issues/create';
    }
    if (path === '/issues') {
      // Highlight "Issues List" only on /issues or /issues/:id, but NOT on /issues/create
      return (
        location.pathname === '/issues' ||
        (location.pathname.startsWith('/issues/') && location.pathname !== '/issues/create')
      );
    }
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  const navItems = [
    {
      label: 'Dashboard',
      path: '/',
      icon: <LayoutDashboard size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'Issues List',
      path: '/issues',
      icon: <Bug size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'Create Issue',
      path: '/issues/create',
      icon: <PlusCircle size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'Sprints & Board',
      path: '/sprints',
      icon: <FolderKanban size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'Projects',
      path: '/projects',
      icon: <Layers size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'Project Analytics',
      path: '/analytics',
      icon: <TrendingUp size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'GitHub Integration',
      path: '/github',
      icon: <GitBranch size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'CI/CD',
      path: '/cicd',
      icon: <Activity size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
    {
      label: 'User Management',
      path: '/users',
      icon: <Users size={19} />,
      roles: ['Admin', 'Project Manager'], // RBAC restricted
    },
    {
      label: 'Reports',
      path: '/reports',
      icon: <BarChart3 size={19} />,
      roles: ['Admin', 'Project Manager'], // RBAC restricted
    },
    {
      label: 'My Profile',
      path: '/profile',
      icon: <UserCheck size={19} />,
      roles: ['Admin', 'Project Manager', 'Developer', 'Tester'],
    },
  ];

  const filteredNavItems = navItems.filter((item) =>
    item.roles.includes(user?.role || 'Developer')
  );

  return (
    <aside
      style={{
        width: '260px',
        backgroundColor: 'var(--bg-sidebar)',
        color: 'var(--sidebar-text)',
        display: 'flex',
        flexDirection: 'column',
        borderRight: '1px solid var(--sidebar-border)',
        flexShrink: 0,
        height: '100vh',
        position: 'sticky',
        top: 0,
        transition: 'background-color 0.25s ease, border-color 0.25s ease',
      }}
    >
      {/* Brand Header */}
      <div
        style={{
          padding: '1.5rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          borderBottom: '1px solid var(--sidebar-border)',
        }}
      >
        <div
          style={{
            backgroundColor: '#2563eb',
            color: '#ffffff',
            padding: '0.5rem',
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.4)',
          }}
        >
          <Bug size={22} />
        </div>
        <div>
          <h1
            style={{
              fontSize: '1.15rem',
              fontWeight: 700,
              color: '#ffffff',
              letterSpacing: '-0.02em',
              lineHeight: 1.2,
            }}
          >
            BugFlow
          </h1>
          <span
            style={{
              fontSize: '0.7rem',
              color: '#60a5fa',
              fontWeight: 500,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            Defect Tracking System
          </span>
        </div>
      </div>

      {/* User Information Card */}
      {user && (
        <div
          style={{
            padding: '1rem 1.25rem',
            backgroundColor: 'var(--sidebar-hover)',
            borderBottom: '1px solid var(--sidebar-border)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              backgroundColor: '#3b82f6',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.95rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textTransform: 'uppercase',
            }}
          >
            {user.username?.charAt(0) || 'U'}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '0.875rem',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {user.username}
            </div>
            <div style={{ marginTop: '2px' }}>
              <RoleBadge role={user.role} />
            </div>
          </div>
        </div>
      )}

      {/* Navigation List */}
      <nav
        style={{
          flex: 1,
          padding: '1.25rem 0.75rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.35rem',
          overflowY: 'auto',
        }}
      >
        <div
          style={{
            fontSize: '0.7rem',
            fontWeight: 700,
            color: '#64748b',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            padding: '0 0.5rem 0.5rem 0.5rem',
          }}
        >
          Main Navigation
        </div>

        {filteredNavItems.map((item) => {
          const isActive = isItemActive(item.path);

          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/' || item.path === '/issues'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.65rem 0.85rem',
                borderRadius: '8px',
                color: isActive ? '#ffffff' : '#94a3b8',
                backgroundColor: isActive ? '#2563eb' : 'transparent',
                fontWeight: isActive ? 600 : 500,
                fontSize: '0.875rem',
                textDecoration: 'none',
                transition: 'all 0.15s ease',
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Backend Health & Logout */}
      <div
        style={{
          padding: '1rem',
          borderTop: '1px solid var(--sidebar-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.75rem',
            color: 'var(--sidebar-text)',
            padding: '0.25rem 0.5rem',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: '#22c55e',
                boxShadow: '0 0 6px #22c55e',
              }}
            />
            FastAPI Backend
          </span>
          <span style={{ color: 'var(--sidebar-text)', fontFamily: 'monospace' }}>Port 8000</span>
        </div>

        <button
          onClick={handleLogout}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.5rem',
            width: '100%',
            padding: '0.6rem',
            backgroundColor: 'var(--sidebar-hover)',
            color: '#f87171',
            border: '1px solid var(--sidebar-border)',
            borderRadius: '8px',
            fontWeight: 600,
            fontSize: '0.85rem',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = '#dc2626';
            e.currentTarget.style.color = '#ffffff';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--sidebar-hover)';
            e.currentTarget.style.color = '#f87171';
          }}
        >
          <LogOut size={16} />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
