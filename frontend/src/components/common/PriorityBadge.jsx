import React from 'react';
import { ArrowDown, Minus, ArrowUp, Flame, AlertCircle } from 'lucide-react';

export const PriorityBadge = ({ priority }) => {
  const getBadgeConfig = (priorityStr) => {
    switch (priorityStr) {
      case 'P4':
      case 'Low':
        return {
          className: 'badge-priority-low',
          icon: <ArrowDown size={12} />,
          label: priorityStr === 'P4' ? 'P4 - Low' : 'Low',
        };
      case 'P3':
      case 'Medium':
        return {
          className: 'badge-priority-medium',
          icon: <Minus size={12} />,
          label: priorityStr === 'P3' ? 'P3 - Medium' : 'Medium',
        };
      case 'P2':
      case 'High':
        return {
          className: 'badge-priority-high',
          icon: <ArrowUp size={12} />,
          label: priorityStr === 'P2' ? 'P2 - High' : 'High',
        };
      case 'P1':
      case 'Critical':
        return {
          className: 'badge-priority-critical',
          icon: <Flame size={12} />,
          label: priorityStr === 'P1' ? 'P1 - Critical' : 'Critical',
        };
      default:
        return {
          className: 'badge-priority-medium',
          icon: <Minus size={12} />,
          label: priorityStr || 'Medium',
        };
    }
  };

  const { className, icon, label } = getBadgeConfig(priority);

  return (
    <span className={`badge ${className}`}>
      {icon}
      <span>{label}</span>
    </span>
  );
};

export default PriorityBadge;
