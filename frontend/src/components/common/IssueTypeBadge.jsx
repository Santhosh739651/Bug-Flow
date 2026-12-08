import React from 'react';
import { Bug, Sparkles, TrendingUp, Wrench } from 'lucide-react';

export const IssueTypeBadge = ({ type }) => {
  const getTypeConfig = (typeStr) => {
    switch (typeStr) {
      case 'Feature Request':
      case 'Feature':
        return {
          className: 'badge-type-feature',
          icon: <Sparkles size={12} />,
          label: 'Feature Request',
        };
      case 'Enhancement':
        return {
          className: 'badge-type-enhancement',
          icon: <TrendingUp size={12} />,
          label: 'Enhancement',
        };
      case 'Technical Debt':
        return {
          className: 'badge-type-debt',
          icon: <Wrench size={12} />,
          label: 'Technical Debt',
        };
      case 'Bug':
      default:
        return {
          className: 'badge-type-bug',
          icon: <Bug size={12} />,
          label: typeStr || 'Bug',
        };
    }
  };

  const { className, icon, label } = getTypeConfig(type);

  return (
    <span className={`badge ${className}`}>
      {icon}
      <span>{label}</span>
    </span>
  );
};

export default IssueTypeBadge;
