import React from 'react';
import { ShieldCheck, Briefcase, Code2, CheckCheck } from 'lucide-react';

export const RoleBadge = ({ role }) => {
  const getRoleConfig = (roleStr) => {
    switch (roleStr) {
      case 'Admin':
        return {
          className: 'badge-role-admin',
          icon: <ShieldCheck size={13} />,
          label: 'Admin',
        };
      case 'Project Manager':
        return {
          className: 'badge-role-pm',
          icon: <Briefcase size={13} />,
          label: 'Project Manager',
        };
      case 'Developer':
        return {
          className: 'badge-role-dev',
          icon: <Code2 size={13} />,
          label: 'Developer',
        };
      case 'Tester':
        return {
          className: 'badge-role-tester',
          icon: <CheckCheck size={13} />,
          label: 'Tester',
        };
      default:
        return {
          className: 'badge-role-dev',
          icon: <Code2 size={13} />,
          label: roleStr || 'Member',
        };
    }
  };

  const { className, icon, label } = getRoleConfig(role);

  return (
    <span className={`badge ${className}`}>
      {icon}
      <span>{label}</span>
    </span>
  );
};

export default RoleBadge;
