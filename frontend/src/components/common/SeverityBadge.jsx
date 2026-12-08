import React from 'react';
import { AlertOctagon, AlertTriangle, AlertCircle, Info } from 'lucide-react';

export const SeverityBadge = ({ severity }) => {
  const getSeverityStyle = (sev) => {
    switch (sev) {
      case 'Critical':
        return {
          bg: '#fef2f2',
          color: '#b91c1c',
          border: '#fecaca',
          icon: <AlertOctagon size={12} />,
          label: 'Critical',
        };
      case 'High':
        return {
          bg: '#fff7ed',
          color: '#c2410c',
          border: '#fed7aa',
          icon: <AlertTriangle size={12} />,
          label: 'High',
        };
      case 'Medium':
        return {
          bg: '#fefce8',
          color: '#a16207',
          border: '#fef08a',
          icon: <AlertCircle size={12} />,
          label: 'Medium',
        };
      case 'Low':
      default:
        return {
          bg: '#f0fdf4',
          color: '#15803d',
          border: '#bbf7d0',
          icon: <Info size={12} />,
          label: sev || 'Low',
        };
    }
  };

  const style = getSeverityStyle(severity);

  return (
    <span
      className="badge"
      style={{
        backgroundColor: style.bg,
        color: style.color,
        border: `1px solid ${style.border}`,
      }}
    >
      {style.icon}
      <span>{style.label}</span>
    </span>
  );
};

export default SeverityBadge;
