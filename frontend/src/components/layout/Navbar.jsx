import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Plus, Bell } from 'lucide-react';
import ThemeToggle from '../common/ThemeToggle';

export const Navbar = () => {
  const { user } = useAuth();
  const location = useLocation();

  const getPageTitle = (pathname) => {
    if (pathname === '/') return 'System Dashboard';
    if (pathname.startsWith('/issues/create')) return 'Report New Issue';
    if (pathname.startsWith('/issues/') && pathname.includes('/edit')) return 'Edit Issue';
    if (pathname.startsWith('/issues/')) return 'Issue Details';
    if (pathname.startsWith('/issues')) return 'Defect Management';
    if (pathname.startsWith('/sprints')) return 'Sprint Planning & Kanban';
    if (pathname.startsWith('/projects')) return 'Project Workspace';
    if (pathname.startsWith('/github')) return 'GitHub Integration';
    if (pathname.startsWith('/cicd')) return 'CI/CD Integration';
    if (pathname.startsWith('/users')) return 'User & Role Management';
    if (pathname.startsWith('/reports')) return 'Reports & Analytics';
    if (pathname.startsWith('/profile')) return 'User Profile';
    return 'BugFlow Defect Tracker';
  };

  return (
    <header
      style={{
        height: '64px',
        backgroundColor: 'var(--bg-header)',
        borderBottom: '1px solid var(--border-color)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 2rem',
        position: 'sticky',
        top: 0,
        zIndex: 100,
        transition: 'background-color 0.25s ease, border-color 0.25s ease',
      }}
    >
      <div>
        <h2 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          {getPageTitle(location.pathname)}
        </h2>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
        <Link to="/issues/create" className="btn btn-primary btn-sm">
          <Plus size={16} />
          <span>New Issue</span>
        </Link>

        {/* Notification Bell Icon */}
        <button
          type="button"
          aria-label="Notifications"
          title="Notifications"
          style={{
            position: 'relative',
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--text-primary)';
            e.currentTarget.style.borderColor = 'var(--accent-color)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--text-secondary)';
            e.currentTarget.style.borderColor = 'var(--border-color)';
          }}
        >
          <Bell size={17} />
          <span
            style={{
              position: 'absolute',
              top: '6px',
              right: '6px',
              width: '7px',
              height: '7px',
              backgroundColor: '#ef4444',
              borderRadius: '50%',
            }}
          />
        </button>

        {/* Dark Mode / Light Mode Toggle Button */}
        <ThemeToggle />

        <div
          style={{
            height: '24px',
            width: '1px',
            backgroundColor: 'var(--border-color)',
          }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '50%',
              backgroundColor: 'var(--primary-light)',
              border: '1px solid var(--primary-border)',
              color: 'var(--primary)',
              fontWeight: 700,
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {user?.username?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {user?.username}
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
              {user?.role}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
