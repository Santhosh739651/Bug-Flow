import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import bugService from '../../services/bugService';
import githubService from '../../services/githubService';
import StatusBadge from '../../components/common/StatusBadge';
import PriorityBadge from '../../components/common/PriorityBadge';
import IssueTypeBadge from '../../components/common/IssueTypeBadge';
import SeverityBadge from '../../components/common/SeverityBadge';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import Modal from '../../components/common/Modal';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import {
  ArrowLeft,
  Edit,
  Trash2,
  UserCheck,
  MessageSquare,
  History,
  Send,
  AlertTriangle,
  Calendar,
  User,
  ChevronRight,
  Paperclip,
  Upload,
  Download,
  FileText,
  FileImage,
  FolderKanban,
  ArrowRightCircle,
  GitCommit,
  GitBranch,
  GitPullRequest,
  ExternalLink,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

const detectBugIdsInMessage = (message) => {
  if (!message) return [];
  const matches = [...message.matchAll(/(?:#|BUG-?|bug\s+)(\d+)/gi)];
  return [...new Set(matches.map((m) => parseInt(m[1], 10)))].sort((a, b) => a - b);
};

const ALLOWED_NEXT_STATUSES = {
  Open: ['In Progress'],
  'In Progress': ['Testing', 'Open'],
  Testing: ['Resolved', 'In Progress'],
  Resolved: ['Closed', 'In Progress', 'Open'],
  Closed: ['Open'],
};

export const IssueDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, canDelete, canAssign, canEditAnyBug } = useAuth();
  const { showToast } = useToast();

  const [bug, setBug] = useState(null);
  const [comments, setComments] = useState([]);
  const [activities, setActivities] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // New comment input state
  const [newComment, setNewComment] = useState('');
  const [commentLoading, setCommentLoading] = useState(false);

  // Attachment upload state
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadLoading, setUploadLoading] = useState(false);

  // Delete modal state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Assign modal state
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignDevId, setAssignDevId] = useState('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [developers, setDevelopers] = useState([]);

  // Status update state
  const [statusLoading, setStatusLoading] = useState(false);

  // GitHub Development Tracking state
  const [commits, setCommits] = useState([]);
  const [pullRequests, setPullRequests] = useState([]);
  const [bugBranches, setBugBranches] = useState([]);
  const [repoInfo, setRepoInfo] = useState(null);
  const [githubIssueData, setGithubIssueData] = useState(null);
  const [githubIssueError, setGithubIssueError] = useState(null);
  const [githubIssueRequiresAuth, setGithubIssueRequiresAuth] = useState(false);
  const [syncingGithubIssue, setSyncingGithubIssue] = useState(false);

  // Link Commit modal state
  const [showCommitModal, setShowCommitModal] = useState(false);
  const [commitModalTab, setCommitModalTab] = useState('github'); // 'github' | 'manual'
  const [remoteCommits, setRemoteCommits] = useState([]);
  const [remoteCommitsLoading, setRemoteCommitsLoading] = useState(false);
  const [remoteCommitsError, setRemoteCommitsError] = useState(null);
  const [remoteCommitsRequiresAuth, setRemoteCommitsRequiresAuth] = useState(false);
  const [commitSearchQuery, setCommitSearchQuery] = useState('');
  const [linkingCommitSha, setLinkingCommitSha] = useState(null);
  const [autoLinkingCommits, setAutoLinkingCommits] = useState(false);
  const [commitSha, setCommitSha] = useState('');
  const [commitMsg, setCommitMsg] = useState('');
  const [commitAuthor, setCommitAuthor] = useState('');
  const [commitBranch, setCommitBranch] = useState('main');
  const [commitLoading, setCommitLoading] = useState(false);

  // Link PR modal state
  const [showPrModal, setShowPrModal] = useState(false);
  const [prModalTab, setPrModalTab] = useState('github'); // 'github' | 'manual'
  const [remotePrs, setRemotePrs] = useState([]);
  const [remotePrsLoading, setRemotePrsLoading] = useState(false);
  const [remotePrsError, setRemotePrsError] = useState(null);
  const [remotePrsRequiresAuth, setRemotePrsRequiresAuth] = useState(false);
  const [prSearchQuery, setPrSearchQuery] = useState('');
  const [prStateFilter, setPrStateFilter] = useState('all');
  const [linkingPrNumber, setLinkingPrNumber] = useState(null);
  const [prNumber, setPrNumber] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [prUrl, setPrUrl] = useState('');
  const [prSourceBranch, setPrSourceBranch] = useState('');
  const [prTargetBranch, setPrTargetBranch] = useState('main');
  const [prState, setPrState] = useState('open');
  const [prAuthor, setPrAuthor] = useState('');
  const [prLoading, setPrLoading] = useState(false);

  // Unlink confirmation dialog state
  const [unlinkTarget, setUnlinkTarget] = useState(null);
  const [unlinkLoading, setUnlinkLoading] = useState(false);

  const fetchBugDetails = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bugData, commentsData, activitiesData, attachmentsData, commitsData, prsData, repoData, ghIssueRes, branchesRes] = await Promise.all([
        bugService.getBug(id),
        bugService.getComments(id),
        bugService.getActivities(id),
        bugService.getAttachments(id).catch(() => []),
        githubService.getBugCommits(id).catch(() => []),
        githubService.getBugPullRequests(id).catch(() => []),
        githubService.getConnectionStatus().catch(() => null),
        githubService.getBugGitHubIssue(id).catch(() => null),
        githubService.getBugBranches(id).catch(() => ({ branches: [] })),
      ]);
      setBug(bugData);
      setComments(commentsData);
      setActivities(activitiesData);
      setAttachments(attachmentsData);
      setCommits(commitsData);
      setPullRequests(prsData);
      setBugBranches(Array.isArray(branchesRes?.branches) ? branchesRes.branches : []);
      setRepoInfo(repoData);
      setGithubIssueData(ghIssueRes?.issue || null);
      const effectiveError =
        ghIssueRes?.error ||
        (bugData?.github_sync_status && bugData.github_sync_status !== 'synced'
          ? bugData.github_sync_message
          : null);
      setGithubIssueError(effectiveError || null);
      setGithubIssueRequiresAuth(
        Boolean(ghIssueRes?.requires_auth || bugData?.github_sync_status === 'auth_required')
      );
      setAssignDevId(bugData.assigned_to || '');
    } catch (err) {
      setError(err.message || 'Failed to load defect details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  const handleSyncBugToGitHub = async () => {
    setSyncingGithubIssue(true);
    try {
      const res = await githubService.syncBugIssueToGitHub(id);
      if (res?.synced) {
        showToast(res.message || 'Synchronized with GitHub Issues.', 'success');
      } else {
        showToast(res?.message || res?.error || 'Could not sync with GitHub Issues.', 'warning');
      }
      await fetchBugDetails();
    } catch (err) {
      showToast(err?.response?.data?.detail || err.message || 'Failed to sync bug to GitHub Issues', 'error');
    } finally {
      setSyncingGithubIssue(false);
    }
  };

  useEffect(() => {
    fetchBugDetails();
  }, [fetchBugDetails]);

  useEffect(() => {
    if (canAssign) {
      bugService
        .getDevelopers()
        .then(setDevelopers)
        .catch(() => {});
    }
  }, [canAssign]);

  // Handle Quick Status Transition (Enforces Day 4 Lifecycle Rules)
  const handleStatusChange = async (nextStatus) => {
    setStatusLoading(true);
    try {
      await bugService.updateBugStatus(id, nextStatus);
      showToast(`Workflow status updated to "${nextStatus}"`, 'success');
      fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Status transition rejected.', 'error');
    } finally {
      setStatusLoading(false);
    }
  };

  // Handle Assign Bug
  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    setAssignLoading(true);
    try {
      await bugService.assignBug(id, assignDevId);
      showToast(
        assignDevId
          ? `Bug #${id} assigned to Developer #${assignDevId}`
          : `Bug #${id} unassigned.`,
        'success'
      );
      setShowAssignModal(false);
      fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Failed to assign developer.', 'error');
    } finally {
      setAssignLoading(false);
    }
  };

  // Fetch actual commits from connected GitHub repository
  const fetchRemoteCommits = useCallback(async () => {
    setRemoteCommitsLoading(true);
    setRemoteCommitsError(null);
    setRemoteCommitsRequiresAuth(false);
    try {
      const data = await githubService.getRemoteCommits({ bug_id: id, limit: 40 });
      setRemoteCommits(Array.isArray(data?.commits) ? data.commits : []);
      if (data?.error) {
        setRemoteCommitsError(data.error);
        setRemoteCommitsRequiresAuth(Boolean(data.requires_auth));
      }
    } catch (err) {
      setRemoteCommitsError(err.message || 'Failed to fetch commits from GitHub.');
    } finally {
      setRemoteCommitsLoading(false);
    }
  }, [id]);

  // Fetch actual pull requests from connected GitHub repository
  const fetchRemotePullRequests = useCallback(async () => {
    setRemotePrsLoading(true);
    setRemotePrsError(null);
    setRemotePrsRequiresAuth(false);
    try {
      const data = await githubService.getRemotePullRequests({ bug_id: id, state: 'all', limit: 40 });
      setRemotePrs(Array.isArray(data?.pull_requests) ? data.pull_requests : []);
      if (data?.error) {
        setRemotePrsError(data.error);
        setRemotePrsRequiresAuth(Boolean(data.requires_auth));
      }
    } catch (err) {
      setRemotePrsError(err.message || 'Failed to fetch pull requests from GitHub.');
    } finally {
      setRemotePrsLoading(false);
    }
  }, [id]);

  const openCommitModal = () => {
    setCommitModalTab('github');
    setCommitSearchQuery('');
    setShowCommitModal(true);
    fetchRemoteCommits();
  };

  const openPrModal = () => {
    setPrModalTab('github');
    setPrSearchQuery('');
    setPrStateFilter('all');
    setShowPrModal(true);
    fetchRemotePullRequests();
  };

  // Link a fetched GitHub commit directly to the current defect
  const handleSelectAndLinkCommit = async (commitObj) => {
    if (!commitObj?.commit_hash) return;
    setLinkingCommitSha(commitObj.commit_hash);
    try {
      await githubService.linkBugCommit(id, {
        commit_hash: commitObj.commit_hash,
        commit_message: commitObj.commit_message,
        author_name: commitObj.author_name || user?.username || 'Developer',
        author_email: commitObj.author_email || undefined,
        commit_url: commitObj.commit_url || undefined,
        branch: commitObj.branch || repoInfo?.default_branch || 'main',
        committed_at: commitObj.committed_at || undefined,
      });
      showToast(`Commit [${commitObj.commit_hash.substring(0, 7)}] linked to Defect #${id}!`, 'success');
      setRemoteCommits((prev) =>
        prev.map((item) =>
          item.commit_hash === commitObj.commit_hash ? { ...item, already_linked: true } : item
        )
      );
      await fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Failed to link commit.', 'error');
    } finally {
      setLinkingCommitSha(null);
    }
  };

  // Auto-link commits from connected GitHub repo whose commit message references #<bugId>
  const handleAutoLinkCommits = async () => {
    setAutoLinkingCommits(true);
    try {
      const res = await githubService.autoLinkBugCommits(id);
      showToast(res.message || `Auto-linked commits for Defect #${id}.`, res.linked_count > 0 ? 'success' : 'info');
      await Promise.all([fetchBugDetails(), fetchRemoteCommits()]);
    } catch (err) {
      showToast(err.message || 'Failed to auto-link commits by reference.', 'error');
    } finally {
      setAutoLinkingCommits(false);
    }
  };

  // Handle Manual / Commit Reference Link
  const handleLinkCommit = async (e, linkByReferenceOnly = false) => {
    if (e) e.preventDefault();
    if (!commitSha.trim() || !commitMsg.trim()) {
      showToast('Please provide both Commit SHA and Commit Message', 'error');
      return;
    }
    setCommitLoading(true);
    try {
      const payload = {
        commit_hash: commitSha.trim(),
        commit_message: commitMsg.trim(),
        author_name: commitAuthor.trim() || user?.username || 'Developer',
        branch: commitBranch.trim() || repoInfo?.default_branch || 'main',
      };
      if (linkByReferenceOnly) {
        const res = await githubService.linkCommitByReference(payload);
        showToast(res.message || 'Commit linked via bug reference!', 'success');
      } else {
        await githubService.linkBugCommit(id, payload);
        showToast(`Commit [${commitSha.trim().substring(0, 7)}] linked to Defect #${id}!`, 'success');
      }
      setShowCommitModal(false);
      setCommitSha('');
      setCommitMsg('');
      setCommitAuthor('');
      setCommitBranch(repoInfo?.default_branch || 'main');
      fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Failed to link commit.', 'error');
    } finally {
      setCommitLoading(false);
    }
  };

  // Link a fetched GitHub PR directly to the current defect
  const handleSelectAndLinkPr = async (prObj) => {
    if (!prObj?.pr_number) return;
    setLinkingPrNumber(prObj.pr_number);
    try {
      await githubService.linkBugPullRequest(id, {
        pr_number: prObj.pr_number,
        title: prObj.title,
        state: prObj.state || 'open',
        author_name: prObj.author_name || user?.username || 'Developer',
        author_avatar_url: prObj.author_avatar_url || undefined,
        source_branch: prObj.source_branch || undefined,
        target_branch: prObj.target_branch || repoInfo?.default_branch || 'main',
        pr_url: prObj.pr_url || undefined,
        created_at: prObj.created_at || undefined,
        merged_at: prObj.merged_at || undefined,
        closed_at: prObj.closed_at || undefined,
      });
      showToast(`Pull Request #${prObj.pr_number} linked to Defect #${id}!`, 'success');
      setRemotePrs((prev) =>
        prev.map((item) =>
          item.pr_number === prObj.pr_number ? { ...item, already_linked: true } : item
        )
      );
      await fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Failed to link pull request.', 'error');
    } finally {
      setLinkingPrNumber(null);
    }
  };

  // GitHub: Handle Manual Link Pull Request
  const handleLinkPullRequest = async (e) => {
    e.preventDefault();
    if (!prNumber || !prTitle.trim()) {
      showToast('Please provide both PR Number and Title', 'error');
      return;
    }
    setPrLoading(true);
    try {
      await githubService.linkBugPullRequest(id, {
        pr_number: parseInt(prNumber, 10),
        pr_title: prTitle.trim(),
        pr_url: prUrl.trim() || undefined,
        source_branch: prSourceBranch.trim() || undefined,
        target_branch: prTargetBranch.trim() || repoInfo?.default_branch || 'main',
        pr_state: prState,
        author_name: prAuthor.trim() || user?.username || 'Developer',
      });
      showToast(`Pull Request #${prNumber} linked successfully!`, 'success');
      setShowPrModal(false);
      setPrNumber('');
      setPrTitle('');
      setPrUrl('');
      setPrSourceBranch('');
      setPrTargetBranch('main');
      setPrAuthor('');
      fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Failed to link pull request.', 'error');
    } finally {
      setPrLoading(false);
    }
  };

  // Confirm Unlink Commit or Pull Request
  const handleConfirmUnlink = async () => {
    if (!unlinkTarget) return;
    setUnlinkLoading(true);
    try {
      if (unlinkTarget.type === 'commit') {
        await githubService.unlinkBugCommit(id, unlinkTarget.id);
        showToast(`${unlinkTarget.label} unlinked from Defect #${id}.`, 'success');
      } else {
        await githubService.unlinkBugPullRequest(id, unlinkTarget.id);
        showToast(`${unlinkTarget.label} unlinked from Defect #${id}.`, 'success');
      }
      setUnlinkTarget(null);
      fetchBugDetails();
    } catch (err) {
      showToast(err.message || 'Failed to unlink GitHub reference.', 'error');
    } finally {
      setUnlinkLoading(false);
    }
  };

  // Handle Delete Bug
  const handleDeleteConfirm = async () => {
    setDeleteLoading(true);
    try {
      await bugService.deleteBug(id);
      showToast(`Bug #${id} deleted successfully.`, 'success');
      navigate('/issues');
    } catch (err) {
      showToast(err.message || 'Failed to delete issue.', 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  // Handle Add Comment
  const handleCommentSubmit = async (e) => {
    e.preventDefault();
    if (!newComment.trim()) return;

    setCommentLoading(true);
    try {
      await bugService.addComment(id, newComment.trim());
      setNewComment('');
      showToast('Comment posted.', 'success');
      // Refresh comments and activities
      const [updatedComments, updatedActivities] = await Promise.all([
        bugService.getComments(id),
        bugService.getActivities(id),
      ]);
      setComments(updatedComments);
      setActivities(updatedActivities);
    } catch (err) {
      showToast(err.message || 'Failed to post comment.', 'error');
    } finally {
      setCommentLoading(false);
    }
  };

  // Handle Attachment Upload (Day 2)
  const handleAttachmentUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;

    setUploadLoading(true);
    try {
      await bugService.uploadAttachment(id, uploadFile);
      showToast(`Attachment "${uploadFile.name}" uploaded successfully.`, 'success');
      setUploadFile(null);
      // Refresh attachments and activities
      const [updatedAtts, updatedActivities] = await Promise.all([
        bugService.getAttachments(id),
        bugService.getActivities(id),
      ]);
      setAttachments(updatedAtts);
      setActivities(updatedActivities);
    } catch (err) {
      showToast(err.message || 'Failed to upload attachment.', 'error');
    } finally {
      setUploadLoading(false);
    }
  };

  // Handle Delete Attachment
  const handleDeleteAttachment = async (attachmentId, filename) => {
    try {
      await bugService.deleteAttachment(attachmentId);
      showToast(`Removed attachment "${filename}".`, 'success');
      const [updatedAtts, updatedActivities] = await Promise.all([
        bugService.getAttachments(id),
        bugService.getActivities(id),
      ]);
      setAttachments(updatedAtts);
      setActivities(updatedActivities);
    } catch (err) {
      showToast(err.message || 'Failed to delete attachment.', 'error');
    }
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  if (loading) {
    return <LoadingSpinner message="Loading defect details from PostgreSQL..." />;
  }

  if (error || !bug) {
    return (
      <div className="card" style={{ maxWidth: '600px', margin: '2rem auto', textAlign: 'center' }}>
        <AlertTriangle size={36} color="#ef4444" style={{ margin: '0 auto 1rem auto' }} />
        <h3 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
          Defect Not Found
        </h3>
        <p style={{ color: '#64748b', margin: '0.5rem 0 1.5rem 0' }}>
          {error || `Bug #${id} does not exist in the database or has been deleted.`}
        </p>
        <Link to="/issues" className="btn btn-primary">
          Return to Issues
        </Link>
      </div>
    );
  }

  // Permission checks
  const canEdit =
    canEditAnyBug || (user?.role === 'Developer' && bug.assigned_to === user?.id);

  // Permitted next status transitions (Day 4)
  const permittedNext = ALLOWED_NEXT_STATUSES[bug.status] || [];

  return (
    <div>
      {/* Top Breadcrumb Navigation & Action Bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.25rem',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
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

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {canAssign && (
            <button
              onClick={() => setShowAssignModal(true)}
              className="btn btn-secondary btn-sm"
              title="Assign Developer"
            >
              <UserCheck size={16} />
              <span>Assign</span>
            </button>
          )}

          {canEdit && (
            <Link
              to={`/issues/${bug.id}/edit`}
              className="btn btn-secondary btn-sm"
              title="Edit Defect"
            >
              <Edit size={16} />
              <span>Edit</span>
            </Link>
          )}

          {canDelete && (
            <button
              onClick={() => setShowDeleteModal(true)}
              className="btn btn-outline-danger btn-sm"
              title="Delete Defect"
            >
              <Trash2 size={16} />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Grid: Details on Left, Sidebar / Lifecycle on Right */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 350px',
          gap: '1.5rem',
          alignItems: 'start',
        }}
      >
        {/* Left Column: Details, Attachments, Comments, Timeline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Header Card with Day 1 Classifications */}
          <div className="card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                flexWrap: 'wrap',
                marginBottom: '0.85rem',
              }}
            >
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '1.05rem',
                  fontWeight: 700,
                  color: '#2563eb',
                }}
              >
                #{bug.id}
              </span>
              <IssueTypeBadge type={bug.issue_type} />
              <SeverityBadge severity={bug.severity} />
              <PriorityBadge priority={bug.priority} />
              <StatusBadge status={bug.status} />
              {bug.affected_module && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '0.2rem 0.55rem',
                    backgroundColor: '#f1f5f9',
                    color: '#475569',
                    borderRadius: '6px',
                    fontWeight: 600,
                  }}
                >
                  Module: {bug.affected_module}
                </span>
              )}
            </div>

            <h1
              style={{
                fontSize: '1.45rem',
                fontWeight: 800,
                color: '#0f172a',
                marginBottom: '1rem',
                lineHeight: 1.3,
              }}
            >
              {bug.title}
            </h1>

            {/* Description & Steps */}
            <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '1.25rem' }}>
              <h3
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: '#64748b',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  marginBottom: '0.5rem',
                }}
              >
                Steps to Reproduce & Expected Behavior
              </h3>
              <div
                style={{
                  color: '#334155',
                  fontSize: '0.925rem',
                  lineHeight: 1.6,
                  whiteSpace: 'pre-wrap',
                  backgroundColor: '#f8fafc',
                  padding: '1.25rem',
                  borderRadius: '10px',
                  border: '1px solid #e2e8f0',
                }}
              >
                {bug.description}
              </div>
            </div>
          </div>

          {/* Attachments Section (Day 2 Deliverable) */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <Paperclip size={18} color="#2563eb" />
                <span>Attachments & Supporting Files ({attachments.length})</span>
              </h3>
            </div>

            {/* Upload File Form */}
            <form
              onSubmit={handleAttachmentUpload}
              style={{
                display: 'flex',
                gap: '0.75rem',
                alignItems: 'center',
                flexWrap: 'wrap',
                marginBottom: '1.25rem',
                padding: '0.875rem 1rem',
                backgroundColor: '#f8fafc',
                borderRadius: '8px',
                border: '1px dashed #cbd5e1',
              }}
            >
              <input
                type="file"
                id="fileUpload"
                style={{ fontSize: '0.85rem' }}
                onChange={(e) => setUploadFile(e.target.files[0] || null)}
                disabled={uploadLoading}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={!uploadFile || uploadLoading}
              >
                <Upload size={14} />
                <span>{uploadLoading ? 'Uploading...' : 'Upload File'}</span>
              </button>
            </form>

            {/* Attachment List */}
            {attachments.length === 0 ? (
              <p style={{ color: '#94a3b8', fontSize: '0.875rem', textAlign: 'center', padding: '1rem' }}>
                No attachments uploaded. You can attach logs, screenshots, or bug traces above.
              </p>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.75rem' }}>
                {attachments.map((att) => {
                  const isImage = att.content_type?.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(att.filename);

                  return (
                    <div
                      key={att.id}
                      style={{
                        padding: '0.85rem 1rem',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem' }}>
                        {isImage ? (
                          <FileImage size={24} color="#2563eb" style={{ flexShrink: 0, marginTop: '2px' }} />
                        ) : (
                          <FileText size={24} color="var(--text-secondary)" style={{ flexShrink: 0, marginTop: '2px' }} />
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: '0.875rem',
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={att.filename}
                          >
                            {att.filename}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>
                            {formatFileSize(att.file_size)} • by{' '}
                            <strong>{att.uploader_username || 'User'}</strong>
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                            {new Date(att.uploaded_at).toLocaleDateString()}
                          </div>
                        </div>
                      </div>

                      {/* Download & Delete Actions */}
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem', borderTop: '1px solid #f1f5f9', paddingTop: '0.5rem' }}>
                        <a
                          href={`http://127.0.0.1:8000/attachments/${att.id}/download`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                          title="Download File"
                        >
                          <Download size={13} />
                          <span>Download</span>
                        </a>

                        {(canDelete || att.user_id === user?.id) && (
                          <button
                            onClick={() => handleDeleteAttachment(att.id, att.filename)}
                            className="btn btn-danger btn-sm"
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                            title="Delete Attachment"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* GitHub Development References */}
          <div className="card" style={{ marginBottom: '1.5rem' }}>
            <div className="card-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: '#0f172a',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <GitBranch size={18} />
                </div>
                <div>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    GitHub Development References
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                    Connected repository, code commits ({commits.length}), and pull requests ({pullRequests.length})
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                {(canAssign || (user?.role === 'Developer' && bug?.assigned_to === user?.id)) && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSyncBugToGitHub}
                    disabled={syncingGithubIssue}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    title="Synchronize or retry failed GitHub Issue synchronization"
                  >
                    <RefreshCw size={14} className={syncingGithubIssue ? 'spin' : ''} />
                    <span>
                      {syncingGithubIssue
                        ? 'Syncing...'
                        : bug?.github_sync_status && bug.github_sync_status !== 'synced'
                        ? 'Retry GitHub Sync'
                        : bug?.github_issue_number
                        ? 'Sync GitHub Issue'
                        : 'Push to GitHub Issues'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={openCommitModal}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <GitCommit size={14} />
                  <span>Link Commit</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={openPrModal}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <GitPullRequest size={14} />
                  <span>Link Pull Request</span>
                </button>
              </div>
            </div>

            {/* Connected Repository Banner */}
            {(repoInfo?.is_connected || repoInfo?.connected || repoInfo?.repo_name) ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.75rem 1rem',
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  marginBottom: '1rem',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <span
                    style={{
                      padding: '0.2rem 0.5rem',
                      borderRadius: '4px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      backgroundColor: '#dcfce7',
                      color: '#166534',
                      textTransform: 'uppercase',
                    }}
                  >
                    Connected Repo
                  </span>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {repoInfo?.repo_name || repoInfo?.repository?.repo_name || 'Santhosh739651/Bug-Flow'}
                  </span>
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--text-secondary)',
                      backgroundColor: 'rgba(0,0,0,0.05)',
                      padding: '0.1rem 0.4rem',
                      borderRadius: '4px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                    }}
                  >
                    <GitBranch size={11} />
                    {repoInfo?.default_branch || repoInfo?.repository?.default_branch || 'main'}
                  </span>
                </div>
                <a
                  href={repoInfo?.repo_url || repoInfo?.repository?.repo_url || 'https://github.com/Santhosh739651/Bug-Flow'}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontSize: '0.75rem',
                    color: '#2563eb',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    textDecoration: 'none',
                    fontWeight: 600,
                  }}
                >
                  <span>View Repository on GitHub</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            ) : (
              <div
                style={{
                  padding: '0.65rem 1rem',
                  backgroundColor: 'var(--bg-secondary)',
                  borderRadius: '8px',
                  border: '1px dashed var(--border-color)',
                  marginBottom: '1rem',
                  fontSize: '0.775rem',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span>No active repository connected to workspace.</span>
                <Link
                  to="/github"
                  style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'none' }}
                >
                  Configure in GitHub Integration →
                </Link>
              </div>
            )}

            {/* Linked GitHub Issue Section */}
            <div style={{ marginBottom: '1.25rem' }}>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: '0.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.4rem',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <CheckCircle2 size={14} color={bug?.github_sync_status === 'synced' || bug?.github_issue_number ? '#16a34a' : '#f59e0b'} />
                  <span>Linked GitHub Issue</span>
                  {(() => {
                    const st = bug?.github_sync_status || (bug?.github_issue_number ? 'synced' : 'not_synced');
                    const cfg =
                      st === 'synced'
                        ? { label: 'Synced', bg: '#dcfce7', color: '#166534' }
                        : st === 'rate_limited'
                        ? { label: 'Rate Limited', bg: '#fef3c7', color: '#92400e' }
                        : st === 'auth_required'
                        ? { label: 'Auth Required', bg: '#fef3c7', color: '#92400e' }
                        : st === 'failed' || st === 'error'
                        ? { label: 'Sync Failed', bg: '#fee2e2', color: '#991b1b' }
                        : st === 'not_connected'
                        ? { label: 'Not Connected', bg: '#f1f5f9', color: '#475569' }
                        : { label: 'Not Synced', bg: '#f1f5f9', color: '#475569' };
                    return (
                      <span
                        style={{
                          padding: '0.12rem 0.45rem',
                          borderRadius: '9999px',
                          fontSize: '0.675rem',
                          fontWeight: 700,
                          textTransform: 'none',
                          backgroundColor: cfg.bg,
                          color: cfg.color,
                        }}
                      >
                        {cfg.label}
                      </span>
                    );
                  })()}
                </span>
                {githubIssueData?.github_issue_url && (
                  <a
                    href={githubIssueData.github_issue_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: '0.725rem', padding: '0.2rem 0.55rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                  >
                    <span>Open Issue #{githubIssueData.github_issue_number}</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>

              {githubIssueError && (
                <div
                  style={{
                    padding: '0.65rem 0.9rem',
                    marginBottom: '0.65rem',
                    borderRadius: '8px',
                    backgroundColor: '#fef3c7',
                    border: '1px solid #fcd34d',
                    color: '#92400e',
                    fontSize: '0.78rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                  }}
                >
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>
                    {githubIssueRequiresAuth
                      ? 'GitHub Personal Access Token required to sync with private repository Santhosh739651/Bug-Flow. Configure it under GitHub Integration -> Settings.'
                      : githubIssueError}
                  </span>
                </div>
              )}

              {githubIssueData ? (
                <div
                  style={{
                    padding: '0.9rem 1rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.6rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontFamily: 'monospace',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          padding: '0.2rem 0.5rem',
                          borderRadius: '6px',
                          backgroundColor: '#0f172a',
                          color: '#38bdf8',
                        }}
                      >
                        #{githubIssueData.github_issue_number}
                      </span>
                      <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {githubIssueData.title}
                      </span>
                    </div>
                    <span
                      style={{
                        padding: '0.2rem 0.55rem',
                        borderRadius: '9999px',
                        fontSize: '0.725rem',
                        fontWeight: 700,
                        textTransform: 'capitalize',
                        backgroundColor: githubIssueData.state === 'closed' ? '#f3e8ff' : '#dcfce7',
                        color: githubIssueData.state === 'closed' ? '#7e22ce' : '#166534',
                      }}
                    >
                      {githubIssueData.state || 'open'}
                    </span>
                  </div>

                  {githubIssueData.description && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                      {githubIssueData.description}
                    </div>
                  )}

                  {Array.isArray(githubIssueData.labels) && githubIssueData.labels.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {githubIssueData.labels.map((lbl) => (
                        <span
                          key={lbl}
                          style={{
                            fontSize: '0.7rem',
                            padding: '0.15rem 0.45rem',
                            borderRadius: '9999px',
                            backgroundColor: '#e0f2fe',
                            color: '#0369a1',
                            fontWeight: 600,
                          }}
                        >
                          {lbl}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', fontSize: '0.74rem', color: 'var(--text-secondary)', paddingTop: '0.35rem', borderTop: '1px solid var(--border-color)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      <User size={12} />
                      Assignee: <strong>{githubIssueData.assignee || 'Unassigned'}</strong>
                    </span>
                    {githubIssueData.github_created_at && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Calendar size={12} />
                        Created: {new Date(githubIssueData.github_created_at).toLocaleString()}
                      </span>
                    )}
                    {githubIssueData.github_updated_at && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        <Calendar size={12} />
                        Updated: {new Date(githubIssueData.github_updated_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    padding: '1rem',
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: '8px',
                    border: '1px dashed var(--border-color)',
                    fontSize: '0.825rem',
                  }}
                >
                  <div>No GitHub Issue linked to BUG-{bug?.id} yet.</div>
                  <div style={{ fontSize: '0.725rem', color: '#64748b', marginTop: '0.25rem' }}>
                    Click <strong>Push to GitHub Issues</strong> above to create and link the corresponding GitHub Issue.
                  </div>
                </div>
              )}
            </div>

            {/* Associated Branches Section */}
            <div style={{ marginBottom: '1.25rem' }}>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: '0.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <GitBranch size={14} color="#059669" />
                <span>Associated Branches ({bugBranches.length})</span>
              </div>

              {bugBranches.length === 0 ? (
                <div
                  style={{
                    padding: '0.75rem 1rem',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: '8px',
                    border: '1px dashed var(--border-color)',
                    fontSize: '0.8rem',
                  }}
                >
                  No Git branches linked yet. Branches appear here when commits, Pull Requests, or branch names reference BUG-{bug?.id}.
                </div>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  {bugBranches.map((br) => (
                    <a
                      key={br.name}
                      href={br.branch_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        padding: '0.35rem 0.65rem',
                        borderRadius: '8px',
                        backgroundColor: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                        color: '#065f46',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                      title={`Open branch ${br.name} on GitHub (${(br.sources || []).join(', ')})`}
                    >
                      <GitBranch size={13} />
                      <code>{br.name}</code>
                      <ExternalLink size={11} />
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Commits Section */}
            <div style={{ marginBottom: '1.25rem' }}>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: '0.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <GitCommit size={14} color="#2563eb" />
                <span>Linked Commits ({commits.length})</span>
              </div>

              {commits.length === 0 ? (
                <div
                  style={{
                    padding: '1.25rem',
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: '8px',
                    border: '1px dashed var(--border-color)',
                    fontSize: '0.825rem',
                  }}
                >
                  <div>No GitHub commits linked to this defect yet.</div>
                  <div style={{ fontSize: '0.725rem', color: '#64748b', marginTop: '0.25rem' }}>
                    Mention <code>#{bug?.id}</code> in your Git commit message (e.g. <code>git commit -m "Fix defect (refs #{bug?.id})"</code>) or click <strong>Link Commit</strong>.
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {commits.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        padding: '0.75rem 1rem',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '0.65rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.5rem',
                            borderRadius: '6px',
                            backgroundColor: '#0f172a',
                            color: '#38bdf8',
                            letterSpacing: '0.05em',
                            flexShrink: 0,
                          }}
                        >
                          {c.commit_hash.substring(0, 7)}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                            {c.commit_message}
                          </div>
                          <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span>Committed by <strong>{c.author_name}</strong></span>
                            <span>•</span>
                            <span>{new Date(c.committed_at).toLocaleDateString()}</span>
                            {c.branch && (
                              <>
                                <span>•</span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                  <GitBranch size={10} />
                                  {c.branch}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        {c.commit_url && (
                          <a
                            href={c.commit_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                            title="View on GitHub"
                          >
                            <ExternalLink size={12} />
                            <span>GitHub</span>
                          </a>
                        )}
                        {(canDelete || user?.role === 'Admin' || user?.role === 'Project Manager') && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() =>
                              setUnlinkTarget({
                                type: 'commit',
                                id: c.id,
                                label: `Commit [${c.commit_hash.substring(0, 7)}]`,
                              })
                            }
                            style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                            title="Unlink Commit"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Pull Requests Section */}
            <div>
              <div
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  marginBottom: '0.5rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <GitPullRequest size={14} color="#8b5cf6" />
                <span>Linked Pull Requests ({pullRequests.length})</span>
              </div>

              {pullRequests.length === 0 ? (
                <div
                  style={{
                    padding: '1.25rem',
                    textAlign: 'center',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'var(--bg-secondary)',
                    borderRadius: '8px',
                    border: '1px dashed var(--border-color)',
                    fontSize: '0.825rem',
                  }}
                >
                  <div>No GitHub pull requests linked to this defect yet.</div>
                  <div style={{ fontSize: '0.725rem', color: '#64748b', marginTop: '0.25rem' }}>
                    Click <strong>Link Pull Request</strong> to associate an active or merged PR.
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {pullRequests.map((pr) => {
                    const isMerged = pr.pr_state === 'merged';
                    const isOpen = pr.pr_state === 'open';
                    const stateBg = isMerged ? '#f3e8ff' : isOpen ? '#dcfce7' : '#f1f5f9';
                    const stateColor = isMerged ? '#7e22ce' : isOpen ? '#166534' : '#64748b';

                    return (
                      <div
                        key={pr.id}
                        style={{
                          padding: '0.75rem 1rem',
                          borderRadius: '8px',
                          backgroundColor: 'var(--bg-secondary)',
                          border: '1px solid var(--border-color)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '0.65rem',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                          <span
                            style={{
                              fontFamily: 'monospace',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              padding: '0.2rem 0.5rem',
                              borderRadius: '6px',
                              backgroundColor: '#1e1b4b',
                              color: '#a78bfa',
                              flexShrink: 0,
                            }}
                          >
                            #{pr.pr_number}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                              {pr.pr_title}
                            </div>
                            <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  padding: '0.1rem 0.4rem',
                                  borderRadius: '4px',
                                  fontSize: '0.675rem',
                                  fontWeight: 700,
                                  backgroundColor: stateBg,
                                  color: stateColor,
                                  textTransform: 'uppercase',
                                }}
                              >
                                {pr.pr_state}
                              </span>
                              <span>By <strong>{pr.author_name}</strong></span>
                              {pr.created_at && (
                                <>
                                  <span>•</span>
                                  <span>{new Date(pr.created_at).toLocaleDateString()}</span>
                                </>
                              )}
                              {pr.target_branch && (
                                <>
                                  <span>•</span>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                    <GitBranch size={10} />
                                    {pr.source_branch ? `${pr.source_branch} → ${pr.target_branch}` : pr.target_branch}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          {pr.pr_url && (
                            <a
                              href={pr.pr_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                              title="Open Pull Request on GitHub"
                            >
                              <ExternalLink size={12} />
                              <span>View PR</span>
                            </a>
                          )}
                          {(canDelete || user?.role === 'Admin' || user?.role === 'Project Manager') && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() =>
                                setUnlinkTarget({
                                  type: 'pr',
                                  id: pr.id,
                                  label: `Pull Request #${pr.pr_number}`,
                                })
                              }
                              style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                              title="Unlink Pull Request"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Discussion & Comments (Day 2 Deliverable: Author & Timestamp) */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <MessageSquare size={18} color="#2563eb" />
                <span>Discussion & Comments ({comments.length})</span>
              </h3>
            </div>

            {/* Existing Comments */}
            {comments.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '1.5rem', color: '#94a3b8', fontSize: '0.875rem' }}>
                No comments on this defect yet. Join the conversation below.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
                {comments.map((comment) => (
                  <div
                    key={comment.id}
                    style={{
                      padding: '1rem',
                      borderRadius: '10px',
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div
                          style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '50%',
                            backgroundColor: '#2563eb',
                            color: '#ffffff',
                            fontWeight: 700,
                            fontSize: '0.75rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textTransform: 'uppercase',
                          }}
                        >
                          {comment.username ? comment.username.charAt(0) : 'U'}
                        </div>
                        <span style={{ fontSize: '0.875rem', fontWeight: 700, color: '#1e293b' }}>
                          {comment.username || (comment.user_id ? `User #${comment.user_id}` : 'Anonymous')}
                        </span>
                      </div>
                      <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        {new Date(comment.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p style={{ fontSize: '0.9rem', color: '#334155', lineHeight: 1.5, whiteSpace: 'pre-wrap', paddingLeft: '2.1rem' }}>
                      {comment.content}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Add Comment Form */}
            <form onSubmit={handleCommentSubmit} style={{ borderTop: '1px solid #f1f5f9', paddingTop: '1.25rem' }}>
              <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                <textarea
                  className="form-textarea"
                  style={{ minHeight: '85px' }}
                  placeholder="Discuss defect root cause, post reproduction logs, or update status..."
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  disabled={commentLoading}
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={commentLoading || !newComment.trim()}
                >
                  <Send size={14} />
                  <span>{commentLoading ? 'Posting...' : 'Post Comment'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Activity Log & Audit Trail (Day 2 Deliverable) */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <History size={18} color="#2563eb" />
                <span>Activity & Audit Trail</span>
              </h3>
            </div>

            {activities.length === 0 ? (
              <p style={{ color: '#94a3b8', fontSize: '0.875rem' }}>No recorded activity history.</p>
            ) : (
              <div style={{ position: 'relative', paddingLeft: '1.5rem' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: '7px',
                    top: '8px',
                    bottom: '8px',
                    width: '2px',
                    backgroundColor: '#e2e8f0',
                  }}
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {activities.map((act) => (
                    <div key={act.id} style={{ position: 'relative' }}>
                      <div
                        style={{
                          position: 'absolute',
                          left: '-1.5rem',
                          top: '3px',
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          backgroundColor: '#2563eb',
                          border: '3px solid #ffffff',
                          boxShadow: '0 0 0 1px #bfdbfe',
                        }}
                      />
                      <div style={{ fontSize: '0.825rem', color: '#1e293b' }}>
                        <strong style={{ color: '#0f172a' }}>{act.action}</strong>:{' '}
                        <span style={{ color: '#475569' }}>{act.details}</span>
                      </div>
                      <div style={{ fontSize: '0.725rem', color: '#94a3b8', marginTop: '2px' }}>
                        {new Date(act.created_at).toLocaleString()}{' '}
                        {act.username && `• By @${act.username}`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Workflow Lifecycle Transition Panel & Attributes */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Day 4: Workflow Lifecycle Automation Card */}
          <div className="card" style={{ borderTop: '4px solid #2563eb' }}>
            <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a', marginBottom: '0.5rem' }}>
              Workflow Lifecycle Control
            </h3>
            <p style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '1rem', lineHeight: 1.4 }}>
              Current Status: <strong>{bug.status}</strong>. Only permitted lifecycle transitions are allowed according to the defect state machine:
            </p>

            {/* Lifecycle Stages Breadcrumb */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.25rem',
                fontSize: '0.7rem',
                fontWeight: 600,
                color: '#64748b',
                marginBottom: '1.25rem',
                flexWrap: 'wrap',
                padding: '0.6rem',
                backgroundColor: '#f8fafc',
                borderRadius: '8px',
              }}
            >
              {['Open', 'In Progress', 'Testing', 'Resolved', 'Closed'].map((stage, idx) => {
                const isCurrent = bug.status === stage;
                return (
                  <React.Fragment key={stage}>
                    {idx > 0 && <ChevronRight size={12} color="#94a3b8" />}
                    <span
                      style={{
                        color: isCurrent ? '#2563eb' : '#64748b',
                        fontWeight: isCurrent ? 800 : 500,
                        backgroundColor: isCurrent ? '#dbeafe' : 'transparent',
                        padding: isCurrent ? '0.15rem 0.4rem' : 0,
                        borderRadius: '4px',
                      }}
                    >
                      {stage}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Permitted Action Buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                Permitted Status Actions:
              </div>

              {permittedNext.length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: '#94a3b8', fontStyle: 'italic' }}>
                  No further transitions allowed from current status.
                </div>
              ) : (
                permittedNext.map((st) => (
                  <button
                    key={st}
                    onClick={() => handleStatusChange(st)}
                    disabled={statusLoading || (!canEditAnyBug && bug.assigned_to !== user?.id)}
                    className="btn btn-secondary"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.65rem 0.85rem',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                    }}
                  >
                    <span>Advance to: {st}</span>
                    <ArrowRightCircle size={16} color="#2563eb" />
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Defect Metadata Card */}
          <div className="card">
            <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a', marginBottom: '1rem' }}>
              Defect Attributes
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.85rem' }}>
              <div>
                <span style={{ color: '#64748b', display: 'block', marginBottom: '0.25rem' }}>
                  Sprint Assignment
                </span>
                {bug.sprint_name ? (
                  <Link
                    to="/sprints"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontWeight: 600,
                      color: '#2563eb',
                      backgroundColor: '#eff6ff',
                      padding: '0.25rem 0.6rem',
                      borderRadius: '6px',
                    }}
                  >
                    <FolderKanban size={14} />
                    <span>{bug.sprint_name}</span>
                  </Link>
                ) : (
                  <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>
                    Unassigned (Product Backlog)
                  </span>
                )}
              </div>

              <div>
                <span style={{ color: '#64748b', display: 'block', marginBottom: '0.25rem' }}>
                  Assigned Developer
                </span>
                {bug.assigned_to ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <span style={{ fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <User size={14} color="#2563eb" />
                      {bug.assigned_to_username ? `@${bug.assigned_to_username}` : `Developer #${bug.assigned_to}`}
                    </span>
                    {bug.assigned_to_github_username && (
                      <a
                        href={`https://github.com/${bug.assigned_to_github_username}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          fontSize: '0.74rem',
                          color: '#2563eb',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          textDecoration: 'none',
                          fontWeight: 600,
                        }}
                      >
                        <GitBranch size={12} />
                        <span>GitHub: @{bug.assigned_to_github_username}</span>
                        <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                ) : (
                  <span style={{ color: '#94a3b8', fontStyle: 'italic' }}>Unassigned</span>
                )}
              </div>

              <div>
                <span style={{ color: '#64748b', display: 'block', marginBottom: '0.25rem' }}>
                  Business Impact
                </span>
                <span style={{ fontWeight: 600, color: '#1e293b' }}>
                  {bug.business_impact || 'Moderate'}
                </span>
              </div>

              <div>
                <span style={{ color: '#64748b', display: 'block', marginBottom: '0.25rem' }}>
                  Created At
                </span>
                <span style={{ color: '#475569', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Calendar size={14} color="#64748b" />
                  {bug.created_at ? new Date(bug.created_at).toLocaleString() : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <ConfirmDialog
          isOpen={showDeleteModal}
          title={`Delete Defect #${bug.id}?`}
          message={`Are you sure you want to permanently delete defect "${bug.title}"? This action cannot be undone.`}
          confirmLabel="Delete Defect"
          confirmVariant="danger"
          loading={deleteLoading}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setShowDeleteModal(false)}
        />
      )}

      {/* Assign Modal */}
      {showAssignModal && (
        <Modal
          isOpen={showAssignModal}
          title={`Assign Defect #${bug.id}`}
          onClose={() => setShowAssignModal(false)}
        >
          <form onSubmit={handleAssignSubmit}>
            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#1e293b' }}>
                {bug.title}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.25rem' }}>
                Currently assigned to:{' '}
                <strong>{bug.assigned_to_username || 'Unassigned'}</strong>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="devAssignSelect">
                Select Developer
              </label>
              <select
                id="devAssignSelect"
                className="form-select"
                value={assignDevId}
                onChange={(e) => setAssignDevId(e.target.value)}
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
                onClick={() => setShowAssignModal(false)}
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

      {/* GitHub: Link Commit Modal */}
      {showCommitModal && (
        <Modal
          isOpen={showCommitModal}
          title={`Link GitHub Commit to Defect #${bug?.id}`}
          onClose={() => setShowCommitModal(false)}
          maxWidth="720px"
        >
          {/* Connected Repo Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.6rem 0.85rem',
              backgroundColor: 'var(--bg-secondary)',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              marginBottom: '1rem',
              flexWrap: 'wrap',
              gap: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
              <GitBranch size={14} color="#2563eb" />
              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                {repoInfo?.repo_name || 'Santhosh739651/Bug-Flow'}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                ({repoInfo?.default_branch || 'main'})
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleAutoLinkCommits}
                disabled={autoLinkingCommits || remoteCommitsLoading}
                style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
                title={`Scan GitHub commits referencing #${bug?.id}`}
              >
                <CheckCircle2 size={13} />
                <span>{autoLinkingCommits ? 'Scanning...' : `Auto-Link #${bug?.id}`}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={fetchRemoteCommits}
                disabled={remoteCommitsLoading}
                style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
                title="Refresh commits from GitHub"
              >
                <RefreshCw size={13} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Modal Tabs */}
          <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '1px solid var(--border-color)', marginBottom: '1rem' }}>
            <button
              type="button"
              onClick={() => setCommitModalTab('github')}
              style={{
                padding: '0.5rem 0.9rem',
                fontSize: '0.825rem',
                fontWeight: 600,
                background: 'none',
                border: 'none',
                borderBottom: commitModalTab === 'github' ? '2px solid #2563eb' : '2px solid transparent',
                color: commitModalTab === 'github' ? '#2563eb' : 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Repository Commits ({remoteCommits.length})
            </button>
            <button
              type="button"
              onClick={() => setCommitModalTab('manual')}
              style={{
                padding: '0.5rem 0.9rem',
                fontSize: '0.825rem',
                fontWeight: 600,
                background: 'none',
                border: 'none',
                borderBottom: commitModalTab === 'manual' ? '2px solid #2563eb' : '2px solid transparent',
                color: commitModalTab === 'manual' ? '#2563eb' : 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Link by Commit Reference / SHA
            </button>
          </div>

          {commitModalTab === 'github' ? (
            <div>
              {/* Search Bar */}
              <div style={{ position: 'relative', marginBottom: '0.85rem' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  className="form-input"
                  placeholder="Search commits by SHA, message, or author..."
                  value={commitSearchQuery}
                  onChange={(e) => setCommitSearchQuery(e.target.value)}
                  style={{ paddingLeft: '2.1rem' }}
                />
              </div>

              {remoteCommitsLoading ? (
                <div style={{ padding: '2rem', textAlign: 'center' }}>
                  <LoadingSpinner message="Fetching actual commits from GitHub..." />
                </div>
              ) : remoteCommitsError ? (
                <div
                  style={{
                    padding: '1rem',
                    borderRadius: '8px',
                    backgroundColor: '#fffbeb',
                    border: '1px solid #fde68a',
                    color: '#92400e',
                    fontSize: '0.825rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', marginBottom: '0.65rem' }}>
                    <AlertCircle size={18} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>
                        Unable to Retrieve Remote Commits from GitHub
                      </div>
                      <div style={{ lineHeight: 1.45 }}>{remoteCommitsError}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', paddingLeft: '1.75rem' }}>
                    {remoteCommitsRequiresAuth && (
                      <Link
                        to="/github"
                        className="btn btn-primary btn-sm"
                        style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                      >
                        Configure PAT in GitHub Integration →
                      </Link>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setCommitModalTab('manual')}
                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                    >
                      Enter Commit Reference Manually
                    </button>
                  </div>
                </div>
              ) : (
                (() => {
                  const q = commitSearchQuery.trim().toLowerCase();
                  const filteredCommits = remoteCommits.filter((c) => {
                    if (!q) return true;
                    return (
                      c.commit_hash.toLowerCase().includes(q) ||
                      c.commit_message.toLowerCase().includes(q) ||
                      (c.author_name || '').toLowerCase().includes(q)
                    );
                  });

                  if (filteredCommits.length === 0) {
                    return (
                      <div style={{ padding: '1.75rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                        {remoteCommits.length === 0
                          ? 'No commits found on this branch in the connected GitHub repository.'
                          : 'No commits match your search filter.'}
                      </div>
                    );
                  }

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', maxHeight: '360px', overflowY: 'auto', paddingRight: '2px' }}>
                      {filteredCommits.map((c) => (
                        <div
                          key={c.commit_hash}
                          style={{
                            padding: '0.75rem 0.9rem',
                            borderRadius: '8px',
                            backgroundColor: c.matches_current_bug ? '#eff6ff' : 'var(--bg-secondary)',
                            border: c.matches_current_bug ? '1px solid #93c5fd' : '1px solid var(--border-color)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.75rem',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                              <span
                                style={{
                                  fontFamily: 'monospace',
                                  fontSize: '0.775rem',
                                  fontWeight: 700,
                                  padding: '0.15rem 0.45rem',
                                  borderRadius: '5px',
                                  backgroundColor: '#0f172a',
                                  color: '#38bdf8',
                                }}
                              >
                                {c.commit_hash.substring(0, 7)}
                              </span>
                              {c.matches_current_bug && (
                                <span style={{ fontSize: '0.675rem', fontWeight: 700, padding: '0.1rem 0.4rem', borderRadius: '4px', backgroundColor: '#dcfce7', color: '#166534' }}>
                                  ✓ Matches #{bug?.id}
                                </span>
                              )}
                              {!c.matches_current_bug && c.detected_bug_ids?.length > 0 && (
                                <span style={{ fontSize: '0.675rem', fontWeight: 600, padding: '0.1rem 0.4rem', borderRadius: '4px', backgroundColor: '#e2e8f0', color: '#334155' }}>
                                  Refs: {c.detected_bug_ids.map((bid) => `#${bid}`).join(', ')}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                              {c.commit_message}
                            </div>
                            <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                              By <strong>{c.author_name}</strong> •{' '}
                              {c.committed_at ? new Date(c.committed_at).toLocaleString() : '—'}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                            {c.commit_url && (
                              <a
                                href={c.commit_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: '0.25rem 0.45rem', fontSize: '0.725rem' }}
                                title="View Commit on GitHub"
                              >
                                <ExternalLink size={12} />
                              </a>
                            )}
                            {c.already_linked ? (
                              <span
                                style={{
                                  fontSize: '0.725rem',
                                  fontWeight: 700,
                                  color: '#16a34a',
                                  padding: '0.25rem 0.55rem',
                                  backgroundColor: '#dcfce7',
                                  borderRadius: '6px',
                                }}
                              >
                                Already Linked
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleSelectAndLinkCommit(c)}
                                disabled={linkingCommitSha === c.commit_hash}
                                style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                              >
                                {linkingCommitSha === c.commit_hash ? 'Linking...' : 'Link Commit'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()
              )}
            </div>
          ) : (
            <form onSubmit={(e) => handleLinkCommit(e, false)}>
              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label className="form-label" htmlFor="commitSha">
                  Commit SHA Hash *
                </label>
                <input
                  id="commitSha"
                  type="text"
                  className="form-input"
                  placeholder="e.g. ef8a91e627743a749bc4ee204045c0e33eb04e88"
                  value={commitSha}
                  onChange={(e) => setCommitSha(e.target.value)}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Full or short 7-40 character Git commit hash
                </span>
              </div>

              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label className="form-label" htmlFor="commitMsg">
                  Commit Message *
                </label>
                <textarea
                  id="commitMsg"
                  className="form-input"
                  rows={3}
                  placeholder={`e.g. Fix login validation error (refs #${bug?.id})`}
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  required
                />
                {(() => {
                  const detected = detectBugIdsInMessage(commitMsg);
                  if (detected.length === 0) return null;
                  const includesCurrent = detected.includes(Number(id));
                  return (
                    <div
                      style={{
                        marginTop: '0.4rem',
                        padding: '0.4rem 0.65rem',
                        borderRadius: '6px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        backgroundColor: includesCurrent ? '#dcfce7' : '#eff6ff',
                        color: includesCurrent ? '#166534' : '#1e40af',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>
                        ✓ Recognized Bug Reference(s) in commit message: {detected.map((bid) => `#${bid}`).join(', ')}
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem' }}
                        disabled={commitLoading || !commitSha.trim()}
                        onClick={() => handleLinkCommit(null, true)}
                      >
                        Link to Referenced Bug(s)
                      </button>
                    </div>
                  );
                })()}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="commitBranch">
                    Branch Name
                  </label>
                  <input
                    id="commitBranch"
                    type="text"
                    className="form-input"
                    placeholder="main"
                    value={commitBranch}
                    onChange={(e) => setCommitBranch(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="commitAuthor">
                    Author Name
                  </label>
                  <input
                    id="commitAuthor"
                    type="text"
                    className="form-input"
                    placeholder={user?.username || 'Developer'}
                    value={commitAuthor}
                    onChange={(e) => setCommitAuthor(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowCommitModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={commitLoading}
                >
                  {commitLoading ? 'Linking Commit...' : `Link to Defect #${bug?.id}`}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {/* GitHub: Link Pull Request Modal */}
      {showPrModal && (
        <Modal
          isOpen={showPrModal}
          title={`Link GitHub Pull Request to Defect #${bug?.id}`}
          onClose={() => setShowPrModal(false)}
          maxWidth="740px"
        >
          {/* Connected Repo Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.6rem 0.85rem',
              backgroundColor: 'var(--bg-secondary)',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              marginBottom: '1rem',
              flexWrap: 'wrap',
              gap: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
              <GitPullRequest size={14} color="#8b5cf6" />
              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                {repoInfo?.repo_name || 'Santhosh739651/Bug-Flow'}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                (All PR states: Open, Merged, Closed)
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={fetchRemotePullRequests}
              disabled={remotePrsLoading}
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}
              title="Refresh pull requests from GitHub"
            >
              <RefreshCw size={13} />
              <span>Refresh</span>
            </button>
          </div>

          {/* Modal Tabs */}
          <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '1px solid var(--border-color)', marginBottom: '1rem' }}>
            <button
              type="button"
              onClick={() => setPrModalTab('github')}
              style={{
                padding: '0.5rem 0.9rem',
                fontSize: '0.825rem',
                fontWeight: 600,
                background: 'none',
                border: 'none',
                borderBottom: prModalTab === 'github' ? '2px solid #2563eb' : '2px solid transparent',
                color: prModalTab === 'github' ? '#2563eb' : 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Repository Pull Requests ({remotePrs.length})
            </button>
            <button
              type="button"
              onClick={() => setPrModalTab('manual')}
              style={{
                padding: '0.5rem 0.9rem',
                fontSize: '0.825rem',
                fontWeight: 600,
                background: 'none',
                border: 'none',
                borderBottom: prModalTab === 'manual' ? '2px solid #2563eb' : '2px solid transparent',
                color: prModalTab === 'manual' ? '#2563eb' : 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Manual PR Entry
            </button>
          </div>

          {prModalTab === 'github' ? (
            <div>
              {/* Search & Filter Row */}
              <div style={{ display: 'flex', gap: '0.65rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
                  <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Search PR by #number, title, author, or branch..."
                    value={prSearchQuery}
                    onChange={(e) => setPrSearchQuery(e.target.value)}
                    style={{ paddingLeft: '2.1rem' }}
                  />
                </div>
                <select
                  className="form-select"
                  value={prStateFilter}
                  onChange={(e) => setPrStateFilter(e.target.value)}
                  style={{ width: '140px' }}
                >
                  <option value="all">All States</option>
                  <option value="open">Open</option>
                  <option value="merged">Merged</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              {remotePrsLoading ? (
                <div style={{ padding: '2rem', textAlign: 'center' }}>
                  <LoadingSpinner message="Fetching pull requests from GitHub..." />
                </div>
              ) : remotePrsError ? (
                <div
                  style={{
                    padding: '1rem',
                    borderRadius: '8px',
                    backgroundColor: '#fffbeb',
                    border: '1px solid #fde68a',
                    color: '#92400e',
                    fontSize: '0.825rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', marginBottom: '0.65rem' }}>
                    <AlertCircle size={18} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>
                        Unable to Retrieve Pull Requests from GitHub
                      </div>
                      <div style={{ lineHeight: 1.45 }}>{remotePrsError}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', paddingLeft: '1.75rem' }}>
                    {remotePrsRequiresAuth && (
                      <Link
                        to="/github"
                        className="btn btn-primary btn-sm"
                        style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                      >
                        Configure PAT in GitHub Integration →
                      </Link>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setPrModalTab('manual')}
                      style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                    >
                      Enter PR Details Manually
                    </button>
                  </div>
                </div>
              ) : (
                (() => {
                  const q = prSearchQuery.trim().toLowerCase();
                  const filteredPrs = remotePrs.filter((pr) => {
                    if (prStateFilter !== 'all' && (pr.state || '').toLowerCase() !== prStateFilter) {
                      return false;
                    }
                    if (!q) return true;
                    return (
                      String(pr.pr_number).includes(q) ||
                      (pr.title || '').toLowerCase().includes(q) ||
                      (pr.author_name || '').toLowerCase().includes(q) ||
                      (pr.source_branch || '').toLowerCase().includes(q)
                    );
                  });

                  if (filteredPrs.length === 0) {
                    return (
                      <div style={{ padding: '1.75rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                        {remotePrs.length === 0
                          ? 'No pull requests found in the connected GitHub repository.'
                          : 'No pull requests match your search or state filter.'}
                      </div>
                    );
                  }

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', maxHeight: '360px', overflowY: 'auto', paddingRight: '2px' }}>
                      {filteredPrs.map((pr) => {
                        const isMerged = pr.state === 'merged';
                        const isOpen = pr.state === 'open';
                        const stateBg = isMerged ? '#f3e8ff' : isOpen ? '#dcfce7' : '#f1f5f9';
                        const stateColor = isMerged ? '#7e22ce' : isOpen ? '#166534' : '#64748b';

                        return (
                          <div
                            key={pr.pr_number}
                            style={{
                              padding: '0.75rem 0.9rem',
                              borderRadius: '8px',
                              backgroundColor: pr.matches_current_bug ? '#f5f3ff' : 'var(--bg-secondary)',
                              border: pr.matches_current_bug ? '1px solid #c4b5fd' : '1px solid var(--border-color)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.75rem',
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                                <span
                                  style={{
                                    fontFamily: 'monospace',
                                    fontSize: '0.775rem',
                                    fontWeight: 700,
                                    padding: '0.15rem 0.45rem',
                                    borderRadius: '5px',
                                    backgroundColor: '#1e1b4b',
                                    color: '#a78bfa',
                                  }}
                                >
                                  #{pr.pr_number}
                                </span>
                                <span
                                  style={{
                                    padding: '0.1rem 0.4rem',
                                    borderRadius: '4px',
                                    fontSize: '0.675rem',
                                    fontWeight: 700,
                                    backgroundColor: stateBg,
                                    color: stateColor,
                                    textTransform: 'uppercase',
                                  }}
                                >
                                  {pr.state}
                                </span>
                                {pr.matches_current_bug && (
                                  <span style={{ fontSize: '0.675rem', fontWeight: 700, padding: '0.1rem 0.4rem', borderRadius: '4px', backgroundColor: '#dcfce7', color: '#166534' }}>
                                    ✓ Matches #{bug?.id}
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                                {pr.title}
                              </div>
                              <div style={{ fontSize: '0.725rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                                By <strong>{pr.author_name}</strong> • Created{' '}
                                {pr.created_at ? new Date(pr.created_at).toLocaleDateString() : '—'}
                                {pr.source_branch && ` • ${pr.source_branch} → ${pr.target_branch || 'main'}`}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                              {pr.pr_url && (
                                <a
                                  href={pr.pr_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-secondary btn-sm"
                                  style={{ padding: '0.25rem 0.45rem', fontSize: '0.725rem' }}
                                  title="View PR on GitHub"
                                >
                                  <ExternalLink size={12} />
                                </a>
                              )}
                              {pr.already_linked ? (
                                <span
                                  style={{
                                    fontSize: '0.725rem',
                                    fontWeight: 700,
                                    color: '#16a34a',
                                    padding: '0.25rem 0.55rem',
                                    backgroundColor: '#dcfce7',
                                    borderRadius: '6px',
                                  }}
                                >
                                  Already Linked
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handleSelectAndLinkPr(pr)}
                                  disabled={linkingPrNumber === pr.pr_number}
                                  style={{ fontSize: '0.75rem', padding: '0.3rem 0.65rem' }}
                                >
                                  {linkingPrNumber === pr.pr_number ? 'Linking...' : 'Link PR'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              )}
            </div>
          ) : (
            <form onSubmit={handleLinkPullRequest}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.75rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="prNumber">
                    PR Number *
                  </label>
                  <input
                    id="prNumber"
                    type="number"
                    className="form-input"
                    placeholder="e.g. 42"
                    value={prNumber}
                    onChange={(e) => setPrNumber(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="prState">
                    State *
                  </label>
                  <select
                    id="prState"
                    className="form-select"
                    value={prState}
                    onChange={(e) => setPrState(e.target.value)}
                  >
                    <option value="open">Open</option>
                    <option value="merged">Merged</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label className="form-label" htmlFor="prTitle">
                  Pull Request Title *
                </label>
                <input
                  id="prTitle"
                  type="text"
                  className="form-input"
                  placeholder={`e.g. fix: resolve defect (fixes #${bug?.id})`}
                  value={prTitle}
                  onChange={(e) => setPrTitle(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="prSourceBranch">
                    Source Branch
                  </label>
                  <input
                    id="prSourceBranch"
                    type="text"
                    className="form-input"
                    placeholder="e.g. bugfix/auth-leak"
                    value={prSourceBranch}
                    onChange={(e) => setPrSourceBranch(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="prTargetBranch">
                    Target Branch
                  </label>
                  <input
                    id="prTargetBranch"
                    type="text"
                    className="form-input"
                    placeholder="main"
                    value={prTargetBranch}
                    onChange={(e) => setPrTargetBranch(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label className="form-label" htmlFor="prUrl">
                  GitHub Pull Request URL
                </label>
                <input
                  id="prUrl"
                  type="url"
                  className="form-input"
                  placeholder={`https://github.com/${repoInfo?.repo_name || 'Santhosh739651/Bug-Flow'}/pull/42`}
                  value={prUrl}
                  onChange={(e) => setPrUrl(e.target.value)}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                <label className="form-label" htmlFor="prAuthor">
                  Author
                </label>
                <input
                  id="prAuthor"
                  type="text"
                  className="form-input"
                  placeholder={user?.username || 'Developer'}
                  value={prAuthor}
                  onChange={(e) => setPrAuthor(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowPrModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={prLoading}
                >
                  {prLoading ? 'Linking PR...' : 'Link Pull Request'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {/* Unlink GitHub Reference Confirmation Modal */}
      {unlinkTarget && (
        <ConfirmDialog
          isOpen={Boolean(unlinkTarget)}
          title={`Unlink ${unlinkTarget.label}?`}
          message={`Are you sure you want to unlink ${unlinkTarget.label} from Defect #${bug?.id}?`}
          confirmText="Unlink"
          isDanger={true}
          loading={unlinkLoading}
          onConfirm={handleConfirmUnlink}
          onClose={() => setUnlinkTarget(null)}
        />
      )}
    </div>
  );
};

export default IssueDetailPage;
