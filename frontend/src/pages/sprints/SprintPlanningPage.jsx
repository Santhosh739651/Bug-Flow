import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import sprintService from '../../services/sprintService';
import bugService from '../../services/bugService';
import StatusBadge from '../../components/common/StatusBadge';
import PriorityBadge from '../../components/common/PriorityBadge';
import IssueTypeBadge from '../../components/common/IssueTypeBadge';
import Modal from '../../components/common/Modal';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import {
  FolderKanban,
  Plus,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  ListPlus,
  ArrowRight,
  RotateCcw,
  AlertCircle,
  Eye,
  Check,
  Columns3,
  Sliders,
  Sparkles,
  ArrowRightCircle,
  ChevronRight,
  FlaskConical,
} from 'lucide-react';

export const SprintPlanningPage = () => {
  const { user, isAdmin, isManager, canEditAnyBug } = useAuth();
  const { showToast } = useToast();

  const [sprints, setSprints] = useState([]);
  const [selectedSprintId, setSelectedSprintId] = useState('');
  const [currentSprint, setCurrentSprint] = useState(null);
  const [sprintIssues, setSprintIssues] = useState([]);
  const [backlogIssues, setBacklogIssues] = useState([]);
  const [selectedBacklogIds, setSelectedBacklogIds] = useState([]);

  const [activeTab, setActiveTab] = useState('board'); // 'board' or 'planning'
  const [loading, setLoading] = useState(true);
  const [boardLoading, setBoardLoading] = useState(false);

  // Create sprint modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newSprintName, setNewSprintName] = useState('');
  const [newSprintGoal, setNewSprintGoal] = useState('');
  const [newStartDate, setNewStartDate] = useState(
    () => new Date().toISOString().split('T')[0]
  );
  const [newEndDate, setNewEndDate] = useState(
    () => new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [createLoading, setCreateLoading] = useState(false);

  const canManageSprints = isAdmin || isManager;

  // Load all sprints
  const loadSprints = useCallback(async () => {
    try {
      const data = await sprintService.getSprints();
      setSprints(data);
      if (data.length > 0 && !selectedSprintId) {
        setSelectedSprintId(String(data[0].id));
      }
    } catch (err) {
      showToast(err.message || 'Failed to load sprints.', 'error');
    }
  }, [selectedSprintId, showToast]);

  // Load selected sprint data & backlog
  const loadSprintDetailsAndBacklog = useCallback(async () => {
    if (!selectedSprintId) {
      setLoading(false);
      return;
    }
    setBoardLoading(true);
    try {
      const [sprintData, sprintIssuesData, backlogData] = await Promise.all([
        sprintService.getSprint(selectedSprintId),
        bugService.getBugs({ sprint_id: selectedSprintId, limit: 100 }),
        sprintService.getBacklog(),
      ]);
      setCurrentSprint(sprintData);
      setSprintIssues(sprintIssuesData);
      setBacklogIssues(backlogData);
      setSelectedBacklogIds([]);
    } catch (err) {
      showToast(err.message || 'Failed to load sprint issues.', 'error');
    } finally {
      setBoardLoading(false);
      setLoading(false);
    }
  }, [selectedSprintId, showToast]);

  useEffect(() => {
    loadSprints();
  }, [loadSprints]);

  useEffect(() => {
    loadSprintDetailsAndBacklog();
  }, [loadSprintDetailsAndBacklog]);

  // Handle Quick Status Advance on Kanban Board
  const handleQuickStatusChange = async (bugId, nextStatus) => {
    try {
      await bugService.updateBugStatus(bugId, nextStatus);
      showToast(`Bug #${bugId} moved to ${nextStatus}`, 'success');
      loadSprintDetailsAndBacklog();
    } catch (err) {
      showToast(err.message || 'Status transition not permitted.', 'error');
    }
  };

  // Handle Create Sprint
  const handleCreateSprint = async (e) => {
    e.preventDefault();
    if (!newSprintName.trim()) {
      showToast('Sprint name is required.', 'error');
      return;
    }

    setCreateLoading(true);
    try {
      const created = await sprintService.createSprint({
        name: newSprintName.trim(),
        goal: newSprintGoal.trim() || null,
        start_date: new Date(newStartDate).toISOString(),
        end_date: new Date(newEndDate).toISOString(),
        status: 'Active',
      });
      showToast(`Sprint "${created.name}" created!`, 'success');
      setShowCreateModal(false);
      setNewSprintName('');
      setNewSprintGoal('');
      setSelectedSprintId(String(created.id));
      loadSprints();
    } catch (err) {
      showToast(err.message || 'Failed to create sprint.', 'error');
    } finally {
      setCreateLoading(false);
    }
  };

  // Handle Assign Backlog to Sprint
  const handleAssignSelectedToSprint = async () => {
    if (selectedBacklogIds.length === 0 || !selectedSprintId) return;

    try {
      await sprintService.assignIssuesToSprint(selectedSprintId, selectedBacklogIds);
      showToast(`Assigned ${selectedBacklogIds.length} issue(s) to sprint.`, 'success');
      loadSprintDetailsAndBacklog();
    } catch (err) {
      showToast(err.message || 'Failed to assign issues to sprint.', 'error');
    }
  };

  // Handle Remove Issue from Sprint
  const handleRemoveFromSprint = async (bugId) => {
    if (!selectedSprintId) return;
    try {
      await sprintService.removeIssueFromSprint(selectedSprintId, bugId);
      showToast(`Moved Bug #${bugId} back to backlog.`, 'success');
      loadSprintDetailsAndBacklog();
    } catch (err) {
      showToast(err.message || 'Failed to remove issue from sprint.', 'error');
    }
  };

  // Kanban column groupings
  const todoIssues = sprintIssues.filter((b) => b.status === 'Open');
  const inProgressIssues = sprintIssues.filter((b) => b.status === 'In Progress');
  const testingIssues = sprintIssues.filter((b) => b.status === 'Testing');
  const doneIssues = sprintIssues.filter((b) => b.status === 'Resolved' || b.status === 'Closed');

  if (loading && sprints.length === 0) {
    return <LoadingSpinner message="Loading sprints and backlog data..." />;
  }

  return (
    <div>
      {/* Top Header: Title & Main Actions */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.25rem',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a' }}>
            Sprint Planning & Kanban Board
          </h1>
          <p style={{ color: '#64748b', fontSize: '0.875rem' }}>
            Manage product backlog, plan sprints, and advance issues through development lifecycle
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          {canManageSprints && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="btn btn-primary"
            >
              <Plus size={18} />
              <span>New Sprint</span>
            </button>
          )}
        </div>
      </div>

      {/* Sprint Controls Bar: Sprint selector & Tab Switcher */}
      <div
        className="card"
        style={{
          padding: '1rem 1.25rem',
          marginBottom: '1.5rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        {/* Sprint Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <FolderKanban size={20} color="#2563eb" />
          <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e293b' }}>
            Active Sprint:
          </span>
          {sprints.length === 0 ? (
            <span style={{ color: '#94a3b8', fontSize: '0.85rem' }}>
              No sprints yet. Click "New Sprint" to create one.
            </span>
          ) : (
            <select
              className="form-select"
              style={{ minWidth: '220px' }}
              value={selectedSprintId}
              onChange={(e) => setSelectedSprintId(e.target.value)}
            >
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Tab Switcher: Sprint Board vs Planning & Backlog */}
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            onClick={() => setActiveTab('board')}
            className={`btn btn-sm ${activeTab === 'board' ? 'btn-primary' : 'btn-secondary'}`}
          >
            <Columns3 size={16} />
            <span>Sprint Board</span>
          </button>
          <button
            onClick={() => setActiveTab('planning')}
            className={`btn btn-sm ${activeTab === 'planning' ? 'btn-primary' : 'btn-secondary'}`}
          >
            <ListPlus size={16} />
            <span>Backlog & Planning</span>
          </button>
        </div>
      </div>

      {/* Sprint Details Banner */}
      {currentSprint && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: '10px',
            padding: '1rem 1.25rem',
            marginBottom: '1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {currentSprint.name}
              </h2>
              <span className="badge badge-status-in-progress">
                {currentSprint.status}
              </span>
            </div>
            {currentSprint.goal && (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
                <strong>Goal:</strong> {currentSprint.goal}
              </p>
            )}
          </div>

          <div style={{ display: 'flex', gap: '1.5rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            <div>
              <span style={{ display: 'block', fontWeight: 600, color: 'var(--text-primary)' }}>Dates</span>
              {new Date(currentSprint.start_date).toLocaleDateString()} –{' '}
              {new Date(currentSprint.end_date).toLocaleDateString()}
            </div>
            <div>
              <span style={{ display: 'block', fontWeight: 600, color: 'var(--text-primary)' }}>Issues</span>
              {sprintIssues.length} assigned
            </div>
          </div>
        </div>
      )}

      {/* VIEW 1: SPRINT BOARD (KANBAN) */}
      {activeTab === 'board' && (
        <div>
          {boardLoading ? (
            <LoadingSpinner message="Updating Kanban board..." />
          ) : !selectedSprintId ? (
            <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
              <FolderKanban size={40} color="#cbd5e1" style={{ marginBottom: '1rem' }} />
              <h3>No sprint selected</h3>
              <p style={{ color: '#64748b' }}>Create or select a sprint above to view its Kanban board.</p>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '1rem',
                alignItems: 'start',
              }}
            >
              {/* Column 1: To Do (Open) */}
              <div
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  padding: '1rem',
                  minHeight: '480px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '1rem',
                    paddingBottom: '0.5rem',
                    borderBottom: '2px solid #3b82f6',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e3a8a' }}>
                    TO DO (OPEN)
                  </span>
                  <span
                    style={{
                      backgroundColor: '#dbeafe',
                      color: '#1d4ed8',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                    }}
                  >
                    {todoIssues.length}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {todoIssues.map((bug) => (
                    <IssueKanbanCard
                      key={bug.id}
                      bug={bug}
                      nextTransitions={['In Progress']}
                      onAdvance={(next) => handleQuickStatusChange(bug.id, next)}
                      user={user}
                      canEditAnyBug={canEditAnyBug}
                    />
                  ))}
                  {todoIssues.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '2rem 0', color: '#94a3b8', fontSize: '0.8rem' }}>
                      No tasks in To Do
                    </div>
                  )}
                </div>
              </div>

              {/* Column 2: In Progress */}
              <div
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  padding: '1rem',
                  minHeight: '480px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '1rem',
                    paddingBottom: '0.5rem',
                    borderBottom: '2px solid #f59e0b',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#b45309' }}>
                    IN PROGRESS
                  </span>
                  <span
                    style={{
                      backgroundColor: '#fef3c7',
                      color: '#b45309',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                    }}
                  >
                    {inProgressIssues.length}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {inProgressIssues.map((bug) => (
                    <IssueKanbanCard
                      key={bug.id}
                      bug={bug}
                      nextTransitions={['Testing', 'Open']}
                      onAdvance={(next) => handleQuickStatusChange(bug.id, next)}
                      user={user}
                      canEditAnyBug={canEditAnyBug}
                    />
                  ))}
                  {inProgressIssues.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '2rem 0', color: '#94a3b8', fontSize: '0.8rem' }}>
                      No tasks in Progress
                    </div>
                  )}
                </div>
              </div>

              {/* Column 3: Testing */}
              <div
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  padding: '1rem',
                  minHeight: '480px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '1rem',
                    paddingBottom: '0.5rem',
                    borderBottom: '2px solid #8b5cf6',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#6d28d9' }}>
                    TESTING (QA)
                  </span>
                  <span
                    style={{
                      backgroundColor: '#ede9fe',
                      color: '#6d28d9',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                    }}
                  >
                    {testingIssues.length}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {testingIssues.map((bug) => (
                    <IssueKanbanCard
                      key={bug.id}
                      bug={bug}
                      nextTransitions={['Resolved', 'In Progress']}
                      onAdvance={(next) => handleQuickStatusChange(bug.id, next)}
                      user={user}
                      canEditAnyBug={canEditAnyBug}
                    />
                  ))}
                  {testingIssues.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '2rem 0', color: '#94a3b8', fontSize: '0.8rem' }}>
                      No tasks in Testing
                    </div>
                  )}
                </div>
              </div>

              {/* Column 4: Done */}
              <div
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '10px',
                  border: '1px solid var(--border-color)',
                  padding: '1rem',
                  minHeight: '480px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '1rem',
                    paddingBottom: '0.5rem',
                    borderBottom: '2px solid #10b981',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#047857' }}>
                    DONE / CLOSED
                  </span>
                  <span
                    style={{
                      backgroundColor: '#d1fae5',
                      color: '#047857',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '0.15rem 0.5rem',
                      borderRadius: '9999px',
                    }}
                  >
                    {doneIssues.length}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {doneIssues.map((bug) => (
                    <IssueKanbanCard
                      key={bug.id}
                      bug={bug}
                      nextTransitions={bug.status === 'Resolved' ? ['Closed'] : ['Open']}
                      onAdvance={(next) => handleQuickStatusChange(bug.id, next)}
                      user={user}
                      canEditAnyBug={canEditAnyBug}
                    />
                  ))}
                  {doneIssues.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '2rem 0', color: '#94a3b8', fontSize: '0.8rem' }}>
                      No tasks completed yet
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: SPRINT PLANNING & PRODUCT BACKLOG */}
      {activeTab === 'planning' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', alignItems: 'start' }}>
          {/* Left Panel: Unassigned Product Backlog */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <Layers size={18} color="#2563eb" />
                <span>Product Backlog (Unassigned: {backlogIssues.length})</span>
              </h3>
              {canManageSprints && selectedBacklogIds.length > 0 && (
                <button
                  onClick={handleAssignSelectedToSprint}
                  className="btn btn-primary btn-sm"
                >
                  <ArrowRight size={14} />
                  <span>Assign to {currentSprint?.name} ({selectedBacklogIds.length})</span>
                </button>
              )}
            </div>

            <p style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '1rem' }}>
              Select issues from the product backlog to include in the current sprint:
            </p>

            {backlogIssues.length === 0 ? (
              <p style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8', fontSize: '0.85rem' }}>
                All issues are currently assigned to active development sprints!
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {backlogIssues.map((b) => {
                  const isChecked = selectedBacklogIds.includes(b.id);
                  return (
                    <div
                      key={b.id}
                      style={{
                        padding: '0.75rem 1rem',
                        borderRadius: '8px',
                        border: isChecked ? '1px solid #2563eb' : '1px solid #e2e8f0',
                        backgroundColor: isChecked ? '#eff6ff' : '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                        {canManageSprints && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedBacklogIds([...selectedBacklogIds, b.id]);
                              } else {
                                setSelectedBacklogIds(selectedBacklogIds.filter((x) => x !== b.id));
                              }
                            }}
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <Link
                            to={`/issues/${b.id}`}
                            style={{
                              fontWeight: 600,
                              fontSize: '0.875rem',
                              color: '#0f172a',
                              display: 'block',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            #{b.id} {b.title}
                          </Link>
                          <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.25rem' }}>
                            <IssueTypeBadge type={b.issue_type} />
                            <PriorityBadge priority={b.priority} />
                          </div>
                        </div>
                      </div>

                      {canManageSprints && (
                        <button
                          onClick={() => {
                            sprintService
                              .assignIssuesToSprint(selectedSprintId, [b.id])
                              .then(() => {
                                showToast(`Bug #${b.id} assigned to sprint.`, 'success');
                                loadSprintDetailsAndBacklog();
                              });
                          }}
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                          title="Assign to Sprint"
                        >
                          + Sprint
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Panel: Issues Assigned to Current Sprint */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <FolderKanban size={18} color="#2563eb" />
                <span>Issues in {currentSprint?.name} ({sprintIssues.length})</span>
              </h3>
            </div>

            <p style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '1rem' }}>
              Issues committed to this sprint. You can remove issues back to the backlog if priorities shift:
            </p>

            {sprintIssues.length === 0 ? (
              <p style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8', fontSize: '0.85rem' }}>
                No issues committed to this sprint yet. Use the Backlog panel on the left to assign issues.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {sprintIssues.map((b) => (
                  <div
                    key={b.id}
                    style={{
                      padding: '0.75rem 1rem',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <Link
                        to={`/issues/${b.id}`}
                        style={{
                          fontWeight: 600,
                          fontSize: '0.875rem',
                          color: '#0f172a',
                          display: 'block',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        #{b.id} {b.title}
                      </Link>
                      <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.25rem' }}>
                        <StatusBadge status={b.status} />
                        <PriorityBadge priority={b.priority} />
                      </div>
                    </div>

                    {canManageSprints && (
                      <button
                        onClick={() => handleRemoveFromSprint(b.id)}
                        className="btn btn-outline-danger btn-sm"
                        style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                        title="Remove from Sprint back to Backlog"
                      >
                        Backlog
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Create Sprint */}
      {showCreateModal && (
        <Modal
          isOpen={showCreateModal}
          title="Create Development Sprint"
          onClose={() => setShowCreateModal(false)}
        >
          <form onSubmit={handleCreateSprint}>
            <div className="form-group">
              <label className="form-label" htmlFor="sprintName">
                Sprint Name <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <input
                id="sprintName"
                type="text"
                className="form-input"
                placeholder="e.g. Sprint 24 - Payment Gateway & Performance"
                value={newSprintName}
                onChange={(e) => setNewSprintName(e.target.value)}
                required
                disabled={createLoading}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="sprintGoal">
                Sprint Goal
              </label>
              <textarea
                id="sprintGoal"
                className="form-textarea"
                rows={2}
                placeholder="What is the objective or target outcome of this sprint?"
                value={newSprintGoal}
                onChange={(e) => setNewSprintGoal(e.target.value)}
                disabled={createLoading}
              />
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="startDate">
                  Start Date
                </label>
                <input
                  id="startDate"
                  type="date"
                  className="form-input"
                  value={newStartDate}
                  onChange={(e) => setNewStartDate(e.target.value)}
                  required
                  disabled={createLoading}
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="endDate">
                  End Date
                </label>
                <input
                  id="endDate"
                  type="date"
                  className="form-input"
                  value={newEndDate}
                  onChange={(e) => setNewEndDate(e.target.value)}
                  required
                  disabled={createLoading}
                />
              </div>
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
                onClick={() => setShowCreateModal(false)}
                disabled={createLoading}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={createLoading}>
                {createLoading ? 'Creating Sprint...' : 'Create Sprint'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

// Sub-component: Kanban Card for single issue
const IssueKanbanCard = ({ bug, nextTransitions = [], onAdvance, user, canEditAnyBug }) => {
  const canModify = canEditAnyBug || (user?.role === 'Developer' && bug.assigned_to === user?.id);

  return (
    <div
      style={{
        backgroundColor: 'var(--bg-card)',
        borderRadius: '8px',
        border: '1px solid var(--border-color)',
        padding: '0.85rem',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.5rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
        <Link
          to={`/issues/${bug.id}`}
          style={{
            fontWeight: 700,
            fontSize: '0.85rem',
            color: 'var(--text-primary)',
            lineHeight: 1.3,
          }}
        >
          #{bug.id} {bug.title}
        </Link>
      </div>

      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
        <IssueTypeBadge type={bug.issue_type} />
        <PriorityBadge priority={bug.priority} />
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '0.75rem',
          color: 'var(--text-secondary)',
          borderTop: '1px solid var(--border-color)',
          paddingTop: '0.4rem',
          marginTop: '0.2rem',
        }}
      >
        <span>{bug.assigned_to_username ? `@${bug.assigned_to_username}` : 'Unassigned'}</span>

        {/* Quick Lifecycle Advance Buttons */}
        {canModify && nextTransitions.length > 0 && (
          <div style={{ display: 'flex', gap: '0.25rem' }}>
            {nextTransitions.map((nextSt) => (
              <button
                key={nextSt}
                onClick={() => onAdvance(nextSt)}
                className="btn btn-secondary btn-sm"
                style={{ padding: '0.15rem 0.4rem', fontSize: '0.7rem' }}
                title={`Advance to ${nextSt}`}
              >
                <span>{nextSt}</span>
                <ChevronRight size={10} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default SprintPlanningPage;
