import React from 'react';
import { Link } from 'react-router-dom';
import { FileQuestion, ArrowLeft } from 'lucide-react';

export const NotFoundPage = () => {
  return (
    <div style={{ textAlign: 'center', padding: '5rem 1rem' }}>
      <div style={{ color: '#94a3b8', display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
        <FileQuestion size={64} />
      </div>
      <h1 style={{ fontSize: '2rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.5rem' }}>
        Page Not Found (404)
      </h1>
      <p style={{ color: '#64748b', maxWidth: '450px', margin: '0 auto 1.5rem auto' }}>
        The requested page does not exist or has been relocated.
      </p>
      <Link to="/" className="btn btn-primary">
        <ArrowLeft size={16} />
        <span>Return to Dashboard</span>
      </Link>
    </div>
  );
};

export default NotFoundPage;
