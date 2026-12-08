import React from 'react';
import { Chart as ChartJS, ArcElement, Tooltip } from 'chart.js';
import { Doughnut } from 'react-chartjs-2';
import { PieChart, AlertCircle } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

// Register Chart.js elements
ChartJS.register(ArcElement, Tooltip);

/**
 * IssueStatusChart - Doughnut chart displaying defect status distribution.
 *
 * Status Colors:
 * - Open: Red (#ef4444)
 * - In Progress: Yellow/Orange (#f59e0b)
 * - Resolved: Green (#10b981)
 * - Closed: Gray (#64748b)
 */
export const IssueStatusChart = ({
  total = 0,
  open = 0,
  inProgress = 0,
  testing = 0,
  resolved = 0,
  closed = 0,
  loading = false,
  error = null,
}) => {
  const { isDark } = useTheme();
  const hasData = total > 0;

  const statusItems = [
    { label: 'Open', count: open, color: '#ef4444', hoverColor: '#dc2626' },
    { label: 'In Progress', count: inProgress, color: '#f59e0b', hoverColor: '#d97706' },
    { label: 'Testing', count: testing, color: '#8b5cf6', hoverColor: '#7c3aed' },
    { label: 'Resolved', count: resolved, color: '#10b981', hoverColor: '#059669' },
    { label: 'Closed', count: closed, color: '#64748b', hoverColor: '#475569' },
  ];

  const chartData = {
    labels: statusItems.map((item) => item.label),
    datasets: [
      {
        data: hasData
          ? statusItems.map((item) => item.count)
          : [1], // subtle ring placeholder when 0 issues
        backgroundColor: hasData
          ? statusItems.map((item) => item.color)
          : [isDark ? '#383838' : '#e2e8f0'],
        hoverBackgroundColor: hasData
          ? statusItems.map((item) => item.hoverColor)
          : [isDark ? '#383838' : '#e2e8f0'],
        borderWidth: hasData ? 2 : 0,
        borderColor: isDark ? '#242424' : '#ffffff',
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '72%',
    plugins: {
      legend: {
        display: false, // Custom beside-chart legend provides detailed counts and badges
      },
      tooltip: {
        enabled: hasData,
        backgroundColor: isDark ? '#1e1e1e' : '#0f172a',
        titleColor: '#ffffff',
        bodyColor: isDark ? '#e2e8f0' : '#ffffff',
        borderColor: isDark ? '#383838' : 'transparent',
        borderWidth: isDark ? 1 : 0,
        titleFont: { size: 13, weight: 'bold' },
        bodyFont: { size: 12 },
        padding: 10,
        cornerRadius: 8,
        callbacks: {
          label: (context) => {
            const label = context.label || '';
            const value = context.parsed || 0;
            const pct = total > 0 ? Math.round((value / total) * 100) : 0;
            return ` ${label}: ${value} (${pct}%)`;
          },
        },
      },
    },
    animation: {
      animateScale: true,
      animateRotate: true,
      duration: 800,
    },
  };

  if (error) {
    return (
      <div className="card" style={{ height: '100%' }}>
        <div className="card-header">
          <h3 className="card-title">
            <PieChart size={18} color="#2563eb" />
            <span>Issue Status Overview</span>
          </h3>
        </div>
        <div className="alert alert-danger" style={{ margin: '1rem 0' }}>
          <AlertCircle size={18} />
          <span>Failed to load status chart: {error}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="card-header">
        <h3 className="card-title">
          <PieChart size={18} color="#2563eb" />
          <span>Issue Status Overview</span>
        </h3>
        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Live Backend DB</span>
      </div>

      {loading ? (
        <div style={{ padding: '3rem 1rem', textAlign: 'center', color: '#64748b' }}>
          <span>Loading issue metrics...</span>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1.5rem',
            padding: '0.5rem 0',
            flex: 1,
          }}
        >
          {/* Doughnut Chart Canvas with Center Count Display */}
          <div
            style={{
              position: 'relative',
              width: '190px',
              height: '190px',
              margin: '0 auto',
              flexShrink: 0,
            }}
          >
            <Doughnut data={chartData} options={chartOptions} />

            {/* Total Issues count in the center of the doughnut */}
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                textAlign: 'center',
                pointerEvents: 'none',
                userSelect: 'none',
              }}
            >
              <div
                style={{
                  fontSize: '1.75rem',
                  fontWeight: 800,
                  color: 'var(--text-primary)',
                  lineHeight: 1,
                  letterSpacing: '-0.02em',
                }}
              >
                {total}
              </div>
              <div
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  color: 'var(--text-secondary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  marginTop: '0.25rem',
                }}
              >
                Total Issues
              </div>
            </div>
          </div>

          {/* Legend Beside the Chart with status and issue counts */}
          <div
            style={{
              flex: '1 1 200px',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
            }}
          >
            {statusItems.map((item) => {
              const percentage = total > 0 ? Math.round((item.count / total) * 100) : 0;
              return (
                <div
                  key={item.label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.45rem 0.75rem',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    transition: 'background-color 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        backgroundColor: item.color,
                        flexShrink: 0,
                        boxShadow: `0 0 0 2px ${item.color}22`,
                      }}
                    />
                    <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {item.label}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {item.count}
                    </span>
                    <span
                      style={{
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary)',
                        minWidth: '36px',
                        textAlign: 'right',
                      }}
                    >
                      {percentage}%
                    </span>
                  </div>
                </div>
              );
            })}

            {!hasData && (
              <div
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--text-secondary)',
                  textAlign: 'center',
                  marginTop: '0.25rem',
                  fontStyle: 'italic',
                }}
              >
                No issues recorded in the database yet.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default IssueStatusChart;
