import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import bugService from '../../services/bugService';
import sprintService from '../../services/sprintService';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { Edit3, ArrowLeft, AlertCircle, Save } from 'lucide-react';

const ALLOWED_NEXT_STATUSES = {
  Open: ['In Progress'],
  'In Progress': ['Testing', 'Open'],
  Testing: ['Resolved', 'In Progress'],
  Resolved: ['Closed', 'In Progress', 'Open'],
  Closed: ['Open'],
};

export const EditIssuePage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, canEditAnyBug } = useAuth();
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('P3');
  const [status, setStatus] = useState('Open');
  const [currentDbStatus, setCurrentDbStatus] = useState('Open');
  const [issueType, setIssueType] = useState('Bug');
  const [severity, setSeverity] = useState('Medium');
  const [affectedModule, setAffectedModule] = useState('General');
  const [businessImpact, setBusinessImpact] = useState('Moderate');
  const [sprintId, setSprintId] = useState('');
  const [sprints, setSprints] = useState([]);
  const [assignedTo, setAssignedTo] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchBugAndSprints = async () => {
      setLoading(true);
      setError('');
      try {
        const [bug, sprintsList] = await Promise.all([
          bugService.getBug(id),
          sprintService.getSprints().catch(() => []),
        ]);

        setTitle(bug.title);
        setDescription(bug.description);
        setPriority(bug.priority);
        setStatus(bug.status);
        setCurrentDbStatus(bug.status);
        setIssueType(bug.issue_type || 'Bug');
        setSeverity(bug.severity || 'Medium');
        setAffectedModule(bug.affected_module || 'General');
        setBusinessImpact(bug.business_impact || 'Moderate');
        setSprintId(bug.sprint_id ? String(bug.sprint_id) : '');
        setSprints(sprintsList);
        setAssignedTo(bug.assigned_to);

        // Client-side check matching backend
        const isAssignedDev = user?.role === 'Developer' && bug.assigned_to === user?.id;
        if (!canEditAnyBug && !isAssignedDev) {
          setError('Authorization Notice: You can update only bugs assigned to you.');
        }
      } catch (err) {
        setError(err.message || 'Failed to load defect for editing.');
      } finally {
        setLoading(false);
      }
    };

    fetchBugAndSprints();
  }, [id, user, canEditAnyBug]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setError('Title and description are required.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      await bugService.updateBug(id, {
        title: title.trim(),
        description: description.trim(),
        priority,
        status,
        issue_type: issueType,
        severity,
        affected_module: affectedModule.trim() || 'General',
        business_impact: businessImpact,
        sprint_id: sprintId ? Number(sprintId) : null,
      });

      showToast(`Issue #${id} updated successfully.`, 'success');
      navigate(`/issues/${id}`);
    } catch (err) {
      setError(err.message || 'Failed to update issue.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <LoadingSpinner message="Loading defect data..." />;
  }

  // Calculate permissible status selections based on Day 4 lifecycle rules
  const allowedNext = ALLOWED_NEXT_STATUSES[currentDbStatus] || [];
  const statusOptions = [currentDbStatus, ...allowedNext.filter((s) => s !== currentDbStatus)];

  return (
    <div style={{ maxWidth: '850px', margin: '0 auto' }}>
      <div style={{ marginBottom: '1.25rem' }}>
        <Link
          to={`/issues/${id}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            color: '#64748b',
            fontSize: '0.875rem',
            fontWeight: 500,
          }}
        >
          <ArrowLeft size={16} />
          <span>Back to Issue #{id}</span>
        </Link>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Edit3 size={20} color="#2563eb" />
            <span>Edit Defect #{id}</span>
          </h2>
          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
            FastAPI Schema: BugUpdate
          </span>
        </div>

        {error && (
          <div className="alert alert-danger" style={{ marginBottom: '1.5rem' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Title */}
          <div className="form-group">
            <label className="form-label" htmlFor="editTitle">
              Issue Title <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              id="editTitle"
              type="text"
              className="form-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              minLength={3}
              maxLength={200}
              required
              disabled={saving}
            />
          </div>

          {/* Row 1: Type & Severity */}
          <div className="grid-2" style={{ marginBottom: '1.25rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="editType">
                Issue Type
              </label>
              <select
                id="editType"
                className="form-select"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
                disabled={saving}
              >
                <option value="Bug">Bug</option>
                <option value="Feature Request">Feature Request</option>
                <option value="Enhancement">Enhancement</option>
                <option value="Technical Debt">Technical Debt</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="editSeverity">
                Severity
              </label>
              <select
                id="editSeverity"
                className="form-select"
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                disabled={saving}
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          {/* Row 2: Priority & Status */}
          <div className="grid-2" style={{ marginBottom: '1.25rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="editPriority">
                Priority
              </label>
              <select
                id="editPriority"
                className="form-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                disabled={saving}
              >
                <option value="P1">P1 - Fix immediately</option>
                <option value="P2">P2 - Fix soon</option>
                <option value="P3">P3 - Fix when possible</option>
                <option value="P4">P4 - Low priority</option>
                <option value="Low">Low (Milestone 1)</option>
                <option value="Medium">Medium (Milestone 1)</option>
                <option value="High">High (Milestone 1)</option>
                <option value="Critical">Critical (Milestone 1)</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="editStatus">
                Workflow Status (Permitted Transitions)
              </label>
              <select
                id="editStatus"
                className="form-select"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                disabled={saving}
              >
                {statusOptions.map((st) => (
                  <option key={st} value={st}>
                    {st} {st === currentDbStatus ? '(Current)' : '(Allowed Next)'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 3: Module & Sprint */}
          <div className="grid-2" style={{ marginBottom: '1.5rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="editModule">
                Affected Module
              </label>
              <input
                id="editModule"
                type="text"
                className="form-input"
                value={affectedModule}
                onChange={(e) => setAffectedModule(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="editSprint">
                Assigned Sprint
              </label>
              <select
                id="editSprint"
                className="form-select"
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                disabled={saving}
              >
                <option value="">(Backlog - No Sprint)</option>
                {sprints.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div className="form-group" style={{ marginBottom: '2rem' }}>
            <label className="form-label" htmlFor="editDescription">
              Detailed Description <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <textarea
              id="editDescription"
              className="form-textarea"
              rows={6}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              disabled={saving}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              borderTop: '1px solid #f1f5f9',
              paddingTop: '1.25rem',
            }}
          >
            <Link to={`/issues/${id}`} className="btn btn-secondary" disabled={saving}>
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={16} />
              <span>{saving ? 'Saving Changes...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditIssuePage;
