import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import analyticsService from '../../services/analyticsService';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import {
  TrendingUp,
  BarChart3,
  Layers,
  Users,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Clock,
  Activity,
  FolderKanban,
  ArrowRight,
} from 'lucide-react';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

export const AnalyticsPage = () => {
  const { isDark } = useTheme();
  const [analytics, setAnalytics] = useState(null);
  const [projectsList, setProjectsList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [trendMode, setTrendMode] = useState('monthly'); // 'daily' | 'weekly' | 'monthly'

  // Filters
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const loadAnalytics = useCallback(async () => {
    setRefreshing(true);
    try {
      const [analyticsRes, projRes] = await Promise.all([
        analyticsService.getProjectAnalytics({
          project_name: projectFilter,
          status: statusFilter,
          priority: priorityFilter,
          severity: severityFilter,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        }),
        analyticsService.getProjects().catch(() => []),
      ]);
      setAnalytics(analyticsRes);
      setProjectsList(Array.isArray(projRes) ? projRes : []);
    } catch (err) {
      console.error('Failed to load project analytics:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [projectFilter, statusFilter, priorityFilter, severityFilter, startDate, endDate]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleReset = () => {
    setProjectFilter('ALL');
    setStatusFilter('ALL');
    setPriorityFilter('ALL');
    setSeverityFilter('ALL');
    setStartDate('');
    setEndDate('');
  };

  if (loading) {
    return <LoadingSpinner message="Computing real-time project quality analytics..." />;
  }

  const totalIssues = analytics?.total_issues ?? 0;
  const projectOptions = Array.from(
    new Set([
      ...projectsList.map((p) => p.name),
      ...(analytics?.project_breakdown || []).map((p) => p.project_name),
    ])
  ).sort();

  // Select active trend dataset
  const trendRaw =
    trendMode === 'daily'
      ? analytics?.daily_trends || []
      : trendMode === 'weekly'
      ? analytics?.weekly_trends || []
      : (analytics?.monthly_trends || []).map((m) => ({
          label: m.month,
          reported: m.reported,
          resolved: m.resolved,
          pending: m.pending ?? 0,
        }));

  const trendChartData = {
    labels: trendRaw.map((t) => t.label),
    datasets: [
      {
        label: 'Reported Issues',
        data: trendRaw.map((t) => t.reported),
        borderColor: '#ef4444',
        backgroundColor: 'rgba(239, 68, 68, 0.12)',
        tension: 0.35,
        fill: true,
      },
      {
        label: 'Resolved Issues',
        data: trendRaw.map((t) => t.resolved),
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.12)',
        tension: 0.35,
        fill: true,
      },
      {
        label: 'Pending Issues',
        data: trendRaw.map((t) => t.pending ?? 0),
        borderColor: '#f59e0b',
        backgroundColor: 'rgba(245, 158, 11, 0.08)',
        tension: 0.35,
        fill: false,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        labels: { color: isDark ? '#e2e8f0' : '#334155', usePointStyle: true },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: { stepSize: 1, color: isDark ? '#b3b3b3' : '#64748b' },
        grid: { color: isDark ? '#383838' : '#f1f5f9' },
      },
      x: {
        ticks: { color: isDark ? '#b3b3b3' : '#64748b' },
        grid: { display: false },
      },
    },
  };

  const projectBreakdown = analytics?.project_breakdown || [];
  const devBreakdown = analytics?.developer_breakdown || [];
  const severityBreakdown = analytics?.severity_breakdown || {};
  const priorityBreakdown = analytics?.priority_breakdown || {};

  const projectBarData = {
    labels: projectBreakdown.map((p) => p.project_name),
    datasets: [
      {
        label: 'Open / Pending',
        data: projectBreakdown.map((p) => p.pending_issues),
        backgroundColor: '#3b82f6',
        borderRadius: 6,
      },
      {
        label: 'Resolved / Closed',
        data: projectBreakdown.map((p) => p.resolved_issues + p.closed_issues),
        backgroundColor: '#10b981',
        borderRadius: 6,
      },
    ],
  };

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '1.5rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Project Analytics & Software Quality Monitoring
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
            Real-time defect density, MTTR, reopening rates, developer throughput, and trend analysis from PostgreSQL
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.65rem' }}>
          <button
            type="button"
            onClick={loadAnalytics}
            disabled={refreshing}
            className="btn btn-secondary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh Metrics'}</span>
          </button>
          <Link to="/reports" className="btn btn-primary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <span>Export Reports</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: '1.5rem', padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>Project / Module</label>
            <select className="form-select" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} style={{ minWidth: '165px', fontSize: '0.82rem' }}>
              <option value="ALL">All Projects</option>
              {projectOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>Status</label>
            <select className="form-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ minWidth: '130px', fontSize: '0.82rem' }}>
              <option value="ALL">All Statuses</option>
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Testing">Testing</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>Priority</label>
            <select className="form-select" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} style={{ minWidth: '125px', fontSize: '0.82rem' }}>
              <option value="ALL">All Priorities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>Severity</label>
            <select className="form-select" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} style={{ minWidth: '125px', fontSize: '0.82rem' }}>
              <option value="ALL">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>From Date</label>
            <input type="date" className="form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={{ fontSize: '0.82rem' }} />
          </div>
          <div>
            <label className="form-label" style={{ fontSize: '0.75rem', marginBottom: '0.25rem' }}>To Date</label>
            <input type="date" className="form-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} style={{ fontSize: '0.82rem' }} />
          </div>
          <button type="button" onClick={handleReset} className="btn btn-secondary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* KPI Strip: Software Quality Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
        <div className="card" style={{ padding: '1.1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Reported</div>
          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#2563eb' }}>{totalIssues}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {analytics?.pending_issues ?? 0} pending • {analytics?.resolved_and_closed ?? 0} resolved/closed
          </div>
        </div>

        <div className="card" style={{ padding: '1.1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Resolution Rate</div>
          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#059669' }}>{analytics?.resolution_rate ?? 0}%</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Open: {analytics?.open_issues ?? 0} • In Progress: {analytics?.in_progress_issues ?? 0}
          </div>
        </div>

        <div className="card" style={{ padding: '1.1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Defect Density</div>
          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#7c3aed' }}>
            {analytics?.defect_density !== null && analytics?.defect_density !== undefined ? analytics.defect_density : 'N/A'}
            {analytics?.defect_density !== null && analytics?.defect_density !== undefined && (
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}> / module</span>
            )}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Per kLOC: {analytics?.defect_density_per_kloc !== null && analytics?.defect_density_per_kloc !== undefined ? analytics.defect_density_per_kloc : 'N/A'}
          </div>
        </div>

        <div className="card" style={{ padding: '1.1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <Clock size={13} /> Avg Resolution Time
          </div>
          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#d97706' }}>
            {analytics?.avg_resolution_time_hours !== null && analytics?.avg_resolution_time_hours !== undefined
              ? `${analytics.avg_resolution_time_hours} hrs`
              : 'N/A'}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            {analytics?.avg_resolution_time_days !== null && analytics?.avg_resolution_time_days !== undefined
              ? `${analytics.avg_resolution_time_days} days turnaround`
              : 'No resolved activity pairs yet'}
          </div>
        </div>

        <div className="card" style={{ padding: '1.1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <Activity size={13} /> Reopened Issues
          </div>
          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#dc2626' }}>{analytics?.reopened_issues_count ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Reopen rate: {analytics?.reopen_rate ?? 0}%
          </div>
        </div>

        <div className="card" style={{ padding: '1.1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <ShieldCheck size={13} /> Quality Index
          </div>
          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: '#0284c7' }}>
            {analytics?.software_quality_index !== null && analytics?.software_quality_index !== undefined
              ? `${analytics.software_quality_index}%`
              : 'N/A'}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Real-time quality health</div>
        </div>
      </div>

      {/* Defect Trends (Daily / Weekly / Monthly) & Project Chart */}
      <div className="grid-2" style={{ marginBottom: '1.5rem' }}>
        <div className="card" style={{ height: '360px', display: 'flex', flexDirection: 'column' }}>
          <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <h3 className="card-title">
              <TrendingUp size={18} color="#10b981" />
              <span>Defect Trend Analysis</span>
            </h3>
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              {['daily', 'weekly', 'monthly'].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTrendMode(mode)}
                  className={`btn btn-sm ${trendMode === mode ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem', textTransform: 'capitalize' }}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            <Line data={trendChartData} options={chartOptions} />
          </div>
        </div>

        <div className="card" style={{ height: '360px', display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <h3 className="card-title">
              <BarChart3 size={18} color="#2563eb" />
              <span>Project & Module Defect Comparison</span>
            </h3>
          </div>
          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            {projectBreakdown.length === 0 ? (
              <div style={{ textAlign: 'center', paddingTop: '4rem', color: 'var(--text-secondary)' }}>No project/module records match selected filters.</div>
            ) : (
              <Bar data={projectBarData} options={chartOptions} />
            )}
          </div>
        </div>
      </div>

      {/* Priority & Severity Breakdown */}
      <div className="grid-2" style={{ marginBottom: '1.5rem' }}>
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Layers size={18} color="#f59e0b" /> <span>Severity-wise Defect Analysis</span></h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem' }}>
            {['Critical', 'High', 'Medium', 'Low'].map((sev) => (
              <div key={sev} style={{ padding: '0.85rem', borderRadius: '8px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{sev}</div>
                <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)' }}>{severityBreakdown[sev] ?? 0}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Layers size={18} color="#7c3aed" /> <span>Priority-wise Defect Analysis</span></h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem' }}>
            {['Critical', 'High', 'Medium', 'Low'].map((pri) => (
              <div key={pri} style={{ padding: '0.85rem', borderRadius: '8px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>{pri}</div>
                <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)' }}>{priorityBreakdown[pri] ?? 0}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Project-wise & Developer-wise Analysis Tables */}
      <div className="grid-2">
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="card-header" style={{ padding: '1rem 1.25rem', marginBottom: 0 }}>
            <h3 className="card-title"><FolderKanban size={18} color="#2563eb" /> <span>Project / Module Breakdown</span></h3>
          </div>
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Project / Module</th>
                  <th>Total</th>
                  <th>Pending</th>
                  <th>Resolved</th>
                  <th>Rate</th>
                </tr>
              </thead>
              <tbody>
                {projectBreakdown.length === 0 ? (
                  <tr><td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No data available</td></tr>
                ) : (
                  projectBreakdown.map((p) => (
                    <tr key={p.project_name}>
                      <td style={{ fontWeight: 600 }}>{p.project_name}</td>
                      <td>{p.total_issues}</td>
                      <td>{p.pending_issues}</td>
                      <td>{p.resolved_issues + p.closed_issues}</td>
                      <td><strong>{p.resolution_rate}%</strong></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="card-header" style={{ padding: '1rem 1.25rem', marginBottom: 0 }}>
            <h3 className="card-title"><Users size={18} color="#059669" /> <span>Developer Performance Breakdown</span></h3>
          </div>
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Developer</th>
                  <th>Assigned</th>
                  <th>Open / Active</th>
                  <th>Resolved</th>
                  <th>Rate</th>
                </tr>
              </thead>
              <tbody>
                {devBreakdown.length === 0 ? (
                  <tr><td colSpan="5" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No developers assigned</td></tr>
                ) : (
                  devBreakdown.map((d) => (
                    <tr key={d.username}>
                      <td style={{ fontWeight: 600 }}>@{d.username}</td>
                      <td>{d.assigned_issues}</td>
                      <td>{d.open_issues + d.in_progress_issues + d.testing_issues}</td>
                      <td>{d.resolved_issues + d.closed_issues}</td>
                      <td><strong>{d.resolution_rate}%</strong></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AnalyticsPage;
