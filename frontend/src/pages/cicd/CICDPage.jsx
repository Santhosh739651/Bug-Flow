import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from 'chart.js';
import { Doughnut } from 'react-chartjs-2';
import cicdService from '../../services/cicdService';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  GitBranch,
  GitCommit,
  GitPullRequest,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  AlertCircle,
  Bell,
  Play,
  Rocket,
  Hammer,
  FlaskConical,
  ArrowRight,
  Activity,
  Ban,
  Bug,
  ShieldAlert,
} from 'lucide-react';

ChartJS.register(ArcElement, Tooltip, Legend);

const formatDuration = (seconds) => {
  if (!seconds || seconds <= 0) return '—';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s`;
};

const getStageColors = (status) => {
  switch (status) {
    case 'success':
      return {
        bg: '#ecfdf5',
        border: '#10b981',
        text: '#047857',
        iconBg: '#10b981',
        badgeBg: '#d1fae5',
        label: 'Success',
      };
    case 'failed':
      return {
        bg: '#fef2f2',
        border: '#ef4444',
        text: '#b91c1c',
        iconBg: '#ef4444',
        badgeBg: '#fee2e2',
        label: 'Failed',
      };
    case 'running':
      return {
        bg: '#eff6ff',
        border: '#2563eb',
        text: '#1d4ed8',
        iconBg: '#2563eb',
        badgeBg: '#dbeafe',
        label: 'Running',
      };
    case 'cancelled':
      return {
        bg: '#fffbeb',
        border: '#f59e0b',
        text: '#b45309',
        iconBg: '#f59e0b',
        badgeBg: '#fef3c7',
        label: 'Cancelled',
      };
    case 'not_configured':
    case 'skipped':
      return {
        bg: 'var(--bg-secondary)',
        border: 'var(--border-color)',
        text: 'var(--text-secondary)',
        iconBg: '#64748b',
        badgeBg: '#e2e8f0',
        label: 'Not Configured',
      };
    default:
      return {
        bg: 'var(--bg-secondary)',
        border: 'var(--border-color)',
        text: 'var(--text-secondary)',
        iconBg: '#94a3b8',
        badgeBg: '#f1f5f9',
        label: 'Pending',
      };
  }
};

export const CICDPage = () => {
  const { user, isAdmin, isManager } = useAuth();
  const { showToast } = useToast();
  const canTrigger = isAdmin || isManager;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [runningTests, setRunningTests] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [selectedRepo, setSelectedRepo] = useState('Santhosh739651/Bug-Flow');
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [repoInfo, setRepoInfo] = useState(null);
  const [latestWorkflow, setLatestWorkflow] = useState(null);
  const [workflowRuns, setWorkflowRuns] = useState([]);
  const [testResults, setTestResults] = useState(null);
  const [commits, setCommits] = useState([]);
  const [pullRequests, setPullRequests] = useState([]);
  const [relatedIssues, setRelatedIssues] = useState([]);

  const loadDashboard = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    try {
      const [repoRes, latestRes, runsRes, testRes, commitsRes, prsRes, issuesRes] = await Promise.all([
        cicdService.getRepositoryInfo().catch(() => null),
        cicdService.getLatestWorkflowStatus().catch(() => null),
        cicdService.getWorkflowRuns({ limit: 10 }).catch(() => ({ runs: [] })),
        cicdService.getTestResults().catch(() => null),
        cicdService.getCommits({ limit: 8 }).catch(() => ({ commits: [] })),
        cicdService.getPullRequests({ limit: 8 }).catch(() => ({ pull_requests: [] })),
        cicdService.getRelatedIssues().catch(() => []),
      ]);

      setRepoInfo(repoRes);
      if (repoRes?.repo_name) {
        setSelectedRepo(repoRes.repo_name);
      }
      setLatestWorkflow(latestRes);
      setWorkflowRuns(Array.isArray(runsRes?.runs) ? runsRes.runs : []);
      setTestResults(testRes);
      setCommits(Array.isArray(commitsRes?.commits) ? commitsRes.commits : []);
      setPullRequests(Array.isArray(prsRes?.pull_requests) ? prsRes.pull_requests : []);
      setRelatedIssues(Array.isArray(issuesRes) ? issuesRes : []);
    } catch (err) {
      if (!isSilent) {
        showToast(err.message || 'Failed to load CI/CD dashboard data.', 'error');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadDashboard(true);
  }, [loadDashboard]);

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => {
      loadDashboard(true);
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadDashboard]);

  const handleRunTestSuite = async () => {
    setRunningTests(true);
    try {
      const res = await cicdService.runAutomatedTestSuite();
      setTestResults(res);
      if (res.failed_tests === 0) {
        showToast(`All ${res.passed_tests}/${res.total_tests} automated tests passed!`, 'success');
      } else {
        showToast(`${res.failed_tests} of ${res.total_tests} tests failed.`, 'error');
      }
      await loadDashboard(true);
    } catch (err) {
      showToast(err.message || 'Failed to execute automated test suite.', 'error');
    } finally {
      setRunningTests(false);
    }
  };

  const handleDispatchWorkflow = async () => {
    setDispatching(true);
    try {
      const res = await cicdService.dispatchWorkflow({
        workflow_file: 'bugflow-ci-cd.yml',
        branch: repoInfo?.default_branch || 'main',
      });
      showToast(res.message || 'GitHub Actions workflow triggered!', 'success');
      setTimeout(() => loadDashboard(true), 2500);
    } catch (err) {
      showToast(err.message || 'Unable to trigger GitHub Actions workflow.', 'error');
    } finally {
      setDispatching(false);
    }
  };

  if (loading) {
    return <LoadingSpinner fullPage message="Loading GitHub Actions CI/CD Pipeline..." />;
  }

  const latestRun = latestWorkflow?.latest_run || null;
  const wfStatus = latestWorkflow?.workflow_status || 'no_runs';
  const defaultStages = [
    {
      key: 'code_push',
      stage_number: 1,
      title: 'Code Push',
      status: commits[0] ? 'success' : 'pending',
      commit_sha: commits[0]?.commit_hash || '',
      commit_time: commits[0]?.committed_at || null,
      details: commits[0] ? `Latest push by ${commits[0].author_name}` : 'Awaiting GitHub push',
    },
    {
      key: 'build_test',
      stage_number: 2,
      title: 'Build & Test',
      status: 'pending',
      details: 'Awaiting GitHub Actions run',
    },
    {
      key: 'tests_passed',
      stage_number: 3,
      title: 'Tests Passed',
      status: testResults?.has_results
        ? testResults.failed_tests === 0
          ? 'success'
          : 'failed'
        : 'pending',
      passed_count: testResults?.has_results ? testResults.passed_tests : null,
      failed_count: testResults?.has_results ? testResults.failed_tests : null,
      details: testResults?.has_results
        ? `${testResults.passed_tests} passed, ${testResults.failed_tests} failed`
        : 'Awaiting automated test run',
    },
    {
      key: 'deployment',
      stage_number: 4,
      title: 'Deployment',
      status: 'not_configured',
      details: 'Deployment environment not configured',
    },
  ];
  const stages = latestWorkflow?.stages?.length === 4 ? latestWorkflow.stages : defaultStages;

  // Compute Doughnut data for Test Results
  const hasTestResults = Boolean(testResults?.has_results);
  const passedCount = hasTestResults ? testResults.passed_tests : 0;
  const failedCount = hasTestResults ? testResults.failed_tests : 0;
  const pendingCount = hasTestResults ? 0 : (testResults?.total_tests || 5);
  const passPercent = hasTestResults ? testResults.pass_percentage : 0;

  const chartData = {
    labels: hasTestResults ? ['Passed', 'Failed'] : ['Pending'],
    datasets: [
      {
        data: hasTestResults ? [passedCount, failedCount] : [pendingCount],
        backgroundColor: hasTestResults ? ['#10b981', '#ef4444'] : ['#cbd5e1'],
        borderWidth: 0,
      },
    ],
  };

  const chartOptions = {
    cutout: '74%',
    plugins: {
      legend: { display: false },
      tooltip: { enabled: true },
    },
    maintainAspectRatio: true,
  };

  const renderBanner = () => {
    if (wfStatus === 'success') {
      return {
        bg: '#ecfdf5',
        border: '#6ee7b7',
        color: '#065f46',
        icon: <CheckCircle2 size={22} color="#10b981" />,
        title: 'Workflow completed successfully.',
        subtitle: latestRun?.triggered_at
          ? `Triggered on ${new Date(latestRun.triggered_at).toLocaleString()} • Run #${latestRun.run_number || latestRun.github_run_id}`
          : 'Latest GitHub Actions execution passed.',
      };
    }
    if (wfStatus === 'failed') {
      return {
        bg: '#fef2f2',
        border: '#fca5a5',
        color: '#991b1b',
        icon: <XCircle size={22} color="#ef4444" />,
        title: 'Workflow failed.',
        subtitle: latestRun?.triggered_at
          ? `Triggered on ${new Date(latestRun.triggered_at).toLocaleString()} • Check failed job steps on GitHub Actions`
          : 'The latest GitHub Actions run reported a failure.',
      };
    }
    if (wfStatus === 'running') {
      return {
        bg: '#eff6ff',
        border: '#93c5fd',
        color: '#1e40af',
        icon: <RefreshCw size={22} color="#2563eb" className="animate-spin" />,
        title: 'Workflow running.',
        subtitle: latestRun?.triggered_at
          ? `Started on ${new Date(latestRun.triggered_at).toLocaleString()} • Executing pipeline steps`
          : 'GitHub Actions workflow is currently executing.',
      };
    }
    if (wfStatus === 'cancelled') {
      return {
        bg: '#fffbeb',
        border: '#fcd34d',
        color: '#92400e',
        icon: <Ban size={22} color="#d97706" />,
        title: 'Workflow cancelled.',
        subtitle: latestRun?.triggered_at
          ? `Triggered on ${new Date(latestRun.triggered_at).toLocaleString()} • Execution was cancelled`
          : 'The workflow run was cancelled.',
      };
    }
    return {
      bg: '#fffbeb',
      border: '#fde68a',
      color: '#92400e',
      icon: <ShieldAlert size={22} color="#d97706" />,
      title: latestWorkflow?.requires_auth
        ? 'GitHub Authentication Required to Retrieve Private Actions Runs'
        : 'No GitHub Actions Workflow Runs Recorded Yet',
      subtitle:
        latestWorkflow?.error ||
        'Configure a GitHub PAT with repo & workflow permissions and push .github/workflows/bugflow-ci-cd.yml to trigger CI/CD.',
    };
  };

  const banner = renderBanner();

  const renderStageIcon = (key, color = '#ffffff') => {
    if (key === 'code_push') return <GitCommit size={20} color={color} />;
    if (key === 'build_test') return <Hammer size={20} color={color} />;
    if (key === 'tests_passed') return <FlaskConical size={20} color={color} />;
    return <Rocket size={20} color={color} />;
  };

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto' }}>
      {/* Top CI/CD Header Bar */}
      <div
        className="card"
        style={{
          marginBottom: '1.25rem',
          padding: '1.15rem 1.35rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.55rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Activity size={24} color="#2563eb" />
            <span>CI/CD Integration</span>
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', margin: '0.2rem 0 0 0' }}>
            Automated Testing &amp; Deployment Pipeline
          </p>
        </div>

        {/* Repository Selector, Controls, Notifications & User Profile */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {/* Connected GitHub Repository Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', backgroundColor: 'var(--bg-secondary)', padding: '0.35rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
            <GitBranch size={15} color="#2563eb" />
            <select
              aria-label="Connected GitHub Repository"
              value={selectedRepo}
              onChange={(e) => setSelectedRepo(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.825rem',
                fontWeight: 600,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {(repoInfo?.repositories?.length ? repoInfo.repositories : [{ repo_name: 'Santhosh739651/Bug-Flow', default_branch: 'main' }]).map((repo) => (
                <option key={repo.repo_name} value={repo.repo_name}>
                  {repo.repo_name} ({repo.default_branch || 'main'})
                </option>
              ))}
            </select>
          </div>

          <a
            href={repoInfo?.repo_url || `https://github.com/${selectedRepo}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
          >
            <ExternalLink size={14} />
            <span>View Repository on GitHub</span>
          </a>

          {canTrigger && (
            <button
              type="button"
              onClick={handleDispatchWorkflow}
              disabled={dispatching}
              className="btn btn-primary btn-sm"
              title="Trigger bugflow-ci-cd.yml on GitHub Actions"
            >
              <Play size={14} />
              <span>{dispatching ? 'Triggering...' : 'Run GitHub Pipeline'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => loadDashboard(false)}
            disabled={refreshing}
            className="btn btn-secondary btn-sm"
            title="Refresh live GitHub Actions status"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            <span>Auto-Refresh</span>
          </label>

          {/* Notification Bell with Popover */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label="CI/CD Notifications"
              onClick={() => setShowNotifications((prev) => !prev)}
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
                color: 'var(--text-primary)',
                cursor: 'pointer',
              }}
            >
              <Bell size={16} />
              {(relatedIssues.length > 0 || latestRun) && (
                <span
                  style={{
                    position: 'absolute',
                    top: '6px',
                    right: '6px',
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    backgroundColor: wfStatus === 'failed' ? '#ef4444' : '#2563eb',
                  }}
                />
              )}
            </button>

            {showNotifications && (
              <div
                className="card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: '44px',
                  width: '300px',
                  zIndex: 50,
                  padding: '0.85rem',
                  boxShadow: 'var(--shadow-lg)',
                }}
              >
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.4rem' }}>
                  CI/CD Pipeline Notifications
                </div>
                {latestRun ? (
                  <div style={{ fontSize: '0.775rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                    Latest Run #{latestRun.run_number || latestRun.github_run_id}:{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>{latestRun.conclusion || latestRun.status}</strong>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.775rem', color: 'var(--text-secondary)' }}>
                    {latestWorkflow?.requires_auth
                      ? 'Configure GitHub PAT in GitHub Integration to stream Actions notifications.'
                      : 'No workflow runs received yet.'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Logged-in User Profile Pill */}
          {user && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.3rem 0.65rem',
                borderRadius: '999px',
                backgroundColor: '#eff6ff',
                border: '1px solid #bfdbfe',
              }}
            >
              <div
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '50%',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textTransform: 'uppercase',
                }}
              >
                {user.username?.charAt(0) || 'U'}
              </div>
              <div style={{ lineHeight: 1.15 }}>
                <div style={{ fontSize: '0.775rem', fontWeight: 700, color: '#0f172a' }}>{user.username}</div>
                <div style={{ fontSize: '0.65rem', color: '#2563eb', fontWeight: 600 }}>{user.role}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. GitHub Actions Workflow Status Banner */}
      <div
        style={{
          padding: '1rem 1.25rem',
          borderRadius: '12px',
          backgroundColor: banner.bg,
          border: `1px solid ${banner.border}`,
          color: banner.color,
          marginBottom: '1.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.85rem',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flex: 1 }}>
          <div style={{ flexShrink: 0 }}>{banner.icon}</div>
          <div>
            <div style={{ fontSize: '1rem', fontWeight: 700 }}>{banner.title}</div>
            <div style={{ fontSize: '0.825rem', opacity: 0.9, marginTop: '0.15rem' }}>{banner.subtitle}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          {latestWorkflow?.requires_auth && (
            <Link to="/github" className="btn btn-primary btn-sm">
              Configure GitHub Token →
            </Link>
          )}
          {latestRun?.html_url && (
            <a
              href={latestRun.html_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} />
              <span>View Workflow Run</span>
            </a>
          )}
        </div>
      </div>

      {/* 3. Horizontal CI/CD Pipeline Visualization (4 Stages) */}
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div className="card-header">
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              CI/CD Pipeline Stages
            </h2>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Real-time execution stages synchronized from GitHub Actions ({selectedRepo})
            </span>
          </div>
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#2563eb' }}>
            Branch: {latestWorkflow?.branch || repoInfo?.default_branch || 'main'}
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'stretch',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          {stages.map((stage, idx) => {
            const palette = getStageColors(stage.status);
            return (
              <React.Fragment key={stage.key}>
                <div
                  style={{
                    flex: '1 1 200px',
                    padding: '1rem',
                    borderRadius: '12px',
                    backgroundColor: palette.bg,
                    border: `2px solid ${palette.border}`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.65rem',
                    minWidth: '190px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '10px',
                        backgroundColor: palette.iconBg,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {renderStageIcon(stage.key, '#ffffff')}
                    </div>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '0.2rem 0.55rem',
                        borderRadius: '999px',
                        backgroundColor: palette.badgeBg,
                        color: palette.text,
                        textTransform: 'uppercase',
                      }}
                    >
                      {palette.label}
                    </span>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                      Stage {stage.stage_number}
                    </div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {stage.title}
                    </div>
                    <div style={{ fontSize: '0.775rem', color: palette.text, marginTop: '0.25rem', fontWeight: 500 }}>
                      {stage.details}
                    </div>
                  </div>

                  {/* Stage-specific metadata */}
                  <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', borderTop: '1px solid rgba(0,0,0,0.06)', paddingTop: '0.45rem' }}>
                    {stage.key === 'code_push' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                        <span>
                          Commit:{' '}
                          <code style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                            {stage.commit_sha ? stage.commit_sha.substring(0, 7) : '—'}
                          </code>
                        </span>
                        <span>
                          Time: {stage.commit_time ? new Date(stage.commit_time).toLocaleString() : '—'}
                        </span>
                      </div>
                    )}
                    {stage.key === 'build_test' && (
                      <span>
                        {stage.completed_at ? `Updated ${new Date(stage.completed_at).toLocaleTimeString()}` : 'Build & Validation'}
                      </span>
                    )}
                    {stage.key === 'tests_passed' && (
                      <span>
                        Passed: <strong>{stage.passed_count ?? '—'}</strong> • Failed: <strong>{stage.failed_count ?? '—'}</strong>
                      </span>
                    )}
                    {stage.key === 'deployment' && (
                      <span>
                        {stage.deployed_at ? `Deployed ${new Date(stage.deployed_at).toLocaleString()}` : 'Awaiting environment setup'}
                      </span>
                    )}
                  </div>
                </div>

                {idx < stages.length - 1 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#2563eb',
                      padding: '0 0.1rem',
                    }}
                  >
                    <ArrowRight size={22} />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* 4 & 5. Workflow Details Card + Test Results Dashboard */}
      <div className="grid-2" style={{ gap: '1.5rem', marginBottom: '1.5rem', alignItems: 'stretch' }}>
        {/* Workflow Details Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div className="card-header">
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Workflow Details
                </h2>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Latest GitHub Actions execution metadata
                </span>
              </div>
              {latestRun?.html_url && (
                <a
                  href={latestRun.html_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  <ExternalLink size={14} />
                  <span>View on GitHub</span>
                </a>
              )}
            </div>

            {!latestRun ? (
              <div
                style={{
                  padding: '2rem 1rem',
                  textAlign: 'center',
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '10px',
                  border: '1px dashed var(--border-color)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                }}
              >
                <AlertCircle size={28} color="#94a3b8" style={{ margin: '0 auto 0.5rem' }} />
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                  No GitHub Actions Run Data Available
                </div>
                <div>
                  {latestWorkflow?.requires_auth
                    ? 'Add a GitHub Personal Access Token (PAT) in GitHub Integration Settings to read private repository runs.'
                    : 'Push .github/workflows/bugflow-ci-cd.yml to Santhosh739651/Bug-Flow to start tracking real runs.'}
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Workflow Name
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.2rem' }}>
                    {latestRun.workflow_name || 'BugFlow CI/CD Pipeline'}
                  </div>
                </div>

                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Run ID
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#2563eb', fontFamily: 'monospace', marginTop: '0.2rem' }}>
                    #{latestRun.github_run_id} (Run #{latestRun.run_number || '—'})
                  </div>
                </div>

                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Branch
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <GitBranch size={14} color="#2563eb" />
                    <span>{latestRun.branch}</span>
                  </div>
                </div>

                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Commit SHA
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-primary)', marginTop: '0.2rem' }}>
                    {latestRun.commit_sha ? latestRun.commit_sha.substring(0, 7) : '—'}
                  </div>
                </div>

                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px', gridColumn: '1 / -1' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Commit Message
                  </div>
                  <div style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.2rem', wordBreak: 'break-word' }}>
                    {latestRun.commit_message || '—'}
                  </div>
                </div>

                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Workflow Duration
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Clock size={14} color="#64748b" />
                    <span>{formatDuration(latestRun.duration_seconds)}</span>
                  </div>
                </div>

                <div style={{ padding: '0.75rem', backgroundColor: 'var(--bg-secondary)', borderRadius: '8px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Workflow Status
                  </div>
                  <div style={{ marginTop: '0.25rem' }}>
                    {(() => {
                      const palette = getStageColors(wfStatus);
                      return (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.6rem',
                            borderRadius: '999px',
                            backgroundColor: palette.badgeBg,
                            color: palette.text,
                            textTransform: 'uppercase',
                          }}
                        >
                          {latestRun.conclusion || latestRun.status}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Test Results Dashboard Card */}
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Test Results
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                {hasTestResults
                  ? `Last executed ${new Date(testResults.executed_at).toLocaleString()}`
                  : 'Run automated verification suite to measure real test pass rate'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleRunTestSuite}
              disabled={runningTests}
              className="btn btn-primary btn-sm"
            >
              <FlaskConical size={14} />
              <span>{runningTests ? 'Running Tests...' : 'Run Automated Tests'}</span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
            {/* Circular Percentage Chart */}
            <div style={{ position: 'relative', width: '136px', height: '136px', flexShrink: 0, margin: '0 auto' }}>
              <Doughnut data={chartData} options={chartOptions} />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                }}
              >
                <span style={{ fontSize: '1.45rem', fontWeight: 800, color: hasTestResults ? (failedCount === 0 ? '#10b981' : '#ef4444') : 'var(--text-secondary)' }}>
                  {passPercent}%
                </span>
                <span style={{ fontSize: '0.675rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {hasTestResults ? `${passedCount}/${testResults.total_tests} Passed` : 'Not Run'}
                </span>
              </div>
            </div>

            {/* 5 Test Categories List */}
            <div style={{ flex: 1, minWidth: '240px', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {(testResults?.tests || []).map((t) => {
                const isPass = t.status === 'passed';
                const isFail = t.status === 'failed';
                return (
                  <div
                    key={t.name}
                    style={{
                      padding: '0.5rem 0.75rem',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {t.name}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '300px' }} title={t.details}>
                        {t.details}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                      {t.duration_ms > 0 && (
                        <span style={{ fontSize: '0.675rem', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                          {t.duration_ms}ms
                        </span>
                      )}
                      <span
                        style={{
                          padding: '0.15rem 0.5rem',
                          borderRadius: '999px',
                          fontSize: '0.675rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          backgroundColor: isPass ? '#d1fae5' : isFail ? '#fee2e2' : '#e2e8f0',
                          color: isPass ? '#047857' : isFail ? '#b91c1c' : '#475569',
                        }}
                      >
                        {t.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {hasTestResults && (
            <div
              style={{
                padding: '0.65rem 0.9rem',
                borderRadius: '8px',
                backgroundColor: failedCount === 0 ? '#ecfdf5' : '#fef2f2',
                border: `1px solid ${failedCount === 0 ? '#6ee7b7' : '#fca5a5'}`,
                color: failedCount === 0 ? '#065f46' : '#991b1b',
                fontSize: '0.8rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              {failedCount === 0 ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
              <span>
                {failedCount === 0
                  ? `All ${testResults.total_tests} automated verification tests passed (${passPercent}%).`
                  : `${failedCount} automated verification test(s) failed. Inspect details above.`}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Workflow Execution History + Recent Commits & PRs */}
      <div className="grid-2" style={{ gap: '1.5rem', marginBottom: '1.5rem' }}>
        {/* Workflow Execution History */}
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Workflow Execution History
            </h2>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {workflowRuns.length} run(s)
            </span>
          </div>

          {workflowRuns.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.825rem' }}>
              No GitHub Actions workflow runs retrieved yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {workflowRuns.slice(0, 6).map((r) => {
                const st = r.status === 'in_progress' || r.status === 'queued' ? 'running' : r.conclusion || 'pending';
                const palette = getStageColors(st);
                return (
                  <div
                    key={r.github_run_id}
                    style={{
                      padding: '0.65rem 0.85rem',
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {r.workflow_name} <span style={{ color: '#2563eb' }}>#{r.run_number || r.github_run_id}</span>
                      </div>
                      <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)' }}>
                        {r.branch} • {r.commit_sha?.substring(0, 7)} • {r.triggered_at ? new Date(r.triggered_at).toLocaleString() : '—'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span
                        style={{
                          padding: '0.15rem 0.45rem',
                          borderRadius: '999px',
                          fontSize: '0.675rem',
                          fontWeight: 700,
                          backgroundColor: palette.badgeBg,
                          color: palette.text,
                          textTransform: 'uppercase',
                        }}
                      >
                        {r.conclusion || r.status}
                      </span>
                      {r.html_url && (
                        <a href={r.html_url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ padding: '0.2rem 0.4rem' }}>
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Repository Commits & Pull Requests */}
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Recent Repository Commits &amp; PRs
            </h2>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              {commits.length} commits • {pullRequests.length} PRs
            </span>
          </div>

          {commits.length === 0 && pullRequests.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.825rem' }}>
              No live commits or pull requests available yet. Verify repository access in{' '}
              <Link to="/github" style={{ color: '#2563eb', fontWeight: 600 }}>GitHub Integration</Link>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {commits.slice(0, 4).map((c) => (
                <div
                  key={c.commit_hash}
                  style={{
                    padding: '0.6rem 0.85rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '340px' }}>
                      <code style={{ fontFamily: 'monospace', color: '#2563eb', marginRight: '0.4rem' }}>{c.commit_hash.substring(0, 7)}</code>
                      {c.commit_message}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                      By {c.author_name} • {c.committed_at ? new Date(c.committed_at).toLocaleDateString() : '—'}
                    </div>
                  </div>
                  {c.commit_url && (
                    <a href={c.commit_url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm" style={{ padding: '0.2rem 0.4rem' }}>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              ))}
              {pullRequests.slice(0, 2).map((pr) => (
                <div
                  key={pr.pr_number}
                  style={{
                    padding: '0.6rem 0.85rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <GitPullRequest size={14} color="#8b5cf6" />
                    <span style={{ fontSize: '0.825rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      #{pr.pr_number} {pr.title}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.675rem', fontWeight: 700, textTransform: 'uppercase', color: '#7e22ce' }}>
                    {pr.state}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 6. Related Issue Update Section */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Bug size={18} color="#2563eb" />
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Related Issue Update
              </h2>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                BugFlow defects associated with GitHub commits, pull requests, and workflow runs
              </span>
            </div>
          </div>
          <Link to="/issues" className="btn btn-secondary btn-sm">
            <span>View All Issues</span>
          </Link>
        </div>

        {relatedIssues.length === 0 ? (
          <div
            style={{
              padding: '1.5rem',
              textAlign: 'center',
              backgroundColor: 'var(--bg-secondary)',
              borderRadius: '8px',
              border: '1px dashed var(--border-color)',
              color: 'var(--text-secondary)',
              fontSize: '0.85rem',
            }}
          >
            No BugFlow issues are currently linked to GitHub commits or workflow runs. Link a commit or reference <code>#&lt;id&gt;</code> in a commit message to see updates here.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
            {relatedIssues.map((issue) => (
              <div
                key={issue.bug_id}
                style={{
                  padding: '1rem',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.65rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div>
                    <Link
                      to={`/issues/${issue.bug_id}`}
                      style={{
                        fontFamily: 'monospace',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        color: '#2563eb',
                        textDecoration: 'none',
                      }}
                    >
                      {issue.bug_code}
                    </Link>
                    <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '0.15rem' }}>
                      {issue.title}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '0.2rem 0.55rem',
                      borderRadius: '999px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      backgroundColor:
                        issue.status === 'Resolved' || issue.status === 'Closed'
                          ? '#d1fae5'
                          : issue.status === 'In Progress' || issue.status === 'Testing'
                          ? '#fef3c7'
                          : '#dbeafe',
                      color:
                        issue.status === 'Resolved' || issue.status === 'Closed'
                          ? '#047857'
                          : issue.status === 'In Progress' || issue.status === 'Testing'
                          ? '#b45309'
                          : '#1d4ed8',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {issue.status}
                  </span>
                </div>

                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Latest Update:</strong> {issue.update_message}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.725rem', color: 'var(--text-secondary)', borderTop: '1px solid var(--border-color)', paddingTop: '0.45rem' }}>
                  <span>{issue.updated_at ? new Date(issue.updated_at).toLocaleString() : 'Linked via GitHub'}</span>
                  <Link to={`/issues/${issue.bug_id}`} style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'none' }}>
                    Open Defect →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CICDPage;
