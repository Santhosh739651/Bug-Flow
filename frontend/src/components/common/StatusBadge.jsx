import React from 'react';
import { CircleDot, Clock, CheckCircle2, CheckSquare, FlaskConical } from 'lucide-react';

export const StatusBadge = ({ status }) => {
  const getBadgeConfig = (statusStr) => {
    switch (statusStr) {
      case 'Open':
        return {
          className: 'badge-status-open',
          icon: <CircleDot size={13} />,
          label: 'Open',
        };
      case 'In Progress':
        return {
          className: 'badge-status-in-progress',
          icon: <Clock size={13} />,
          label: 'In Progress',
        };
      case 'Testing':
        return {
          className: 'badge-status-testing',
          icon: <FlaskConical size={13} />,
          label: 'Testing',
        };
      case 'Resolved':
        return {
          className: 'badge-status-resolved',
          icon: <CheckCircle2 size={13} />,
          label: 'Resolved',
        };
      case 'Closed':
        return {
          className: 'badge-status-closed',
          icon: <CheckSquare size={13} />,
          label: 'Closed',
        };
      default:
        return {
          className: 'badge-status-closed',
          icon: <CircleDot size={13} />,
          label: statusStr || 'Unknown',
        };
    }
  };

  const { className, icon, label } = getBadgeConfig(status);

  return (
    <span className={`badge ${className}`}>
      {icon}
      <span>{label}</span>
    </span>
  );
};

export default StatusBadge;
