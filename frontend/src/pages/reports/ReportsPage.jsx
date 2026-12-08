import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useTheme } from '../../context/ThemeContext';
import reportService from '../../services/reportService';
import StatusBadge from '../../components/common/StatusBadge';
import PriorityBadge from '../../components/common/PriorityBadge';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
} from 'chart.js';
import { Doughnut, Bar } from 'react-chartjs-2';
import {
  FileText,
  BarChart3,
  PieChart,
  Download,
  Play,
  RotateCw,
  AlertCircle,
  User,
  Calendar,
  Layers,
  CheckCircle2,
  Clock,
  CircleDot,
  FileSpreadsheet,
  TrendingUp,
} from 'lucide-react';

// Register Chart.js components
ChartJS.register(
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title
);

const REPORT_TYPES = [
  'Issue Summary Report',
  'Issues by Priority',
  'Issues by Status',
  'Issues by Type',
  'Developer Assignment Report',
];

export const ReportsPage = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { isDark } = useTheme();

  const [selectedReportType, setSelectedReportType] = useState('Issue Summary Report');
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(null);

  // Pagination for report details table
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const fetchReport = async (reportType) => {
    setGenerating(true);
    setError(null);
    try {
      const data = await reportService.getReport(reportType);
      setReportData(data);
      setCurrentPage(1);
    } catch (err) {
      console.error('Failed to generate report:', err);
      const msg = err.response?.data?.detail || err.message || 'Failed to generate report.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setGenerating(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(selectedReportType);
  }, []);

  const handleGenerate = (e) => {
    e.preventDefault();
    fetchReport(selectedReportType);
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      await reportService.downloadPdf(selectedReportType);
      showToast(`PDF report for "${selectedReportType}" downloaded successfully!`, 'success');
    } catch (err) {
      console.error('PDF export failed:', err);
      showToast(err.response?.data?.detail || err.message || 'Failed to export PDF report.', 'error');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return <LoadingSpinner message="Generating real-time reports from PostgreSQL..." />;
  }

  const summary = reportData?.summary || {
    total_issues: 0,
    open_issues: 0,
    in_progress_issues: 0,
    resolved_issues: 0,
    closed_issues: 0,
    assigned_issues: 0,
    unassigned_issues: 0,
  };

  const issuesList = reportData?.issues || [];
  const totalIssues = summary.total_issues;

  // Pagination slice
  const totalPages = Math.ceil(issuesList.length / pageSize) || 1;
  const paginatedIssues = issuesList.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // 1. Issues by Type — Doughnut Chart Configuration
  const typeCounts = reportData?.issues_by_type || { Bug: 0, Feature: 0, Task: 0, Support: 0 };
  const typeItems = [
    { label: 'Bug', count: typeCounts['Bug'] || 0, color: '#ef4444', hover: '#dc2626' },
    { label: 'Feature', count: typeCounts['Feature'] || 0, color: '#3b82f6', hover: '#2563eb' },
    { label: 'Task', count: typeCounts['Task'] || 0, color: '#10b981', hover: '#059669' },
    { label: 'Support', count: typeCounts['Support'] || 0, color: '#f59e0b', hover: '#d97706' },
  ];

  const hasTypeData = totalIssues > 0;
  const doughnutData = {
    labels: typeItems.map((t) => t.label),
    datasets: [
      {
        data: hasTypeData ? typeItems.map((t) => t.count) : [1],
        backgroundColor: hasTypeData ? typeItems.map((t) => t.color) : [isDark ? '#383838' : '#e2e8f0'],
        hoverBackgroundColor: hasTypeData ? typeItems.map((t) => t.hover) : [isDark ? '#383838' : '#e2e8f0'],
        borderWidth: hasTypeData ? 2 : 0,
        borderColor: isDark ? '#242424' : '#ffffff',
      },
    ],
  };

  const doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '72%',
    plugins: {
      legend: { display: false },
      tooltip: {
        enabled: hasTypeData,
        backgroundColor: isDark ? '#1e1e1e' : '#0f172a',
        titleColor: '#ffffff',
        bodyColor: isDark ? '#e2e8f0' : '#ffffff',
        borderColor: isDark ? '#383838' : 'transparent',
        borderWidth: isDark ? 1 : 0,
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          label: (context) => {
            const val = context.parsed || 0;
            const pct = totalIssues > 0 ? Math.round((val / totalIssues) * 100) : 0;
            return ` ${context.label}: ${val} (${pct}%)`;
          },
        },
      },
    },
  };

  // 2. Issues by Status — Bar Chart Configuration
  const statusCounts = reportData?.issues_by_status || { Open: 0, 'In Progress': 0, Resolved: 0, Closed: 0 };
  const statusBarData = {
    labels: ['Open', 'In Progress', 'Resolved', 'Closed'],
    datasets: [
      {
        label: 'Issues Count',
        data: [
          statusCounts['Open'] || 0,
          statusCounts['In Progress'] || 0,
          statusCounts['Resolved'] || 0,
          statusCounts['Closed'] || 0,
        ],
        backgroundColor: ['#ef4444', '#f59e0b', '#10b981', '#64748b'],
        borderRadius: 6,
        borderSkipped: false,
      },
    ],
  };

  const statusBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: isDark ? '#1e1e1e' : '#0f172a',
        titleColor: '#ffffff',
        bodyColor: isDark ? '#e2e8f0' : '#ffffff',
        borderColor: isDark ? '#383838' : 'transparent',
        borderWidth: isDark ? 1 : 0,
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          label: (context) => ` Total Issues: ${context.parsed.y}`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { font: { weight: 600, size: 12 }, color: isDark ? '#b3b3b3' : '#475569' },
      },
      y: {
        beginAtZero: true,
        ticks: { stepSize: 1, precision: 0, color: isDark ? '#b3b3b3' : '#64748b' },
        grid: { color: isDark ? '#383838' : '#f1f5f9' },
      },
    },
  };

  return (
    <div>
      {/* Page Title & Breadcrumb Header */}
      <div style={{ marginBottom: '1.75rem' }}>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', marginBottom: '0.25rem' }}>
          Reports
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          Executive defect metrics, resolution velocity, and downloadable analytical reports.
        </p>
      </div>

      {/* Report Type Selection & Generate Control */}
      <div className="card" style={{ marginBottom: '1.75rem', padding: '1.5rem' }}>
        <form onSubmit={handleGenerate} style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1.25rem' }}>
          <div style={{ flex: '1 1 320px', minWidth: '240px' }}>
            <label className="form-label" htmlFor="reportTypeSelect" style={{ fontWeight: 700, color: '#1e293b' }}>
              Select Report Type
            </label>
            <select
              id="reportTypeSelect"
              className="form-select"
              value={selectedReportType}
              onChange={(e) => setSelectedReportType(e.target.value)}
              style={{ fontSize: '0.95rem', fontWeight: 600, padding: '0.65rem 0.85rem' }}
            >
              {REPORT_TYPES.map((type) => (
                <option key={type} value={type}>
                  📊 {type}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={generating}
            style={{ padding: '0.65rem 1.4rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
          >
            {generating ? <RotateCw size={17} className="animate-spin" /> : <Play size={17} />}
            <span>{generating ? 'Generating Report...' : 'Generate Report'}</span>
          </button>
        </form>
      </div>

      {error && (
        <div className="alert alert-danger" style={{ marginBottom: '1.5rem' }}>
          <AlertCircle size={20} />
          <div>
            <strong>Report Generation Error:</strong> {error}
          </div>
        </div>
      )}

      {/* KPI Metric Summary Strip */}
      <div className="grid-4" style={{ marginBottom: '1.75rem' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: '10px', backgroundColor: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FileSpreadsheet size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Total Defects
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0f172a' }}>
              {summary.total_issues}
            </div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: '10px', backgroundColor: '#fee2e2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CircleDot size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Open Defects
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#dc2626' }}>
              {summary.open_issues}
            </div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: '10px', backgroundColor: '#fef3c7', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              In Progress
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#b45309' }}>
              {summary.in_progress_issues}
            </div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1.25rem' }}>
          <div style={{ width: '46px', height: '46px', borderRadius: '10px', backgroundColor: '#dcfce7', color: '#15803d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CheckCircle2 size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Resolved / Closed
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#15803d' }}>
              {summary.resolved_issues + summary.closed_issues}
            </div>
          </div>
        </div>
      </div>

      {/* Charts Grid: Issues by Type (Doughnut) & Issues by Status (Bar) */}
      <div className="grid-2" style={{ marginBottom: '2rem' }}>
        {/* Chart 1: Issues by Type (Doughnut) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <h3 className="card-title">
              <PieChart size={18} color="#2563eb" />
              <span>Issues by Type</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>PostgreSQL Records</span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '1.5rem',
              padding: '0.75rem 0',
              flex: 1,
            }}
          >
            {/* Doughnut Canvas with Center Count */}
            <div
              style={{
                position: 'relative',
                width: '180px',
                height: '180px',
                margin: '0 auto',
                flexShrink: 0,
              }}
            >
              <Doughnut data={doughnutData} options={doughnutOptions} />
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  textAlign: 'center',
                  pointerEvents: 'none',
                }}
              >
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', lineHeight: 1 }}>
                  {totalIssues}
                </div>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginTop: '3px' }}>
                  Total
                </div>
              </div>
            </div>

            {/* Type Legend beside chart */}
            <div style={{ flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {typeItems.map((item) => {
                const pct = totalIssues > 0 ? Math.round((item.count / totalIssues) * 100) : 0;
                return (
                  <div
                    key={item.label}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.45rem 0.75rem',
                      backgroundColor: '#f8fafc',
                      borderRadius: '8px',
                      border: '1px solid #f1f5f9',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: item.color }} />
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>
                        {item.label}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ fontSize: '0.9rem', fontWeight: 700, color: '#0f172a' }}>
                        {item.count}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#64748b', minWidth: '34px', textAlign: 'right' }}>
                        ({pct}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Chart 2: Issues by Status (Bar Chart) */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header">
            <h3 className="card-title">
              <BarChart3 size={18} color="#2563eb" />
              <span>Issues by Status</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Defect Life Cycle</span>
          </div>

          <div style={{ height: '220px', padding: '0.5rem 0', flex: 1 }}>
            <Bar data={statusBarData} options={statusBarOptions} />
          </div>
        </div>
      </div>

      {/* Severity-wise Counts & Project-wise Issue Reports */}
      <div className="grid-2" style={{ marginBottom: '2rem' }}>
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              <AlertCircle size={18} color="#f59e0b" />
              <span>Severity-wise Issue Counts</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>PostgreSQL Live Totals</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem' }}>
            {['Critical', 'High', 'Medium', 'Low'].map((sev) => (
              <div
                key={sev}
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                  {sev}
                </div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {reportData?.issues_by_severity?.[sev] ?? 0}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="card-header" style={{ padding: '1rem 1.25rem', marginBottom: 0 }}>
            <h3 className="card-title">
              <Layers size={18} color="#2563eb" />
              <span>Project-wise Issue Reports</span>
            </h3>
          </div>
          <div className="table-responsive" style={{ border: 'none', borderRadius: 0 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Project / Module</th>
                  <th>Total</th>
                  <th>Open</th>
                  <th>In Progress</th>
                  <th>Resolved</th>
                  <th>Closed</th>
                </tr>
              </thead>
              <tbody>
                {(reportData?.project_reports || []).length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>No project issues recorded</td>
                  </tr>
                ) : (
                  (reportData?.project_reports || []).map((proj) => (
                    <tr key={proj.project_name}>
                      <td style={{ fontWeight: 600 }}>{proj.project_name}</td>
                      <td>{proj.total}</td>
                      <td>{proj.open}</td>
                      <td>{proj.in_progress}</td>
                      <td>{proj.resolved}</td>
                      <td>{proj.closed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Report Details Table with Export PDF Button */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div
          className="card-header"
          style={{
            padding: '1.25rem 1.5rem',
            marginBottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <h3 className="card-title" style={{ fontSize: '1.15rem' }}>
              <FileText size={18} color="#2563eb" />
              <span>Report Details</span>
            </h3>
            <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
              Showing {issuesList.length} records matching <strong>{selectedReportType}</strong>
            </span>
          </div>

          {/* Export PDF Button */}
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting || issuesList.length === 0}
            className="btn btn-secondary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              fontWeight: 600,
              padding: '0.5rem 1rem',
            }}
          >
            <Download size={16} />
            <span>{exporting ? 'Generating PDF...' : 'Export PDF'}</span>
          </button>
        </div>

        {issuesList.length === 0 ? (
          <div style={{ padding: '3rem', textAlign: 'center', color: '#94a3b8' }}>
            <p>No issues found for the selected report criteria.</p>
          </div>
        ) : (
          <>
            <div className="table-responsive" style={{ border: 'none', borderRadius: 0 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '70px' }}>ID</th>
                    <th>Title</th>
                    <th style={{ width: '110px' }}>Type</th>
                    <th style={{ width: '120px' }}>Priority</th>
                    <th style={{ width: '130px' }}>Status</th>
                    <th style={{ width: '170px' }}>Assigned To</th>
                    <th style={{ width: '140px' }}>Created Date</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedIssues.map((issue) => (
                    <tr key={issue.id}>
                      <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: '#2563eb' }}>
                        #{issue.id}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{issue.title}</div>
                        {issue.description && (
                          <div
                            style={{
                              fontSize: '0.78rem',
                              color: '#64748b',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              maxWidth: '380px',
                            }}
                          >
                            {issue.description}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.55rem',
                            borderRadius: '4px',
                            backgroundColor:
                              issue.type === 'Bug'
                                ? '#fee2e2'
                                : issue.type === 'Feature'
                                ? '#dbeafe'
                                : issue.type === 'Task'
                                ? '#dcfce7'
                                : '#fef3c7',
                            color:
                              issue.type === 'Bug'
                                ? '#b91c1c'
                                : issue.type === 'Feature'
                                ? '#1d4ed8'
                                : issue.type === 'Task'
                                ? '#15803d'
                                : '#b45309',
                          }}
                        >
                          {issue.type}
                        </span>
                      </td>
                      <td>
                        <PriorityBadge priority={issue.priority} />
                      </td>
                      <td>
                        <StatusBadge status={issue.status} />
                      </td>
                      <td>
                        {issue.assigned_to_username && issue.assigned_to_username !== 'Unassigned' ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              padding: '0.2rem 0.55rem',
                              backgroundColor: '#eff6ff',
                              color: '#1e40af',
                              borderRadius: '6px',
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              border: '1px solid #bfdbfe',
                            }}
                          >
                            <User size={13} />
                            <span>@{issue.assigned_to_username}</span>
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic' }}>
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: '0.8rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                        {issue.created_date}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div
                style={{
                  padding: '1rem 1.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderTop: '1px solid #f1f5f9',
                  backgroundColor: '#ffffff',
                }}
              >
                <span style={{ fontSize: '0.825rem', color: '#64748b' }}>
                  Page {currentPage} of {totalPages} ({issuesList.length} total records)
                </span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="btn btn-secondary btn-sm"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="btn btn-secondary btn-sm"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ReportsPage;
