import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import bugService from '../../services/bugService';
import dashboardService from '../../services/dashboardService';
import sprintService from '../../services/sprintService';
import analyticsService from '../../services/analyticsService';
import { useTheme } from '../../context/ThemeContext';
import StatusBadge from '../../components/common/StatusBadge';
import PriorityBadge from '../../components/common/PriorityBadge';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import Modal from '../../components/common/Modal';
import IssueStatusChart from '../../components/dashboard/IssueStatusChart';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip as ChartTooltip,
  Legend as ChartLegend,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  ChartTooltip,
  ChartLegend
);
import {
  Bug,
  CircleDot,
  Clock,
  CheckCircle2,
  CheckSquare,
  AlertOctagon,
  Users,
  PlusCircle,
  ArrowRight,
  TrendingUp,
  BarChart3,
  Layers,
  FlaskConical,
  UserCheck,
  User,
  Eye,
  Filter,
  RotateCcw,
} from 'lucide-react';

export const DashboardPage = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { isDark } = useTheme();
  const [stats, setStats] = useState(null);
  const [roleData, setRoleData] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [recentBugs, setRecentBugs] = useState([]);
  const [developers, setDevelopers] = useState([]);
  const [sprintsMap, setSprintsMap] = useState({});
  const [projectsList, setProjectsList] = useState([]);
  const [priorityDist, setPriorityDist] = useState({ Low: 0, Medium: 0, High: 0, Critical: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Assignment and Details state
  const [assigningBugId, setAssigningBugId] = useState(null);
  const [selectedBugDetails, setSelectedBugDetails] = useState(null);

  // Filter toolbar state
  const [filterProject, setFilterProject] = useState('ALL');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterPriority, setFilterPriority] = useState('ALL');
  const [filterSeverity, setFilterSeverity] = useState('ALL');
  const [filterAssignment, setFilterAssignment] = useState('ALL');
  const [filterDeveloper, setFilterDeveloper] = useState('ALL');
  const [tableLoading, setTableLoading] = useState(false);

  const isInitialFilterMount = useRef(true);
  const isAuthorizedToAssign = user?.role === 'Admin' || user?.role === 'Project Manager';

  // Helper to resolve developer username
  const getDevUsername = useCallback((devId, fallbackUsername) => {
    if (fallbackUsername) return fallbackUsername;
    if (!devId) return 'Unassigned';
    const found = developers.find((d) => d.id === Number(devId));
    return found ? found.username : `Dev ID #${devId}`;
  }, [developers]);

  // Helper to calculate sprint duration dynamically
  const getSprintDurationInfo = useCallback(
    (bug) => {
      if (!bug.sprint_id) return null;

      const endDateVal = bug.sprint_end_date || sprintsMap[bug.sprint_id]?.end_date;
      if (!endDateVal) return null;

      const targetDate = new Date(endDateVal);
      if (isNaN(targetDate.getTime())) return null;

      const now = new Date();
      const targetMidnight = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth(),
        targetDate.getDate()
      );
      const nowMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      );

      const msPerDay = 1000 * 60 * 60 * 24;
      const diffDays = Math.round((targetMidnight - nowMidnight) / msPerDay);

      if (diffDays >= 0) {
        return {
          text: `${diffDays} day${diffDays === 1 ? '' : 's'} left`,
          isOverdue: false,
        };
      } else {
        const overdueDays = Math.abs(diffDays);
        return {
          text: `${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue`,
          isOverdue: true,
        };
      }
    },
    [sprintsMap]
  );

  useEffect(() => {
    const fetchDashboardData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [
          statsRes,
          bugsRes,
          devsRes,
          sprintsRes,
          analyticsRes,
          projectsRes,
          roleRes,
        ] = await Promise.allSettled([
          bugService.getStats(),
          bugService.getBugs({ limit: 100 }),
          bugService.getDevelopers(),
          sprintService.getSprints(),
          analyticsService.getProjectAnalytics(),
          analyticsService.getProjects(),
          user?.role ? dashboardService.getRoleDashboard(user.role) : Promise.resolve(null),
        ]);

        if (statsRes.status === 'fulfilled') {
          setStats(statsRes.value);
        } else {
          throw statsRes.reason;
        }

        const bugsData = bugsRes.status === 'fulfilled' ? bugsRes.value : [];
        if (bugsRes.status !== 'fulfilled') {
          throw bugsRes.reason;
        }
        setRecentBugs(bugsData.slice(0, 10));

        if (devsRes.status === 'fulfilled') {
          setDevelopers(devsRes.value);
        } else {
          console.warn('Developer list fetch error:', devsRes.reason?.message);
        }

        if (sprintsRes.status === 'fulfilled') {
          const map = {};
          sprintsRes.value.forEach((s) => {
            map[s.id] = s;
          });
          setSprintsMap(map);
        } else {
          console.warn('Sprint list fetch error:', sprintsRes.reason?.message);
        }

        // Calculate actual priority distribution from real records
        const dist = { Low: 0, Medium: 0, High: 0, Critical: 0 };
        bugsData.forEach((b) => {
          if (dist[b.priority] !== undefined) {
            dist[b.priority]++;
          }
        });
        setPriorityDist(dist);

        if (analyticsRes.status === 'fulfilled') {
          setAnalytics(analyticsRes.value);
        } else {
          console.warn('Project analytics fetch error:', analyticsRes.reason?.message);
        }
        setProjectsList(
          projectsRes.status === 'fulfilled' && Array.isArray(projectsRes.value)
            ? projectsRes.value
            : []
        );

        if (user?.role && roleRes.status === 'fulfilled' && roleRes.value) {
          setRoleData(roleRes.value);
        } else if (user?.role && roleRes.status === 'rejected') {
          console.warn('Role dashboard data optional fetch:', roleRes.reason?.message);
        }
      } catch (err) {
        console.error('Failed to load dashboard data:', err);
        setError(err.message || 'Unable to retrieve dashboard metrics.');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, [user]);

  // Handle live filter updates (synchronizes both charts/analytics & Recent Defects table)
  useEffect(() => {
    if (isInitialFilterMount.current) {
      isInitialFilterMount.current = false;
      return;
    }

    const fetchFilteredBugsAndAnalytics = async () => {
      setTableLoading(true);
      try {
        const params = { limit: 10 };
        if (filterProject !== 'ALL') params.affected_module = filterProject;
        if (filterStatus !== 'ALL') params.status = filterStatus;
        if (filterPriority !== 'ALL') params.priority = filterPriority;
        if (filterSeverity !== 'ALL') params.severity = filterSeverity;
        if (filterStartDate) params.start_date = filterStartDate;
        if (filterEndDate) params.end_date = filterEndDate;
        if (filterAssignment !== 'ALL') params.assignment = filterAssignment;
        if (filterDeveloper !== 'ALL') params.assigned_to = filterDeveloper;

        const [filtered, filteredAnalytics] = await Promise.all([
          bugService.getBugs(params),
          analyticsService.getProjectAnalytics({
            project_name: filterProject,
            status: filterStatus,
            priority: filterPriority,
            severity: filterSeverity,
            start_date: filterStartDate || undefined,
            end_date: filterEndDate || undefined,
          }),
        ]);
        setRecentBugs(filtered);
        setAnalytics(filteredAnalytics);
      } catch (err) {
        console.error('Filter error:', err);
        showToast(err.message || 'Failed to apply filter', 'error');
      } finally {
        setTableLoading(false);
      }
    };

    fetchFilteredBugsAndAnalytics();
  }, [
    filterProject,
    filterStartDate,
    filterEndDate,
    filterStatus,
    filterPriority,
    filterSeverity,
    filterAssignment,
    filterDeveloper,
    showToast,
  ]);

  const handleResetFilters = () => {
    setFilterProject('ALL');
    setFilterStartDate('');
    setFilterEndDate('');
    setFilterStatus('ALL');
    setFilterPriority('ALL');
    setFilterSeverity('ALL');
    setFilterAssignment('ALL');
    setFilterDeveloper('ALL');
  };

  const hasActiveFilters =
    filterProject !== 'ALL' ||
    Boolean(filterStartDate) ||
    Boolean(filterEndDate) ||
    filterStatus !== 'ALL' ||
    filterPriority !== 'ALL' ||
    filterSeverity !== 'ALL' ||
    filterAssignment !== 'ALL' ||
    filterDeveloper !== 'ALL';

  // Handle Developer Assignment / Reassignment / Unassignment
  const handleAssign = async (bugId, developerId) => {
    setAssigningBugId(bugId);
    try {
      const targetId = developerId ? Number(developerId) : null;
      await bugService.assignBug(bugId, targetId);

      const dev = developers.find((d) => d.id === targetId);
      const devUsername = dev ? dev.username : null;

      // Immediately update local table state without page refresh
      setRecentBugs((prev) =>
        prev.map((b) =>
          b.id === bugId
            ? {
                ...b,
                assigned_to: targetId,
                assigned_to_username: devUsername,
              }
            : b
        )
      );

      // If details modal is open for this bug, update it as well
      setSelectedBugDetails((prev) => {
        if (prev && prev.id === bugId) {
          return {
            ...prev,
            assigned_to: targetId,
            assigned_to_username: devUsername,
          };
        }
        return prev;
      });

      showToast(
        targetId
          ? `Defect #${bugId} assigned to @${devUsername} successfully!`
          : `Defect #${bugId} unassigned successfully!`,
        'success'
      );
    } catch (err) {
      console.error('Assignment error:', err);
      const errorMsg =
        err.response?.data?.detail || err.message || 'Failed to update assignment.';
      showToast(errorMsg, 'error');
    } finally {
      setAssigningBugId(null);
    }
  };

  if (loading) {
    return <LoadingSpinner message="Loading live dashboard metrics from FastAPI..." />;
  }

  if (error) {
    return (
      <div className="alert alert-danger">
        <AlertOctagon size={20} />
        <div>
          <strong>Error loading dashboard:</strong> {error}
        </div>
      </div>
    );
  }

  const totalBugs = analytics?.total_issues ?? stats?.total_bugs ?? 0;
  const openBugs = analytics?.open_issues ?? stats?.open ?? 0;
  const inProgressBugs = analytics?.in_progress_issues ?? stats?.in_progress ?? 0;
  const resolvedBugs = analytics?.resolved_issues ?? stats?.resolved ?? 0;
  const closedBugs = analytics?.closed_issues ?? stats?.closed ?? 0;
  const testingBugs = analytics?.testing_issues ?? stats?.testing ?? 0;

  const projectOptions = Array.from(
    new Set([
      ...projectsList.map((p) => p.name),
      ...(analytics?.project_breakdown || []).map((p) => p.project_name),
    ])
  ).sort();

  // Milestone 3: Chart B — Severity-wise Issues Bar Chart Configuration (real severity_breakdown)
  const severityCounts = analytics?.severity_breakdown || {};
  const severityBarData = {
    labels: ['Critical', 'High', 'Medium', 'Low'],
    datasets: [
      {
        label: 'Issues by Severity',
        data: [
          severityCounts.Critical ?? 0,
          severityCounts.High ?? 0,
          severityCounts.Medium ?? 0,
          severityCounts.Low ?? 0,
        ],
        backgroundColor: ['#ef4444', '#f97316', '#eab308', '#3b82f6'],
        hoverBackgroundColor: ['#dc2626', '#ea580c', '#ca8a04', '#2563eb'],
        borderRadius: 8,
      },
    ],
  };

  const severityBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: isDark ? '#1e1e1e' : '#0f172a',
        titleColor: '#ffffff',
        bodyColor: isDark ? '#e2e8f0' : '#ffffff',
        padding: 10,
        cornerRadius: 8,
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

  // Milestone 3: Chart C — Monthly Defect Trends Line Chart Configuration (actual DB data only)
  const trendMonths = analytics?.monthly_trends || [];

  const projectBreakdown = analytics?.project_breakdown || [];
  const projectPerfBarData = {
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

  const devBreakdown = analytics?.developer_breakdown || [];
  const devPerfBarData = {
    labels: devBreakdown.map((d) => `@${d.username}`),
    datasets: [
      {
        label: 'Assigned Issues',
        data: devBreakdown.map((d) => d.assigned_issues),
        backgroundColor: '#6366f1',
        borderRadius: 6,
      },
      {
        label: 'Resolved / Closed',
        data: devBreakdown.map((d) => d.resolved_issues + d.closed_issues),
        backgroundColor: '#10b981',
        borderRadius: 6,
      },
    ],
  };

  const groupedBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        labels: {
          color: isDark ? '#e2e8f0' : '#334155',
          font: { size: 12, weight: '600' },
          usePointStyle: true,
          boxWidth: 8,
        },
      },
      tooltip: {
        backgroundColor: isDark ? '#1e1e1e' : '#0f172a',
        titleColor: '#ffffff',
        bodyColor: isDark ? '#e2e8f0' : '#ffffff',
        padding: 10,
        cornerRadius: 8,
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

  const trendLineData = {
    labels: trendMonths.map((m) => m.month),
    datasets: [
      {
        label: 'Reported Defects',
        data: trendMonths.map((m) => m.reported),
        borderColor: '#ef4444',
        backgroundColor: 'rgba(239, 68, 68, 0.12)',
        tension: 0.35,
        fill: true,
        pointBackgroundColor: '#ef4444',
        pointRadius: 4,
        pointHoverRadius: 6,
      },
      {
        label: 'Resolved Defects',
        data: trendMonths.map((m) => m.resolved),
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.12)',
        tension: 0.35,
        fill: true,
        pointBackgroundColor: '#10b981',
        pointRadius: 4,
        pointHoverRadius: 6,
      },
    ],
  };

  const trendLineOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        labels: {
          color: isDark ? '#e2e8f0' : '#334155',
          font: { size: 12, weight: '600' },
          usePointStyle: true,
          boxWidth: 8,
        },
      },
      tooltip: {
        backgroundColor: isDark ? '#1e1e1e' : '#0f172a',
        titleColor: '#ffffff',
        bodyColor: isDark ? '#e2e8f0' : '#ffffff',
        padding: 10,
        cornerRadius: 8,
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: { stepSize: 2, color: isDark ? '#b3b3b3' : '#64748b' },
        grid: { color: isDark ? '#383838' : '#f1f5f9' },
      },
      x: {
        ticks: { color: isDark ? '#b3b3b3' : '#64748b' },
        grid: { display: false },
      },
    },
  };

  return (
    <div>
      {/* Welcome Banner */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
          color: '#ffffff',
          marginBottom: '2rem',
          border: 'none',
          boxShadow: '0 10px 25px -5px rgba(37, 99, 235, 0.3)',
          padding: '2rem',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', backgroundColor: 'rgba(255, 255, 255, 0.2)', padding: '0.25rem 0.75rem', borderRadius: '9999px', fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.5rem' }}>
              <span>Role: {user?.role}</span>
            </div>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: '0.25rem 0' }}>
              Welcome to BugFlow, {user?.username}!
            </h2>
            <p style={{ color: '#bfdbfe', fontSize: '0.925rem', maxWidth: '650px' }}>
              Intelligent Software Defect Tracking System with Resolution Assistance. All metrics below are computed in real-time from your active FastAPI backend.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <Link to="/issues/create" className="btn" style={{ backgroundColor: '#ffffff', color: '#1d4ed8', fontWeight: 600 }}>
              <PlusCircle size={17} />
              <span>Report Issue</span>
            </Link>
            <Link to="/issues" className="btn" style={{ backgroundColor: 'rgba(255, 255, 255, 0.15)', color: '#ffffff', border: '1px solid rgba(255, 255, 255, 0.3)' }}>
              <span>View All Issues</span>
              <ArrowRight size={17} />
            </Link>
          </div>
        </div>
      </div>

      {/* Role-Specific Metric Callout (if available) */}
      {roleData && (
        <div
          style={{
            marginBottom: '1.5rem',
            padding: '1rem 1.25rem',
            backgroundColor: '#eff6ff',
            border: '1px solid #bfdbfe',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <TrendingUp size={22} color="#2563eb" />
            <div>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e40af' }}>
                Role Specific Metrics ({user?.role}):
              </span>
              <span style={{ fontSize: '0.85rem', color: '#1e3a8a', marginLeft: '0.5rem' }}>
                {user?.role === 'Admin' && `Registered Users: ${roleData.total_users ?? 0} | Total Defects: ${roleData.total_bugs ?? 0} | Total Discussion Comments: ${roleData.total_comments ?? 0}`}
                {user?.role === 'Project Manager' && `Managed Defects: ${roleData.total_bugs ?? 0} | Open Issues Awaiting Assignment: ${roleData.open_bugs ?? 0}`}
                {user?.role === 'Developer' && `Defects assigned directly to your account: ${roleData.assigned_bugs ?? 0}`}
                {user?.role === 'Tester' && `Verified Defect Repository Count: ${roleData.total_bugs ?? 0}`}
              </span>
            </div>
          </div>
          <span style={{ fontSize: '0.75rem', color: '#3b82f6', fontWeight: 600 }}>Live Sync Active</span>
        </div>
      )}

      {/* Primary Status Metric Cards */}
      <div className="grid-4" style={{ marginBottom: '1.75rem' }}>
        {/* Total Issues */}
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              backgroundColor: '#eff6ff',
              color: '#2563eb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Bug size={26} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Total Issues
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {totalBugs}
            </div>
          </div>
        </div>

        {/* Open Issues */}
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              backgroundColor: '#dbeafe',
              color: '#1d4ed8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CircleDot size={26} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
              Open Issues
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#1d4ed8' }}>
              {openBugs}
            </div>
          </div>
        </div>

        {/* In Progress */}
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              backgroundColor: '#fef3c7',
              color: '#b45309',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Clock size={26} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
              In Progress
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#b45309' }}>
              {inProgressBugs}
            </div>
          </div>
        </div>

        {/* Resolved & Closed */}
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              backgroundColor: '#d1fae5',
              color: '#047857',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={26} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
              Resolved Issues
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#047857' }}>
              {resolvedBugs}
            </div>
          </div>
        </div>
      </div>

      {/* Secondary Admin & Team Statistics Cards (Closed, Projects, Developers, Testers) */}
      <div className="grid-4" style={{ marginBottom: '1.75rem' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', padding: '1rem 1.25rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '10px', backgroundColor: '#f3e8ff', color: '#7e22ce', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <CheckSquare size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Closed Issues</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#7e22ce' }}>{closedBugs}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', padding: '1rem 1.25rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '10px', backgroundColor: '#e0f2fe', color: '#0369a1', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Layers size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Projects</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0369a1' }}>{analytics?.total_projects ?? projectOptions.length}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', padding: '1rem 1.25rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '10px', backgroundColor: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Developers</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#059669' }}>{analytics?.total_developers ?? developers.length}</div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', padding: '1rem 1.25rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '10px', backgroundColor: '#fef3c7', color: '#b45309', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <FlaskConical size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Total Testers</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#b45309' }}>{analytics?.total_testers ?? 0}</div>
          </div>
        </div>
      </div>

      {/* Dashboard Filters (Project, Date Range, Status, Priority, Severity) */}
      <div className="card" style={{ marginBottom: '1.75rem', padding: '0.9rem 1.25rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.65rem' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
            <Filter size={14} color="#2563eb" />
            <span>Dashboard Filters:</span>
          </div>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '150px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            aria-label="Filter by Project"
          >
            <option value="ALL">Project: All</option>
            {projectOptions.map((proj) => (
              <option key={proj} value={proj}>{proj}</option>
            ))}
          </select>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '125px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter by Status"
          >
            <option value="ALL">Status: All</option>
            <option value="Open">Open</option>
            <option value="In Progress">In Progress</option>
            <option value="Testing">Testing</option>
            <option value="Resolved">Resolved</option>
            <option value="Closed">Closed</option>
          </select>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '125px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            aria-label="Filter by Priority"
          >
            <option value="ALL">Priority: All</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '125px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterSeverity}
            onChange={(e) => setFilterSeverity(e.target.value)}
            aria-label="Filter by Severity"
          >
            <option value="ALL">Severity: All</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <input
            type="date"
            className="form-input"
            style={{ width: 'auto', padding: '0.28rem 0.5rem', fontSize: '0.8rem' }}
            value={filterStartDate}
            onChange={(e) => setFilterStartDate(e.target.value)}
            title="Start Date"
          />
          <input
            type="date"
            className="form-input"
            style={{ width: 'auto', padding: '0.28rem 0.5rem', fontSize: '0.8rem' }}
            value={filterEndDate}
            onChange={(e) => setFilterEndDate(e.target.value)}
            title="End Date"
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="btn btn-secondary btn-sm"
              style={{ padding: '0.3rem 0.65rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <RotateCcw size={12} />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Distribution Section: Status Distribution & Priority Breakdown */}
      <div className="grid-2" style={{ marginBottom: '2rem' }}>
        {/* Issue Status Overview Doughnut Chart */}
        <IssueStatusChart
          total={totalBugs}
          open={openBugs}
          inProgress={inProgressBugs}
          testing={testingBugs}
          resolved={resolvedBugs}
          closed={closedBugs}
          loading={loading}
          error={error}
        />

        {/* Priority Breakdown */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Layers size={18} color="#2563eb" />
              <span>Priority Distribution</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Defect Severity</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1rem' }}>
            {/* Critical */}
            <div style={{ padding: '1rem', backgroundColor: '#fef2f2', border: '1px solid #fee2e2', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase' }}>
                Critical
              </div>
              <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#991b1b', margin: '0.25rem 0' }}>
                {priorityDist.Critical}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#ef4444' }}>Immediate resolution required</span>
            </div>

            {/* High */}
            <div style={{ padding: '1rem', backgroundColor: '#fff7ed', border: '1px solid #ffedd5', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#c2410c', textTransform: 'uppercase' }}>
                High
              </div>
              <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#ea580c', margin: '0.25rem 0' }}>
                {priorityDist.High}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#f97316' }}>High priority bugs</span>
            </div>

            {/* Medium */}
            <div style={{ padding: '1rem', backgroundColor: '#fefce8', border: '1px solid #fef9c3', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#a16207', textTransform: 'uppercase' }}>
                Medium
              </div>
              <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#ca8a04', margin: '0.25rem 0' }}>
                {priorityDist.Medium}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#eab308' }}>Standard defect queue</span>
            </div>

            {/* Low */}
            <div style={{ padding: '1rem', backgroundColor: '#f0f9ff', border: '1px solid #e0f2fe', borderRadius: '10px' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase' }}>
                Low
              </div>
              <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0284c7', margin: '0.25rem 0' }}>
                {priorityDist.Low}
              </div>
              <span style={{ fontSize: '0.75rem', color: '#0ea5e9' }}>Minor or cosmetic issues</span>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* Milestone 3: Defect Trend Visualization & Quality KPIs */}
      {/* ======================================================== */}
      <div style={{ marginBottom: '2rem' }}>
        {/* Quality Metrics KPI Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '1rem',
            marginBottom: '1.25rem',
          }}
        >
          {/* Defect Density */}
          <div
            className="card"
            style={{
              padding: '1.15rem',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
              Defect Density
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#2563eb' }}>
              {analytics?.defect_density !== null && analytics?.defect_density !== undefined ? analytics.defect_density : 'N/A'}{' '}
              {analytics?.defect_density !== null && analytics?.defect_density !== undefined && (
                <span style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)' }}>/ module</span>
              )}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
              {analytics?.defect_density_per_kloc !== null && analytics?.defect_density_per_kloc !== undefined
                ? `${analytics.defect_density_per_kloc} defects / kLOC`
                : 'kLOC: N/A (code size unconfigured)'}
            </div>
          </div>

          {/* Average Resolution Time (MTTR) */}
          <div
            className="card"
            style={{
              padding: '1.15rem',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
              Avg Resolution Time (MTTR)
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#b45309' }}>
              {analytics?.avg_resolution_time_hours !== null && analytics?.avg_resolution_time_hours !== undefined ? (
                <>
                  {analytics.avg_resolution_time_hours}{' '}
                  <span style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)' }}>hrs</span>
                </>
              ) : (
                'N/A'
              )}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
              {analytics?.avg_resolution_time_days !== null && analytics?.avg_resolution_time_days !== undefined
                ? `${analytics.avg_resolution_time_days} days average turnaround`
                : 'No resolved issue timestamps yet'}
            </div>
          </div>

          {/* Resolution Rate */}
          <div
            className="card"
            style={{
              padding: '1.15rem',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
              Resolved vs Pending
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#047857' }}>
              {analytics?.resolution_rate ?? 0}%
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
              {analytics?.resolved_and_closed ?? 0} resolved • {analytics?.pending_issues ?? 0} pending
            </div>
          </div>

          {/* Software Quality Health Index */}
          <div
            className="card"
            style={{
              padding: '1.15rem',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
              Software Quality Index
            </div>
            <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#7c3aed' }}>
              {analytics?.software_quality_index !== null && analytics?.software_quality_index !== undefined
                ? `${analytics.software_quality_index}%`
                : 'N/A'}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#16a34a', fontWeight: 600, marginTop: '0.25rem' }}>
              Reopen Rate: {analytics?.reopen_rate ?? 0}% ({analytics?.reopened_issues_count ?? 0} reopened)
            </div>
          </div>
        </div>

        {/* Milestone 3 Charts: Bar Chart & Line Chart */}
        <div className="grid-2" style={{ marginBottom: '1.25rem' }}>
          {/* Chart B: Severity-wise Issues Bar Chart */}
          <div className="card" style={{ height: '340px', display: 'flex', flexDirection: 'column' }}>
            <div className="card-header" style={{ marginBottom: '0.75rem' }}>
              <h3 className="card-title">
                <BarChart3 size={18} color="#2563eb" />
                <span>Severity-wise Issue Distribution</span>
              </h3>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Bar Chart</span>
            </div>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <Bar data={severityBarData} options={severityBarOptions} />
            </div>
          </div>

          {/* Chart C: Monthly Defect Trends Line Chart */}
          <div className="card" style={{ height: '340px', display: 'flex', flexDirection: 'column' }}>
            <div className="card-header" style={{ marginBottom: '0.75rem' }}>
              <h3 className="card-title">
                <TrendingUp size={18} color="#10b981" />
                <span>Monthly Defect Trends</span>
              </h3>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Line Chart</span>
            </div>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <Line data={trendLineData} options={trendLineOptions} />
            </div>
          </div>
        </div>

        {/* Chart D & E: Project Performance & Developer Performance */}
        <div className="grid-2">
          <div className="card" style={{ height: '340px', display: 'flex', flexDirection: 'column' }}>
            <div className="card-header" style={{ marginBottom: '0.75rem' }}>
              <h3 className="card-title">
                <Layers size={18} color="#3b82f6" />
                <span>Project Performance</span>
              </h3>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Across Modules / Projects</span>
            </div>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              {projectBreakdown.length === 0 ? (
                <div style={{ textAlign: 'center', paddingTop: '4rem', color: 'var(--text-secondary)' }}>No project data available for selected filters.</div>
              ) : (
                <Bar data={projectPerfBarData} options={groupedBarOptions} />
              )}
            </div>
          </div>

          <div className="card" style={{ height: '340px', display: 'flex', flexDirection: 'column' }}>
            <div className="card-header" style={{ marginBottom: '0.75rem' }}>
              <h3 className="card-title">
                <Users size={18} color="#6366f1" />
                <span>Developer Performance</span>
              </h3>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Assigned vs Resolved</span>
            </div>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              {devBreakdown.length === 0 ? (
                <div style={{ textAlign: 'center', paddingTop: '4rem', color: 'var(--text-secondary)' }}>No developer assignment records available.</div>
              ) : (
                <Bar data={devPerfBarData} options={groupedBarOptions} />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Issues Table with Assignment & Filters */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="card-header" style={{ padding: '1.25rem 1.5rem', marginBottom: 0 }}>
          <h3 className="card-title">
            <Bug size={18} color="#2563eb" />
            <span>Recent Defects</span>
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Link to="/issues" className="btn btn-secondary btn-sm">
              View All ({totalBugs})
            </Link>
          </div>
        </div>

        {/* Filter Toolbar (Assigned, Unassigned, Developer, Priority, Status) */}
        <div
          style={{
            padding: '0.75rem 1.25rem',
            backgroundColor: 'var(--bg-secondary)',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '0.625rem',
            fontSize: '0.825rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
            <Filter size={14} color="#2563eb" />
            <span>Filters:</span>
          </div>

          {/* Assignment Filter */}
          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '135px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterAssignment}
            onChange={(e) => setFilterAssignment(e.target.value)}
          >
            <option value="ALL">Assignment: All</option>
            <option value="assigned">Assigned Only</option>
            <option value="unassigned">Unassigned Only</option>
          </select>

          {/* Developer Filter */}
          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '145px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterDeveloper}
            onChange={(e) => setFilterDeveloper(e.target.value)}
          >
            <option value="ALL">Developer: All</option>
            {developers.map((dev) => (
              <option key={dev.id} value={dev.id}>
                👤 @{dev.username}
              </option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '120px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="ALL">Status: All</option>
            <option value="Open">Open</option>
            <option value="In Progress">In Progress</option>
            <option value="Resolved">Resolved</option>
            <option value="Closed">Closed</option>
          </select>

          {/* Priority Filter */}
          <select
            className="form-select"
            style={{ width: 'auto', minWidth: '120px', padding: '0.3rem 0.55rem', fontSize: '0.8rem' }}
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
          >
            <option value="ALL">Priority: All</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          {/* Reset Filters */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="btn btn-secondary btn-sm"
              style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}

          {tableLoading && (
            <span style={{ fontSize: '0.75rem', color: '#2563eb', marginLeft: 'auto', fontWeight: 600 }}>
              Filtering...
            </span>
          )}
        </div>

        {recentBugs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
            <p>No defects matched the selected criteria.</p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="btn btn-secondary btn-sm"
                style={{ marginTop: '0.75rem' }}
              >
                Clear Filters
              </button>
            ) : (
              <Link to="/issues/create" className="btn btn-primary btn-sm" style={{ marginTop: '0.75rem' }}>
                Report the first defect
              </Link>
            )}
          </div>
        ) : (
          <div className="table-responsive" style={{ border: 'none', borderRadius: 0 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '70px' }}>ID</th>
                  <th>Title</th>
                  <th style={{ width: '120px' }}>Priority</th>
                  <th style={{ width: '130px' }}>Status</th>
                  <th style={{ width: '210px' }}>Assignee</th>
                  <th style={{ width: '160px' }}>Sprint Duration</th>
                  <th style={{ width: '110px', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {recentBugs.map((bug) => (
                  <tr key={bug.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: '#2563eb' }}>
                      #{bug.id}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelectedBugDetails(bug)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                        }}
                      >
                        {bug.title}
                      </button>
                      <div
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--text-secondary)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: '380px',
                        }}
                      >
                        {bug.description}
                      </div>
                    </td>
                    <td>
                      <PriorityBadge priority={bug.priority} />
                    </td>
                    <td>
                      <StatusBadge status={bug.status} />
                    </td>
                    <td>
                      {isAuthorizedToAssign ? (
                        <div style={{ position: 'relative', maxWidth: '210px' }}>
                          <select
                            value={bug.assigned_to || ''}
                            onChange={(e) => handleAssign(bug.id, e.target.value)}
                            disabled={assigningBugId === bug.id}
                            className="form-select"
                            style={{
                              fontSize: '0.8rem',
                              padding: '0.35rem 0.55rem',
                              fontWeight: 600,
                              color: bug.assigned_to ? '#1e40af' : '#475569',
                              backgroundColor: bug.assigned_to ? '#eff6ff' : '#f8fafc',
                              border: bug.assigned_to ? '1px solid #bfdbfe' : '1px dashed #cbd5e1',
                              borderRadius: '6px',
                              cursor: assigningBugId === bug.id ? 'wait' : 'pointer',
                              width: '100%',
                            }}
                            title="Click to assign or reassign developer"
                          >
                            <option value="">
                              {bug.assigned_to ? '✕ Unassign (None)' : '+ Assign Developer'}
                            </option>
                            {developers.map((dev) => (
                              <option key={dev.id} value={dev.id}>
                                👤 {dev.username}
                              </option>
                            ))}
                          </select>
                          {assigningBugId === bug.id && (
                            <span
                              style={{
                                position: 'absolute',
                                right: '28px',
                                top: '50%',
                                transform: 'translateY(-50%)',
                                fontSize: '0.7rem',
                                color: '#2563eb',
                                fontWeight: 700,
                              }}
                            >
                              Saving...
                            </span>
                          )}
                        </div>
                      ) : (
                        <div>
                          {bug.assigned_to ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                padding: '0.25rem 0.55rem',
                                backgroundColor: '#eff6ff',
                                color: '#1e40af',
                                borderRadius: '6px',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                border: '1px solid #bfdbfe',
                              }}
                            >
                              <User size={13} />
                              <span>@{getDevUsername(bug.assigned_to, bug.assigned_to_username)}</span>
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic' }}>
                              Unassigned
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      {(() => {
                        const duration = getSprintDurationInfo(bug);
                        if (!duration) return null;
                        return (
                          <span
                            style={{
                              color: duration.isOverdue
                                ? (isDark ? '#f87171' : '#dc2626')
                                : (isDark ? '#4ade80' : '#16a34a'),
                              fontWeight: 600,
                              fontSize: '0.85rem',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {duration.text}
                          </span>
                        );
                      })()}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedBugDetails(bug)}
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <Eye size={13} />
                        <span>Details</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Defect Details Modal */}
      {selectedBugDetails && (
        <Modal
          isOpen={!!selectedBugDetails}
          onClose={() => setSelectedBugDetails(null)}
          title={`Defect #${selectedBugDetails.id}`}
          maxWidth="620px"
        >
          <div>
            {/* Title & Status Bar */}
            <div style={{ marginBottom: '1.25rem' }}>
              <h4 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.75rem', lineHeight: 1.3 }}>
                {selectedBugDetails.title}
              </h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                <StatusBadge status={selectedBugDetails.status} />
                <PriorityBadge priority={selectedBugDetails.priority} />
                {selectedBugDetails.assigned_to ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.25rem 0.65rem',
                      backgroundColor: '#eff6ff',
                      color: '#1e40af',
                      borderRadius: '6px',
                      fontSize: '0.825rem',
                      fontWeight: 600,
                      border: '1px solid #bfdbfe',
                    }}
                  >
                    <UserCheck size={14} />
                    <span>Assigned Developer: @{getDevUsername(selectedBugDetails.assigned_to, selectedBugDetails.assigned_to_username)}</span>
                  </span>
                ) : (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.25rem 0.65rem',
                      backgroundColor: '#f1f5f9',
                      color: '#64748b',
                      borderRadius: '6px',
                      fontSize: '0.825rem',
                      fontWeight: 600,
                    }}
                  >
                    Unassigned
                  </span>
                )}
              </div>
            </div>

            {/* Description Section */}
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem', letterSpacing: '0.05em' }}>
                Defect Description
              </div>
              <div
                style={{
                  padding: '1rem',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  fontSize: '0.9rem',
                  lineHeight: 1.6,
                  color: '#334155',
                  maxHeight: '220px',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {selectedBugDetails.description || 'No description provided.'}
              </div>
            </div>

            {/* In-Modal Assignment Option for Authorized Roles */}
            {isAuthorizedToAssign && (
              <div
                style={{
                  marginBottom: '1.5rem',
                  padding: '1rem',
                  backgroundColor: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: '8px',
                }}
              >
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#166534', marginBottom: '0.35rem' }}>
                  Assign / Reassign Developer:
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <select
                    value={selectedBugDetails.assigned_to || ''}
                    onChange={(e) => handleAssign(selectedBugDetails.id, e.target.value)}
                    disabled={assigningBugId === selectedBugDetails.id}
                    className="form-select"
                    style={{ flex: 1, fontSize: '0.875rem' }}
                  >
                    <option value="">✕ Unassign Defect</option>
                    {developers.map((dev) => (
                      <option key={dev.id} value={dev.id}>
                        👤 @{dev.username} ({dev.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Modal Actions */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: '1rem',
                borderTop: '1px solid #e2e8f0',
              }}
            >
              <Link
                to={`/issues/${selectedBugDetails.id}`}
                className="btn btn-primary btn-sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <span>Full Defect Thread</span>
                <ArrowRight size={14} />
              </Link>
              <button
                type="button"
                onClick={() => setSelectedBugDetails(null)}
                className="btn btn-secondary btn-sm"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default DashboardPage;
