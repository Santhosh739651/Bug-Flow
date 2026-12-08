import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import bugService from '../../services/bugService';
import StatusBadge from '../../components/common/StatusBadge';
import PriorityBadge from '../../components/common/PriorityBadge';
import IssueTypeBadge from '../../components/common/IssueTypeBadge';
import SeverityBadge from '../../components/common/SeverityBadge';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import Modal from '../../components/common/Modal';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import {
  Bug,
  Plus,
  Search,
  Filter,
  Trash2,
  Edit,
  Eye,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  FolderKanban,
  Layers,
  ExternalLink,
} from 'lucide-react';

export const IssuesListPage = () => {
  const { user, canDelete, canAssign, canEditAnyBug } = useAuth();
  const { showToast } = useToast();

  const [bugs, setBugs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters & Pagination state (Milestone 1 + Milestone 2)
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [skip, setSkip] = useState(0);
  const [limit, setLimit] = useState(10);

  // Modals state
  const [deleteModalBug, setDeleteModalBug] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const [assignModalBug, setAssignModalBug] = useState(null);
  const [assignDeveloperId, setAssignDeveloperId] = useState('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [developers, setDevelopers] = useState([]);

  const fetchBugs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await bugService.getBugs({
        status: statusFilter,
        priority: priorityFilter,
        issue_type: typeFilter,
        severity: severityFilter,
        search,
        skip,
        limit,
      });
      setBugs(data);
    } catch (err) {
      setError(err.message || 'Failed to load issues.');
      showToast(err.message || 'Error loading issues', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, typeFilter, severityFilter, search, skip, limit, showToast]);

  useEffect(() => {
    fetchBugs();
  }, [fetchBugs]);

  useEffect(() => {
    // Load developer list for assignment modal
    if (canAssign) {
      bugService
        .getDevelopers()
        .then(setDevelopers)
        .catch(() => {});
    }
  }, [canAssign]);

  // Handle Search Input with debounce or on submit
  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setSkip(0);
    fetchBugs();
  };

  // Handle Delete Bug
  const handleDeleteConfirm = async () => {
    if (!deleteModalBug) return;
    setDeleteLoading(true);
    try {
      await bugService.deleteBug(deleteModalBug.id);
      showToast(`Bug #${deleteModalBug.id} was successfully deleted.`, 'success');
      setDeleteModalBug(null);
      fetchBugs();
    } catch (err) {
      showToast(err.message || 'Failed to delete issue.', 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  // Handle Assign Bug
  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!assignModalBug) return;

    setAssignLoading(true);
    try {
      await bugService.assignBug(assignModalBug.id, assignDeveloperId);
      showToast(
        assignDeveloperId
          ? `Bug #${assignModalBug.id} assigned to Developer ID #${assignDeveloperId}`
          : `Bug #${assignModalBug.id} unassigned.`,
        'success'
      );
      setAssignModalBug(null);
      setAssignDeveloperId('');
      fetchBugs();
    } catch (err) {
      showToast(err.message || 'Failed to assign bug.', 'error');
    } finally {
      setAssignLoading(false);
    }
  };

  return (
    <div>
      {/* Header & New Issue Action */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.5rem',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Issues & Defect Tracking
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
            Comprehensive list of software defects, enhancement requests, and sprint assignments
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          <button
            onClick={fetchBugs}
            className="btn btn-secondary btn-sm"
            title="Refresh Issues"
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>

          <Link to="/issues/create" className="btn btn-primary">
            <Plus size={18} />
            <span>Report New Defect</span>
          </Link>
        </div>
      </div>

      {/* Filter and Search Bar (Day 1 Classification & Prioritization Filters) */}
      <div className="card" style={{ marginBottom: '1.5rem', padding: '1.25rem' }}>
        <form
          onSubmit={handleSearchSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center' }}
        >
          {/* Search Input */}
          <div style={{ flex: '1 1 200px', position: 'relative' }}>
            <Search
              size={18}
              style={{
                position: 'absolute',
                left: '0.85rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#94a3b8',
              }}
            />
            <input
              type="text"
              className="form-input"
              style={{ paddingLeft: '2.5rem' }}
              placeholder="Search title, desc, module..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {/* Issue Type Filter (Day 1) */}
          <div style={{ minWidth: '150px' }}>
            <select
              className="form-select"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setSkip(0);
              }}
            >
              <option value="ALL">All Types</option>
              <option value="Bug">Bug</option>
              <option value="Feature Request">Feature Request</option>
              <option value="Enhancement">Enhancement</option>
              <option value="Technical Debt">Technical Debt</option>
            </select>
          </div>

          {/* Severity Filter (Day 1) */}
          <div style={{ minWidth: '140px' }}>
            <select
              className="form-select"
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value);
                setSkip(0);
              }}
            >
              <option value="ALL">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>

          {/* Priority Filter */}
          <div style={{ minWidth: '140px' }}>
            <select
              className="form-select"
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setSkip(0);
              }}
            >
              <option value="ALL">All Priorities</option>
              <option value="P1">P1 (Immediate)</option>
              <option value="P2">P2 (Soon)</option>
              <option value="P3">P3 (Possible)</option>
              <option value="P4">P4 (Low)</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>

          {/* Status Filter (Day 4 includes Testing) */}
          <div style={{ minWidth: '140px' }}>
            <select
              className="form-select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setSkip(0);
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Testing">Testing</option>
              <option value="Resolved">Resolved</option>
              <option value="Closed">Closed</option>
            </select>
          </div>

          {/* Limit selector */}
          <div style={{ minWidth: '110px' }}>
            <select
              className="form-select"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setSkip(0);
              }}
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>

          <button type="submit" className="btn btn-secondary">
            <Filter size={16} />
            <span>Filter</span>
          </button>
        </form>
      </div>

      {/* Issues Table Card (Day 1 Display Output) */}
      <div className="card">
        {loading ? (
          <LoadingSpinner message="Fetching defects from PostgreSQL..." />
        ) : error ? (
          <div className="alert alert-danger">
            <strong>Failed to load issues:</strong> {error}
          </div>
        ) : bugs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3.5rem 1rem', color: '#64748b' }}>
            <Bug size={40} color="#cbd5e1" style={{ marginBottom: '1rem' }} />
            <h3 style={{ fontSize: '1.1rem', fontWeight: 600, color: '#334155' }}>
              No defects match the selected filters
            </h3>
            <p style={{ fontSize: '0.875rem', marginTop: '0.25rem' }}>
              Try adjusting your search criteria or report a new defect.
            </p>
            <div style={{ marginTop: '1.25rem' }}>
              <button
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                  setPriorityFilter('ALL');
                  setTypeFilter('ALL');
                  setSeverityFilter('ALL');
                  setSkip(0);
                }}
                className="btn btn-secondary btn-sm"
              >
                Reset Filters
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '65px' }}>ID</th>
                    <th>Defect Summary</th>
                    <th style={{ width: '135px' }}>Type</th>
                    <th style={{ width: '110px' }}>Severity</th>
                    <th style={{ width: '120px' }}>Priority</th>
                    <th style={{ width: '125px' }}>Status</th>
                    <th style={{ width: '120px' }}>Sprint</th>
                    <th style={{ width: '125px' }}>Assignee</th>
                    <th style={{ width: '150px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bugs.map((bug) => {
                    const canEditThisBug =
                      canEditAnyBug || (user?.role === 'Developer' && bug.assigned_to === user?.id);

                    return (
                      <tr key={bug.id}>
                        <td
                          style={{
                            fontFamily: 'var(--font-mono)',
                            fontWeight: 700,
                            color: '#2563eb',
                          }}
                        >
                          #{bug.id}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Link
                              to={`/issues/${bug.id}`}
                              style={{
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                                display: 'inline-block',
                              }}
                            >
                              {bug.title}
                            </Link>
                            {bug.affected_module && (
                              <span
                                style={{
                                  fontSize: '0.7rem',
                                  padding: '0.15rem 0.45rem',
                                  backgroundColor: '#f1f5f9',
                                  color: '#475569',
                                  borderRadius: '4px',
                                  fontWeight: 500,
                                }}
                              >
                                {bug.affected_module}
                              </span>
                            )}
                            {bug.github_issue_number && bug.github_issue_url ? (
                              <a
                                href={bug.github_issue_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Open GitHub Issue #${bug.github_issue_number} (${bug.github_sync_status || 'synced'})`}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  fontSize: '0.7rem',
                                  padding: '0.15rem 0.45rem',
                                  backgroundColor: '#ecfdf5',
                                  color: '#047857',
                                  border: '1px solid #a7f3d0',
                                  borderRadius: '4px',
                                  fontWeight: 600,
                                  textDecoration: 'none',
                                }}
                              >
                                <span>GH #{bug.github_issue_number}</span>
                                <ExternalLink size={10} />
                              </a>
                            ) : bug.github_sync_status && bug.github_sync_status !== 'synced' ? (
                              <span
                                title={bug.github_sync_message || 'GitHub issue sync pending/failed'}
                                style={{
                                  fontSize: '0.68rem',
                                  padding: '0.15rem 0.4rem',
                                  backgroundColor: bug.github_sync_status === 'failed' ? '#fee2e2' : '#fef3c7',
                                  color: bug.github_sync_status === 'failed' ? '#991b1b' : '#92400e',
                                  borderRadius: '4px',
                                  fontWeight: 600,
                                }}
                              >
                                GH: {bug.github_sync_status === 'auth_required' ? 'Auth Required' : bug.github_sync_status === 'rate_limited' ? 'Rate Limited' : 'Sync Failed'}
                              </span>
                            ) : null}
                          </div>
                          <div
                            style={{
                              fontSize: '0.8rem',
                              color: '#64748b',
                              maxWidth: '380px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginTop: '2px',
                            }}
                          >
                            {bug.description}
                          </div>
                        </td>
                        <td>
                          <IssueTypeBadge type={bug.issue_type} />
                        </td>
                        <td>
                          <SeverityBadge severity={bug.severity} />
                        </td>
                        <td>
                          <PriorityBadge priority={bug.priority} />
                        </td>
                        <td>
                          <StatusBadge status={bug.status} />
                        </td>
                        <td>
                          {bug.sprint_name ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                fontSize: '0.75rem',
                                color: '#2563eb',
                                backgroundColor: '#eff6ff',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '6px',
                                fontWeight: 600,
                              }}
                            >
                              <FolderKanban size={12} />
                              {bug.sprint_name}
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Backlog</span>
                          )}
                        </td>
                        <td>
                          {bug.assigned_to ? (
                            <span
                              style={{
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                color: '#1e293b',
                              }}
                            >
                              {bug.assigned_to_username
                                ? `@${bug.assigned_to_username}`
                                : `Dev #${bug.assigned_to}`}
                            </span>
                          ) : (
                            <span
                              style={{
                                fontSize: '0.8rem',
                                color: '#94a3b8',
                                fontStyle: 'italic',
                              }}
                            >
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div
                            style={{
                              display: 'inline-flex',
                              gap: '0.35rem',
                              alignItems: 'center',
                            }}
                          >
                            {/* View Details */}
                            <Link
                              to={`/issues/${bug.id}`}
                              className="btn btn-secondary btn-sm"
                              title="View Details, Attachments & Comments"
                              style={{ padding: '0.35rem 0.5rem' }}
                            >
                              <Eye size={15} />
                            </Link>

                            {/* Edit (if authorized) */}
                            {canEditThisBug && (
                              <Link
                                to={`/issues/${bug.id}/edit`}
                                className="btn btn-secondary btn-sm"
                                title="Edit Defect"
                                style={{ padding: '0.35rem 0.5rem' }}
                              >
                                <Edit size={15} />
                              </Link>
                            )}

                            {/* Assign (Admin & PM only) */}
                            {canAssign && (
                              <button
                                onClick={() => {
                                  setAssignModalBug(bug);
                                  setAssignDeveloperId(bug.assigned_to || '');
                                }}
                                className="btn btn-secondary btn-sm"
                                title="Assign to Developer"
                                style={{ padding: '0.35rem 0.5rem' }}
                              >
                                <UserCheck size={15} />
                              </button>
                            )}

                            {/* Delete (Admin & PM only) */}
                            {canDelete && (
                              <button
                                onClick={() => setDeleteModalBug(bug)}
                                className="btn btn-danger btn-sm"
                                title="Delete Defect"
                                style={{ padding: '0.35rem 0.5rem' }}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '1.25rem',
                paddingTop: '1rem',
                borderTop: '1px solid #f1f5f9',
                fontSize: '0.85rem',
                color: '#64748b',
              }}
            >
              <div>
                Showing records {skip + 1} to {skip + bugs.length}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={skip === 0 || loading}
                  onClick={() => setSkip(Math.max(0, skip - limit))}
                >
                  <ChevronLeft size={16} />
                  <span>Previous</span>
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={bugs.length < limit || loading}
                  onClick={() => setSkip(skip + limit)}
                >
                  <span>Next</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteModalBug && (
        <ConfirmDialog
          isOpen={!!deleteModalBug}
          title={`Delete Defect #${deleteModalBug.id}?`}
          message={`Are you sure you want to permanently delete defect "${deleteModalBug.title}"? This will delete all associated comments, attachments, and activity history.`}
          confirmLabel="Delete Defect"
          confirmVariant="danger"
          loading={deleteLoading}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteModalBug(null)}
        />
      )}

      {/* Assign Modal */}
      {assignModalBug && (
        <Modal
          isOpen={!!assignModalBug}
          title={`Assign Defect #${assignModalBug.id}`}
          onClose={() => setAssignModalBug(null)}
        >
          <form onSubmit={handleAssignSubmit}>
            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#1e293b' }}>
                {assignModalBug.title}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.25rem' }}>
                Currently assigned to:{' '}
                <strong>{assignModalBug.assigned_to_username || 'Unassigned'}</strong>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="devSelect">
                Select Developer
              </label>
              <select
                id="devSelect"
                className="form-select"
                value={assignDeveloperId}
                onChange={(e) => setAssignDeveloperId(e.target.value)}
                disabled={assignLoading}
              >
                <option value="">-- Unassign (Back to Pool) --</option>
                {developers.map((dev) => (
                  <option key={dev.id} value={dev.id}>
                    {dev.username} ({dev.email})
                  </option>
                ))}
              </select>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.75rem',
                marginTop: '1.5rem',
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setAssignModalBug(null)}
                disabled={assignLoading}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={assignLoading}>
                {assignLoading ? 'Assigning...' : 'Confirm Assignment'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default IssuesListPage;
