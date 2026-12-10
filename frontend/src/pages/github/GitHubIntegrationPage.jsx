import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import githubService from '../../services/githubService';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  GitBranch,
  GitCommit,
  GitPullRequest,
  RefreshCw,
  ExternalLink,
  XCircle,
  Clock,
  Radio,
  AlertCircle,
  Settings,
  Activity,
  Bug,
  Lock,
  Search,
} from 'lucide-react';

export const GitHubIntegrationPage = () => {
  const { showToast } = useToast();
  const { user, isAdmin, isManager } = useAuth();
  const canManage = isAdmin || isManager;

  const [activeTab, setActiveTab] = useState('activity'); // 'activity' | 'commits' | 'pulls' | 'settings'
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState(null);
  const [activities, setActivities] = useState([]);
  const [commits, setCommits] = useState([]);
  const [pullRequests, setPullRequests] = useState([]);
  const [githubIssues, setGithubIssues] = useState([]);
  const [developerMappings, setDeveloperMappings] = useState([]);
  const [editingDevHandles, setEditingDevHandles] = useState({});
  const [savingDevId, setSavingDevId] = useState(null);
  const [issuesError, setIssuesError] = useState(null);
  const [issuesRequiresAuth, setIssuesRequiresAuth] = useState(false);
  const [issuesStateFilter, setIssuesStateFilter] = useState('all');
  const [issuesSearch, setIssuesSearch] = useState('');
  const [syncingIssues, setSyncingIssues] = useState(false);
  const [commitSearch, setCommitSearch] = useState('');
  const [prFilter, setPrFilter] = useState('all');

  // Connection form state (credentials stay exclusively in backend environment variables)
  const [repoName, setRepoName] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [savingConfig, setSavingConfig] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [statusRes, actRes, commRes, prRes, issuesRes, devsRes] = await Promise.all([
        githubService.getConnectionStatus().catch(() => null),
        githubService.getDevelopmentActivity().catch(() => []),
        githubService.getCommits().catch(() => []),
        githubService.getPullRequests().catch(() => []),
        githubService.getGitHubIssues({ state: 'all' }).catch(() => null),
        githubService.getDeveloperMappings().catch(() => []),
      ]);

      setStatus(statusRes);
      setActivities(Array.isArray(actRes) ? actRes : []);
      setCommits(Array.isArray(commRes) ? commRes : []);
      setPullRequests(Array.isArray(prRes) ? prRes : []);
      setGithubIssues(Array.isArray(issuesRes?.issues) ? issuesRes.issues : []);
      setIssuesError(issuesRes?.error || null);
      setIssuesRequiresAuth(Boolean(issuesRes?.requires_auth));
      const devList = Array.isArray(devsRes) ? devsRes : [];
      setDeveloperMappings(devList);
      const handlesMap = {};
      devList.forEach((d) => {
        handlesMap[d.id] = d.github_username || '';
      });
      setEditingDevHandles(handlesMap);

      if (statusRes) {
        setRepoName(statusRes.repo_name || '');
        setRepoUrl(statusRes.repo_url || '');
        setDefaultBranch(statusRes.default_branch || 'main');
      }
    } catch (err) {
      console.error('Failed to load GitHub integration data:', err);
      showToast('Could not load GitHub integration details', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSyncAllIssues = async () => {
    setSyncingIssues(true);
    try {
      const res = await githubService.syncAllIssuesToGitHub();
      if (res?.status === 'error' || res?.status === 'warning' || res?.error) {
        showToast(res.message || res.error || 'GitHub Issues sync requires attention.', 'warning');
      } else {
        showToast(res.message || 'All BugFlow issues synchronized with GitHub.', 'success');
      }
      await loadData();
    } catch (err) {
      showToast(err?.response?.data?.detail || err.message || 'Failed to sync issues with GitHub', 'error');
    } finally {
      setSyncingIssues(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const result = await githubService.syncRepository();
      if (result.error || result.status === 'warning') {
        showToast(result.message || result.error, 'warning');
      } else {
        showToast(result.message || 'GitHub repository synchronized successfully!', 'success');
      }
      await loadData();
    } catch (err) {
      showToast(err?.response?.data?.detail || err.message || 'Failed to sync with GitHub', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveConnection = async (e) => {
    e.preventDefault();
    if (!repoName.trim()) {
      showToast('Repository name is required', 'error');
      return;
    }
    setSavingConfig(true);
    try {
      const payload = {
        repo_name: repoName.trim(),
        repo_url: repoUrl.trim() || undefined,
        default_branch: defaultBranch.trim() || 'main',
      };
      await githubService.connectRepository(payload);
      showToast('GitHub repository connected successfully!', 'success');
      await loadData();
    } catch (err) {
      showToast(err?.response?.data?.detail || err.message || 'Failed to connect repository', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveDevMapping = async (userId) => {
    setSavingDevId(userId);
    try {
      const res = await githubService.updateDeveloperMapping(userId, editingDevHandles[userId] || '');
      showToast(res.message || 'Developer GitHub username updated!', 'success');
      await loadData();
    } catch (err) {
      showToast(err?.response?.data?.detail || err.message || 'Failed to save GitHub mapping', 'error');
    } finally {
      setSavingDevId(null);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Are you sure you want to disconnect this GitHub repository?')) {
      return;
    }
    setDisconnecting(true);
    try {
      await githubService.disconnectRepository();
      showToast('GitHub repository disconnected', 'info');
      await loadData();
    } catch (err) {
      showToast(err?.response?.data?.detail || err.message || 'Failed to disconnect repository', 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const filteredCommits = commits.filter((c) => {
    if (!commitSearch) return true;
    const q = commitSearch.toLowerCase();
    return (
      c.commit_message?.toLowerCase().includes(q) ||
      c.commit_hash?.toLowerCase().includes(q) ||
      c.author_name?.toLowerCase().includes(q) ||
      (c.bug_id && String(c.bug_id).includes(q))
    );
  });

  const filteredPRs = pullRequests.filter((pr) => {
    if (prFilter === 'all') return true;
    return pr.state?.toLowerCase() === prFilter.toLowerCase();
  });

  if (loading) {
    return <LoadingSpinner message="Loading GitHub Integration Dashboard..." />;
  }

  const webhookUrl = `${window.location.protocol}//${window.location.hostname}:8000/github/webhook`;

  return (
    <div>
      {/* Top Header */}
      <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.25rem' }}>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              GitHub Integration & Development Tracking
            </h1>
            <span className={`badge ${status?.is_connected ? 'badge-status-resolved' : 'badge-status-closed'}`} style={{ fontSize: '0.75rem' }}>
              <Radio size={12} className="live-pulse" /> {status?.is_connected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            Synchronize repository commits, pull requests, development activity, and defect references
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            onClick={handleSync}
            disabled={syncing || !status?.is_connected}
            className="btn btn-primary btn-sm"
            title="Fetch live commits & pull requests from GitHub"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
            <span>{syncing ? 'Syncing...' : 'Sync with GitHub'}</span>
          </button>
          <button
            onClick={loadData}
            className="btn btn-secondary btn-sm"
            title="Refresh local dashboard data"
          >
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
          <a
            href={status?.repo_url || 'https://github.com/Santhosh739651/Bug-Flow'}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
          >
            <ExternalLink size={15} />
            <span>Open on GitHub</span>
          </a>
        </div>
      </div>

      {/* Overview KPI Cards */}
      <div className="grid-4" style={{ marginBottom: '1.5rem' }}>
        {/* Repo Card */}
        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#0f172a', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <GitBranch size={22} />
          </div>
          <div style={{ overflow: 'hidden' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>REPOSITORY</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }} title={status?.repo_name}>
              {status?.repo_name || 'Not Connected'}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#2563eb' }}>
              Branch: <strong>{status?.default_branch || 'main'}</strong>
            </div>
          </div>
        </div>

        {/* Commits Card */}
        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <GitCommit size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>COMMITS TRACKED</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {status?.total_commits ?? commits.length}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#16a34a' }}>
              {commits.filter((c) => c.bug_id).length} linked to defects
            </div>
          </div>
        </div>

        {/* Pull Requests Card */}
        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#faf5ff', color: '#9333ea', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <GitPullRequest size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>PULL REQUESTS</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#9333ea' }}>
              {status?.total_pull_requests ?? pullRequests.length}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {pullRequests.filter((p) => p.state === 'open').length} open • {pullRequests.filter((p) => p.state === 'merged').length} merged
            </div>
          </div>
        </div>

        {/* Sync Status Card */}
        <div className="card" style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#f0fdf4', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>LAST SYNCHRONIZED</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {status?.last_synced_at ? new Date(status.last_synced_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {status?.has_token ? '✓ Token Configured' : 'Public Access Mode'}
            </div>
          </div>
        </div>
      </div>

      {/* GitHub Authentication / Configuration Guidance Banner */}
      {status?.is_connected && !status?.has_token && (
        <div
          style={{
            padding: '1rem 1.25rem',
            borderRadius: '10px',
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            marginBottom: '1.5rem',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.85rem',
          }}
        >
          <AlertCircle size={22} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ flex: 1, fontSize: '0.875rem' }}>
            <div style={{ fontWeight: 700, color: '#92400e', marginBottom: '0.25rem' }}>
              GitHub Authentication Required for Private Repository: {status.repo_name || 'Santhosh739651/Bug-Flow'}
            </div>
            <div style={{ color: '#b45309', lineHeight: 1.5, marginBottom: '0.65rem' }}>
              Your repository <strong>https://github.com/Santhosh739651/Bug-Flow</strong> is private on GitHub. To synchronize actual commits, pull requests, and branch information via the GitHub API, please configure a <strong>Personal Access Token (PAT)</strong> with the <code>repo</code> scope.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
                onClick={() => setActiveTab('settings')}
                className="btn btn-primary btn-sm"
                style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem' }}
              >
                <Settings size={13} />
                <span>Configure Token in Settings</span>
              </button>
              <a
                href="https://github.com/settings/tokens/new?scopes=repo&description=BugFlow%20Integration"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontSize: '0.75rem',
                  color: '#2563eb',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  textDecoration: 'none',
                }}
              >
                <span>Generate Token on GitHub</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Tabs Navigation */}
      <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '2px solid var(--border-color)', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
        <button
          onClick={() => setActiveTab('activity')}
          style={{
            padding: '0.65rem 1.25rem',
            fontWeight: 600,
            fontSize: '0.875rem',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'activity' ? '3px solid #2563eb' : '3px solid transparent',
            color: activeTab === 'activity' ? '#2563eb' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <Activity size={16} />
          <span>Development Activity ({activities.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('commits')}
          style={{
            padding: '0.65rem 1.25rem',
            fontWeight: 600,
            fontSize: '0.875rem',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'commits' ? '3px solid #2563eb' : '3px solid transparent',
            color: activeTab === 'commits' ? '#2563eb' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <GitCommit size={16} />
          <span>Commits & Defect Links ({commits.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('pulls')}
          style={{
            padding: '0.65rem 1.25rem',
            fontWeight: 600,
            fontSize: '0.875rem',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'pulls' ? '3px solid #2563eb' : '3px solid transparent',
            color: activeTab === 'pulls' ? '#2563eb' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <GitPullRequest size={16} />
          <span>Pull Requests ({pullRequests.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('issues')}
          style={{
            padding: '0.65rem 1.25rem',
            fontWeight: 600,
            fontSize: '0.875rem',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'issues' ? '3px solid #2563eb' : '3px solid transparent',
            color: activeTab === 'issues' ? '#2563eb' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <Bug size={16} />
          <span>GitHub Issues Sync ({githubIssues.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('developers')}
          style={{
            padding: '0.65rem 1.25rem',
            fontWeight: 600,
            fontSize: '0.875rem',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'developers' ? '3px solid #2563eb' : '3px solid transparent',
            color: activeTab === 'developers' ? '#2563eb' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <GitBranch size={16} />
          <span>Developer Mapping ({developerMappings.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          style={{
            padding: '0.65rem 1.25rem',
            fontWeight: 600,
            fontSize: '0.875rem',
            background: 'none',
            border: 'none',
            borderBottom: activeTab === 'settings' ? '3px solid #2563eb' : '3px solid transparent',
            color: activeTab === 'settings' ? '#2563eb' : 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
          }}
        >
          <Settings size={16} />
          <span>Repository & Webhook Settings</span>
        </button>
      </div>

      {/* TAB 1: DEVELOPMENT ACTIVITY FEED */}
      {activeTab === 'activity' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Recent Development Activity
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Actual development events, commits, and pull request milestones from GitHub
              </span>
            </div>
            <span className="badge badge-status-resolved">
              {activities.length} Recorded Activities
            </span>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', fontSize: '0.75rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.75rem 1rem' }}>Activity</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Developer</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Date & Time</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Reference</th>
                </tr>
              </thead>
              <tbody>
                {activities.length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                      No development activities recorded yet. Click <strong>Sync with GitHub</strong> to import repository history!
                    </td>
                  </tr>
                ) : (
                  activities.map((act) => {
                    const isCommit = act.activity_type === 'COMMIT';
                    const isPR = act.activity_type === 'PULL_REQUEST';
                    const isSync = act.activity_type === 'SYNC';
                    return (
                      <tr key={act.id} style={{ borderBottom: '1px solid var(--border-color)', fontSize: '0.85rem' }}>
                        <td style={{ padding: '0.85rem 1rem', color: 'var(--text-primary)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            {isCommit && <GitCommit size={16} color="#2563eb" />}
                            {isPR && <GitPullRequest size={16} color="#9333ea" />}
                            {isSync && <RefreshCw size={16} color="#16a34a" />}
                            <span style={{ fontWeight: 500 }}>{act.description}</span>
                          </div>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                          @{act.developer || 'Developer'}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          {act.activity_date ? new Date(act.activity_date).toLocaleString() : 'N/A'}
                        </td>
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <span
                            className={`badge ${
                              act.status === 'Merged' || act.status === 'Connected' || act.status === 'Synchronized'
                                ? 'badge-status-resolved'
                                : act.status === 'Committed' || act.status === 'Opened'
                                ? 'badge-status-progress'
                                : 'badge-status-closed'
                            }`}
                            style={{ fontSize: '0.75rem' }}
                          >
                            {act.status}
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>
                          {act.ref_url ? (
                            <a
                              href={act.ref_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                            >
                              <ExternalLink size={13} />
                              <span>View</span>
                            </a>
                          ) : (
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>Internal</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: COMMITS & CODE REFERENCES */}
      {activeTab === 'commits' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Tracked GitHub Commits & Defect Links
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Showing all commits associated with BugFlow issues or the repository
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  placeholder="Search commits or bug ID..."
                  value={commitSearch}
                  onChange={(e) => setCommitSearch(e.target.value)}
                  style={{
                    padding: '0.35rem 0.6rem 0.35rem 1.8rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    fontSize: '0.8rem',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    minWidth: '220px',
                  }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem' }}>
            {filteredCommits.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                No commits found matching search criteria.
              </div>
            ) : (
              filteredCommits.map((c) => (
                <div
                  key={c.id || c.commit_hash}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.85rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-secondary)',
                    gap: '1rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '280px' }}>
                    <span
                      style={{
                        fontFamily: 'monospace',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        padding: '0.25rem 0.5rem',
                        borderRadius: '4px',
                        backgroundColor: '#eff6ff',
                        color: '#2563eb',
                        border: '1px solid #bfdbfe',
                      }}
                    >
                      {c.commit_hash?.substring(0, 7)}
                    </span>
                    <div>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>
                        {c.commit_message}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        By <strong>{c.author_name}</strong> • {c.committed_at ? new Date(c.committed_at).toLocaleString() : 'N/A'} • Branch: <code>{c.branch || 'main'}</code>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    {c.bug_id ? (
                      <Link
                        to={`/issues/${c.bug_id}`}
                        className="badge badge-priority-high"
                        style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem' }}
                      >
                        <Bug size={13} />
                        <span>Defect #{c.bug_id}</span>
                      </Link>
                    ) : (
                      <span className="badge" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        Unlinked
                      </span>
                    )}

                    {c.commit_url && (
                      <a
                        href={c.commit_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                      >
                        <ExternalLink size={13} />
                        <span>View Commit</span>
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PULL REQUESTS */}
      {activeTab === 'pulls' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                GitHub Pull Requests
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Track pull requests, review states, branches, and defect resolution links
              </span>
            </div>

            <div style={{ display: 'flex', gap: '0.3rem' }}>
              {['all', 'open', 'merged', 'closed'].map((f) => (
                <button
                  key={f}
                  onClick={() => setPrFilter(f)}
                  className={`btn btn-sm ${prFilter === f ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ textTransform: 'capitalize', fontSize: '0.75rem' }}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem' }}>
            {filteredPRs.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                No pull requests found. Click <strong>Sync with GitHub</strong> to fetch repository PRs!
              </div>
            ) : (
              filteredPRs.map((pr) => (
                <div
                  key={pr.id || pr.pr_number}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.85rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-secondary)',
                    gap: '1rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '280px' }}>
                    <span
                      style={{
                        fontWeight: 800,
                        fontSize: '0.85rem',
                        color: pr.state === 'merged' ? '#9333ea' : pr.state === 'open' ? '#16a34a' : '#64748b',
                      }}
                    >
                      #{pr.pr_number}
                    </span>
                    <div>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>
                        {pr.title}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        Opened by <strong>{pr.author_name}</strong> • <code>{pr.source_branch}</code> &rarr; <code>{pr.target_branch}</code>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span
                      className={`badge ${
                        pr.state === 'merged'
                          ? 'badge-priority-low'
                          : pr.state === 'open'
                          ? 'badge-status-resolved'
                          : 'badge-status-closed'
                      }`}
                      style={{ fontSize: '0.75rem', textTransform: 'capitalize' }}
                    >
                      {pr.state}
                    </span>

                    {pr.bug_id && (
                      <Link
                        to={`/issues/${pr.bug_id}`}
                        className="badge badge-priority-high"
                        style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem' }}
                      >
                        <Bug size={13} />
                        <span>Defect #{pr.bug_id}</span>
                      </Link>
                    )}

                    {pr.pr_url && (
                      <a
                        href={pr.pr_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                      >
                        <ExternalLink size={13} />
                        <span>View PR</span>
                      </a>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3B: TWO-WAY GITHUB ISSUES SYNC */}
      {activeTab === 'issues' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Two-Way GitHub Issues Synchronization
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Synchronize existing and new BugFlow defects with GitHub Issues in {status?.repo_name || 'Santhosh739651/Bug-Flow'}
              </span>
            </div>

            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Search GitHub issues..."
                  value={issuesSearch}
                  onChange={(e) => setIssuesSearch(e.target.value)}
                  style={{ paddingLeft: '2rem', width: '210px', fontSize: '0.8rem' }}
                />
              </div>

              <select
                className="form-select"
                value={issuesStateFilter}
                onChange={(e) => setIssuesStateFilter(e.target.value)}
                style={{ width: '130px', fontSize: '0.8rem' }}
              >
                <option value="all">All States</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>

              <button
                className="btn btn-primary btn-sm"
                onClick={handleSyncAllIssues}
                disabled={syncingIssues}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <RefreshCw size={14} className={syncingIssues ? 'spin' : ''} />
                <span>{syncingIssues ? 'Synchronizing...' : 'Sync All BugFlow Issues'}</span>
              </button>
            </div>
          </div>

          {(issuesError || issuesRequiresAuth) && (
            <div
              style={{
                margin: '0 1.25rem 1rem',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                backgroundColor: '#fef3c7',
                border: '1px solid #fcd34d',
                color: '#92400e',
                fontSize: '0.825rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>
                {issuesRequiresAuth
                  ? 'GitHub authentication required: configure a valid Personal Access Token (repo scope) in Repository & Webhook Settings to read and write issues in Santhosh739651/Bug-Flow.'
                  : issuesError}
              </span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {githubIssues
              .filter((iss) => {
                if (issuesStateFilter !== 'all' && (iss.state || 'open').toLowerCase() !== issuesStateFilter) {
                  return false;
                }
                if (issuesSearch.trim()) {
                  const q = issuesSearch.toLowerCase();
                  return (
                    String(iss.github_issue_number).includes(q) ||
                    (iss.title || '').toLowerCase().includes(q) ||
                    (iss.description || '').toLowerCase().includes(q) ||
                    (iss.assignee || '').toLowerCase().includes(q)
                  );
                }
                return true;
              })
              .length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                <Bug size={40} style={{ opacity: 0.3, marginBottom: '0.75rem' }} />
                <p>No synchronized GitHub issues found yet.</p>
                <p style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>
                  Click <strong>Sync All BugFlow Issues</strong> to push existing BugFlow defects to GitHub Issues.
                </p>
              </div>
            ) : (
              githubIssues
                .filter((iss) => {
                  if (issuesStateFilter !== 'all' && (iss.state || 'open').toLowerCase() !== issuesStateFilter) {
                    return false;
                  }
                  if (issuesSearch.trim()) {
                    const q = issuesSearch.toLowerCase();
                    return (
                      String(iss.github_issue_number).includes(q) ||
                      (iss.title || '').toLowerCase().includes(q) ||
                      (iss.description || '').toLowerCase().includes(q) ||
                      (iss.assignee || '').toLowerCase().includes(q)
                    );
                  }
                  return true;
                })
                .map((iss) => (
                  <div
                    key={iss.github_issue_number}
                    style={{
                      padding: '1rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '1rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: '240px', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontWeight: 800,
                            fontSize: '0.85rem',
                            color: iss.state === 'closed' ? '#9333ea' : '#16a34a',
                          }}
                        >
                          #{iss.github_issue_number}
                        </span>
                        <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.925rem' }}>
                          {iss.title}
                        </span>
                        <span
                          className={`badge ${iss.state === 'closed' ? 'badge-status-closed' : 'badge-status-resolved'}`}
                          style={{ fontSize: '0.72rem', textTransform: 'capitalize' }}
                        >
                          {iss.state}
                        </span>
                      </div>

                      {iss.description && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          {iss.description.length > 220 ? `${iss.description.slice(0, 220)}...` : iss.description}
                        </div>
                      )}

                      {Array.isArray(iss.labels) && iss.labels.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                          {iss.labels.map((lbl) => (
                            <span
                              key={lbl}
                              style={{
                                fontSize: '0.7rem',
                                padding: '0.12rem 0.45rem',
                                borderRadius: '9999px',
                                backgroundColor: '#e0f2fe',
                                color: '#0369a1',
                                fontWeight: 600,
                              }}
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                      )}

                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: '0.85rem' }}>
                        <span>Assignee: <strong>{iss.assignee || 'Unassigned'}</strong></span>
                        {iss.github_created_at && (
                          <span>Created: {new Date(iss.github_created_at).toLocaleString()}</span>
                        )}
                        {iss.github_updated_at && (
                          <span>Updated: {new Date(iss.github_updated_at).toLocaleString()}</span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {iss.bug_id && (
                        <Link
                          to={`/issues/${iss.bug_id}`}
                          className="badge badge-priority-high"
                          style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.75rem' }}
                        >
                          <Bug size={13} />
                          <span>Defect #{iss.bug_id}</span>
                        </Link>
                      )}
                      {iss.github_issue_url && (
                        <a
                          href={iss.github_issue_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                        >
                          <ExternalLink size={13} />
                          <span>View Issue</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3C: DEVELOPER GITHUB USERNAME MAPPING */}
      {activeTab === 'developers' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Developer GitHub Username Mapping
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Map BugFlow developers to their GitHub accounts to display GitHub identities and assign synced GitHub issues
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {developerMappings.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                No developers found.
              </div>
            ) : (
              developerMappings.map((dev) => {
                const canEditThisDev = canManage || user?.id === dev.id;
                return (
                  <div
                    key={dev.id}
                    style={{
                      padding: '0.85rem 1rem',
                      borderRadius: '10px',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '1rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ color: 'var(--text-primary)', fontSize: '0.9rem' }}>@{dev.username}</strong>
                        <span className="badge badge-priority-low" style={{ fontSize: '0.7rem' }}>{dev.role}</span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          {dev.assigned_bugs_count} assigned bug{dev.assigned_bugs_count === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {dev.github_username ? (
                          <a
                            href={dev.github_profile_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                          >
                            <span>GitHub Identity: @{dev.github_username}</span>
                            <ExternalLink size={11} />
                          </a>
                        ) : (
                          <span>Not mapped to a GitHub username yet</span>
                        )}
                      </div>
                    </div>

                    {canEditThisDev && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <input
                          type="text"
                          className="form-input"
                          placeholder="GitHub username (e.g. Santhosh739651)"
                          value={editingDevHandles[dev.id] ?? ''}
                          onChange={(e) =>
                            setEditingDevHandles((prev) => ({ ...prev, [dev.id]: e.target.value }))
                          }
                          style={{ width: '230px', fontSize: '0.8rem' }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={savingDevId === dev.id}
                          onClick={() => handleSaveDevMapping(dev.id)}
                        >
                          {savingDevId === dev.id ? 'Saving...' : 'Save Mapping'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: REPOSITORY & WEBHOOK SETTINGS */}
      {activeTab === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Connection Form Card */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  GitHub Repository Connection Settings
                </h2>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Configure your GitHub repository and default branch (credentials are stored securely in backend environment variables)
                </span>
              </div>
              {status?.is_connected && canManage && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={disconnecting}
                  className="btn btn-secondary btn-sm"
                  style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                >
                  <XCircle size={15} />
                  <span>{disconnecting ? 'Disconnecting...' : 'Disconnect Repository'}</span>
                </button>
              )}
            </div>

            <form onSubmit={handleSaveConnection}>
              <div className="grid-2" style={{ gap: '1rem', marginBottom: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    Repository Identifier (owner/repo) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Santhosh739651/Bug-Flow"
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Enter GitHub repository full name or web URL.
                  </span>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    Default Branch
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="main or master"
                    value={defaultBranch}
                    onChange={(e) => setDefaultBranch(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                  />
                </div>
              </div>

              <div
                style={{
                  padding: '0.9rem 1rem',
                  marginBottom: '1.25rem',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  <Lock size={15} color={status?.has_token ? '#16a34a' : '#d97706'} />
                  <span>
                    Backend Credential Security Status:{' '}
                    {status?.has_token ? 'GITHUB_TOKEN Active (Server-Side Only)' : 'GITHUB_TOKEN Not Configured'}
                  </span>
                </div>
                <span style={{ color: 'var(--text-secondary)' }}>
                  For security, GitHub access tokens and webhook secrets are stored strictly in backend environment variables (<code>GITHUB_TOKEN</code>, <code>GITHUB_WEBHOOK_SECRET</code>) in your local <code>.env</code> file (ignored by Git) and are never exposed to frontend code.
                </span>
              </div>

              {canManage && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                  <button type="submit" disabled={savingConfig} className="btn btn-primary btn-sm">
                    {savingConfig ? 'Saving & Validating...' : 'Save & Connect Repository'}
                  </button>
                </div>
              )}
            </form>
          </div>

          {/* Webhook Guide Card */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Automated Real-Time GitHub Webhook Setup
                </h3>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Configure your GitHub repository to notify BugFlow on every push and pull request
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.85rem' }}>
              <div>
                <div style={{ fontWeight: 600, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
                  1. Payload URL:
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <code style={{ flex: 1, padding: '0.6rem 0.85rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', fontFamily: 'monospace', fontSize: '0.85rem' }}>
                    {webhookUrl}
                  </code>
                </div>
              </div>

              <div className="grid-3" style={{ gap: '1rem' }}>
                <div style={{ padding: '0.85rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>CONTENT TYPE</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>application/json</div>
                </div>

                <div style={{ padding: '0.85rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>WHICH EVENTS TO TRIGGER?</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#2563eb' }}>Pushes & Pull Requests</div>
                </div>

                <div style={{ padding: '0.85rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>AUTO-RESOLUTION KEYWORDS</div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#16a34a' }}>fixes #&lt;id&gt;, resolves #&lt;id&gt;</div>
                </div>
              </div>

              <div style={{ padding: '0.85rem', backgroundColor: '#eff6ff', borderRadius: '8px', border: '1px solid #bfdbfe', color: '#1e3a8a' }}>
                💡 <strong>Commit Linking Rule:</strong> When developers include defect references such as <code>Fixes #1</code> or <code>refs #4</code> in their commit messages or pull request titles, BugFlow automatically associates the commit/PR with the defect and advances the status to <em>Resolved</em>.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GitHubIntegrationPage;
