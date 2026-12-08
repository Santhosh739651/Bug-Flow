import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useToast } from '../../context/ToastContext';
import bugService from '../../services/bugService';
import sprintService from '../../services/sprintService';
import { ArrowLeft, PlusCircle, AlertCircle } from 'lucide-react';

export const CreateIssuePage = () => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [issueType, setIssueType] = useState('Bug');
  const [severity, setSeverity] = useState('Medium');
  const [priority, setPriority] = useState('P3');
  const [affectedModule, setAffectedModule] = useState('Login');
  const [businessImpact, setBusinessImpact] = useState('Moderate');
  const [sprintId, setSprintId] = useState('');
  const [sprints, setSprints] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { showToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    // Load sprints for optional assignment
    const loadSprints = async () => {
      try {
        const data = await sprintService.getSprints();
        setSprints(data.filter((s) => s.status === 'Active' || s.status === 'Planning'));
      } catch (err) {
        console.error('Failed to load sprints for dropdown:', err);
      }
    };
    loadSprints();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (title.trim().length < 3) {
      setError('Title must be at least 3 characters long.');
      return;
    }

    if (!description.trim()) {
      setError('Please provide a detailed description of the defect.');
      return;
    }

    setLoading(true);

    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        issue_type: issueType,
        severity,
        priority,
        affected_module: affectedModule.trim() || 'General',
        business_impact: businessImpact,
        sprint_id: sprintId ? Number(sprintId) : null,
      };

      const newBug = await bugService.createBug(payload);

      showToast(`Issue #${newBug.id} was created successfully!`, 'success');
      navigate(`/issues/${newBug.id}`);
    } catch (err) {
      setError(err.message || 'Failed to create issue.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '850px', margin: '0 auto' }}>
      {/* Back button */}
      <div style={{ marginBottom: '1.25rem' }}>
        <Link
          to="/issues"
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
          <span>Back to Issues List</span>
        </Link>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <PlusCircle size={20} color="#2563eb" />
            <span>Create Defect & Task (Milestone 2)</span>
          </h2>
          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
            FastAPI Schema: BugCreate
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
            <label className="form-label" htmlFor="title">
              Issue Title <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              id="title"
              type="text"
              className="form-input"
              placeholder="e.g. Authentication token expires prematurely on mobile view"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              minLength={3}
              maxLength={200}
              required
              disabled={loading}
            />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.75rem',
                color: '#94a3b8',
                marginTop: '0.25rem',
              }}
            >
              <span>Summarize the defect concisely (min 3 chars)</span>
              <span>{title.length}/200</span>
            </div>
          </div>

          {/* Classification Row 1: Issue Type & Severity */}
          <div className="grid-2" style={{ marginBottom: '1.25rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="issueType">
                Issue Type <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <select
                id="issueType"
                className="form-select"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
                disabled={loading}
              >
                <option value="Bug">Bug - Software flaw or error</option>
                <option value="Feature Request">Feature Request - New functionality requested</option>
                <option value="Enhancement">Enhancement - Improvement to existing feature</option>
                <option value="Technical Debt">Technical Debt - Code refactor / architectural upkeep</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="severity">
                Severity <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <select
                id="severity"
                className="form-select"
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                disabled={loading}
              >
                <option value="Critical">Critical - System crash / main feature blocked</option>
                <option value="High">High - Major function impaired</option>
                <option value="Medium">Medium - Feature usable with workaround</option>
                <option value="Low">Low - Minor cosmetic / UI issue</option>
              </select>
            </div>
          </div>

          {/* Classification Row 2: Priority (P1-P4) & Business Impact */}
          <div className="grid-2" style={{ marginBottom: '1.25rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="priority">
                Priority <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <select
                id="priority"
                className="form-select"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                disabled={loading}
              >
                <option value="P1">P1 - Fix immediately</option>
                <option value="P2">P2 - Fix soon</option>
                <option value="P3">P3 - Fix when possible</option>
                <option value="P4">P4 - Low-priority fix</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="businessImpact">
                Business Impact
              </label>
              <select
                id="businessImpact"
                className="form-select"
                value={businessImpact}
                onChange={(e) => setBusinessImpact(e.target.value)}
                disabled={loading}
              >
                <option value="Critical">Critical - Immediate revenue or security loss</option>
                <option value="Major">Major - Key workflows impacted</option>
                <option value="Moderate">Moderate - Standard user inconvenience</option>
                <option value="Minor">Minor - Negligible impact</option>
              </select>
            </div>
          </div>

          {/* Classification Row 3: Affected Module & Sprint Assignment */}
          <div className="grid-2" style={{ marginBottom: '1.5rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="affectedModule">
                Affected Module <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <input
                id="affectedModule"
                type="text"
                className="form-input"
                placeholder="e.g. Login, Dashboard, Payment, Reports, Users..."
                value={affectedModule}
                onChange={(e) => setAffectedModule(e.target.value)}
                required
                disabled={loading}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="sprintId">
                Development Sprint (Optional)
              </label>
              <select
                id="sprintId"
                className="form-select"
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                disabled={loading}
              >
                <option value="">(Backlog - No Sprint Assigned)</option>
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
            <label className="form-label" htmlFor="description">
              Steps to Reproduce & Expected Behavior <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <textarea
              id="description"
              className="form-textarea"
              rows={6}
              placeholder="Provide exact reproduction steps, browser/environment details, and stack traces if applicable..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              disabled={loading}
            />
          </div>

          {/* Form Actions */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              borderTop: '1px solid #f1f5f9',
              paddingTop: '1.25rem',
            }}
          >
            <Link to="/issues" className="btn btn-secondary" disabled={loading}>
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Submitting to BugFlow...' : 'Submit Defect Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CreateIssuePage;
