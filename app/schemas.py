from datetime import datetime
from enum import Enum
from typing import Optional, List, Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


class UserRole(str, Enum):
    ADMIN = "Admin"
    PROJECT_MANAGER = "Project Manager"
    DEVELOPER = "Developer"
    TESTER = "Tester"


class BugPriority(str, Enum):
    LOW = "Low"
    MEDIUM = "Medium"
    HIGH = "High"
    CRITICAL = "Critical"
    P1 = "P1"
    P2 = "P2"
    P3 = "P3"
    P4 = "P4"


class BugStatus(str, Enum):
    OPEN = "Open"
    IN_PROGRESS = "In Progress"
    TESTING = "Testing"
    RESOLVED = "Resolved"
    CLOSED = "Closed"


class IssueType(str, Enum):
    BUG = "Bug"
    FEATURE_REQUEST = "Feature Request"
    ENHANCEMENT = "Enhancement"
    TECHNICAL_DEBT = "Technical Debt"


class IssueSeverity(str, Enum):
    CRITICAL = "Critical"
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"


class UserLogin(BaseModel):
    username: str
    password: str


class UserCreate(BaseModel):
    full_name: Optional[str] = None
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: EmailStr
    role: UserRole
    github_username: Optional[str] = None


class DeveloperGitHubMappingUpdate(BaseModel):
    github_username: Optional[str] = Field(default=None, max_length=100)


class SprintCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    goal: Optional[str] = None
    start_date: datetime
    end_date: datetime
    status: Optional[str] = "Active"


class SprintUpdate(BaseModel):
    name: Optional[str] = None
    goal: Optional[str] = None
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    status: Optional[str] = None


class SprintResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    goal: Optional[str] = None
    start_date: datetime
    end_date: datetime
    status: str
    created_at: datetime
    issue_count: Optional[int] = 0


class BugCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=1)
    priority: BugPriority = BugPriority.MEDIUM
    issue_type: Optional[str] = "Bug"
    severity: Optional[str] = "Medium"
    affected_module: Optional[str] = "General"
    business_impact: Optional[str] = "Moderate"
    sprint_id: Optional[int] = None


class BugAssign(BaseModel):
    assigned_to: Optional[int] = Field(default=None, ge=0)


class BugResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    priority: BugPriority
    status: BugStatus
    issue_type: Optional[str] = "Bug"
    severity: Optional[str] = "Medium"
    affected_module: Optional[str] = "General"
    business_impact: Optional[str] = "Moderate"
    assigned_to: Optional[int] = None
    assigned_to_username: Optional[str] = None
    assigned_to_github_username: Optional[str] = None
    sprint_id: Optional[int] = None
    sprint_name: Optional[str] = None
    sprint_end_date: Optional[datetime] = None
    created_at: Optional[datetime] = None
    commit_count: Optional[int] = 0
    github_issue_number: Optional[int] = None
    github_issue_url: Optional[str] = None
    github_sync_status: Optional[str] = None
    github_sync_message: Optional[str] = None


class CommentCreate(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


class CommentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    bug_id: int
    user_id: Optional[int] = None
    username: Optional[str] = None
    content: str
    created_at: datetime


class BugActivityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    bug_id: int
    user_id: Optional[int] = None
    username: Optional[str] = None
    action: str
    details: str
    created_at: datetime


class AttachmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    bug_id: int
    user_id: Optional[int] = None
    uploader_username: Optional[str] = None
    filename: str
    file_path: str
    file_size: int
    content_type: Optional[str] = None
    uploaded_at: datetime


class AssignIssuesToSprint(BaseModel):
    issue_ids: List[int]


# ==========================================
# Milestone 3 Schemas: GitHub, CI/CD, Analytics
# ==========================================

class GitHubCommitCreate(BaseModel):
    commit_hash: str = Field(min_length=6, max_length=40)
    commit_message: str = Field(min_length=1)
    author_name: str = Field(min_length=1, max_length=100)
    author_email: Optional[str] = None
    commit_url: Optional[str] = None
    branch: Optional[str] = "main"
    committed_at: Optional[datetime] = None


class GitHubCommitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    bug_id: Optional[int] = None
    commit_hash: str
    commit_message: str
    author_name: str
    author_email: Optional[str] = None
    branch: Optional[str] = "main"
    commit_url: Optional[str] = None
    bug_title: Optional[str] = None
    committed_at: datetime
    created_at: datetime


class GitHubIntegrationCreate(BaseModel):
    repo_name: str = Field(min_length=1, max_length=200)
    repo_url: Optional[str] = None
    owner: Optional[str] = None
    default_branch: Optional[str] = "main"
    access_token: Optional[str] = None
    webhook_secret: Optional[str] = None
    is_active: Optional[bool] = True


class GitHubIntegrationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    repo_name: str
    repo_url: str
    owner: Optional[str] = "santhosh"
    default_branch: str
    is_active: bool
    has_token: Optional[bool] = False
    stars_count: Optional[int] = 0
    forks_count: Optional[int] = 0
    open_issues_count: Optional[int] = 0
    last_synced_at: Optional[datetime] = None
    connected_at: datetime
    updated_at: datetime
    total_linked_commits: Optional[int] = 0
    total_pull_requests: Optional[int] = 0


class GitHubStatusResponse(BaseModel):
    is_connected: bool
    repo_name: Optional[str] = None
    repo_url: Optional[str] = None
    owner: Optional[str] = None
    default_branch: Optional[str] = "main"
    has_token: bool = False
    requires_auth: bool = False
    auth_message: Optional[str] = None
    stars_count: int = 0
    forks_count: int = 0
    open_issues_count: int = 0
    last_synced_at: Optional[datetime] = None
    total_commits: int = 0
    total_pull_requests: int = 0
    total_linked_issues: int = 0
    connected_at: Optional[datetime] = None


class GitHubPullRequestCreate(BaseModel):
    pr_number: int
    title: Optional[str] = None
    pr_title: Optional[str] = None
    state: Optional[str] = None
    pr_state: Optional[str] = None
    author_name: str = Field(min_length=1, max_length=100)
    author_avatar_url: Optional[str] = None
    source_branch: Optional[str] = None
    target_branch: Optional[str] = "main"
    pr_url: Optional[str] = None
    bug_id: Optional[int] = None
    created_at: Optional[datetime] = None
    merged_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None

    @model_validator(mode="before")
    @classmethod
    def populate_pr_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if not data.get("title") and data.get("pr_title"):
                data["title"] = data["pr_title"]
            if not data.get("pr_title") and data.get("title"):
                data["pr_title"] = data["title"]
            if not data.get("state") and data.get("pr_state"):
                data["state"] = data["pr_state"]
            if not data.get("pr_state") and data.get("state"):
                data["pr_state"] = data["state"]
            if not data.get("state"):
                data["state"] = "open"
            if not data.get("title"):
                data["title"] = "Pull Request"
        return data


class GitHubPullRequestResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    pr_number: int
    title: str
    state: str
    pr_title: Optional[str] = None
    pr_state: Optional[str] = None
    author_name: str
    author_avatar_url: Optional[str] = None
    source_branch: Optional[str] = None
    target_branch: str
    pr_url: Optional[str] = None
    bug_id: Optional[int] = None
    bug_title: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    merged_at: Optional[datetime] = None
    closed_at: Optional[datetime] = None

    @model_validator(mode="before")
    @classmethod
    def populate_response_aliases(cls, data: Any) -> Any:
        if hasattr(data, "title") and not hasattr(data, "pr_title"):
            setattr(data, "pr_title", data.title)
        if hasattr(data, "state") and not hasattr(data, "pr_state"):
            setattr(data, "pr_state", data.state)
        elif isinstance(data, dict):
            if "title" in data and "pr_title" not in data:
                data["pr_title"] = data["title"]
            if "state" in data and "pr_state" not in data:
                data["pr_state"] = data["state"]
        return data


class GitHubActivityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    activity_type: str
    developer: str
    description: str
    status: str
    ref_url: Optional[str] = None
    activity_date: datetime
    created_at: datetime


class CICDBuildCreate(BaseModel):
    workflow_name: Optional[str] = "BugFlow CI/CD Pipeline"
    commit_hash: str = Field(min_length=6, max_length=40)
    branch: Optional[str] = "main"
    status: Optional[str] = "Success"
    triggered_by: Optional[str] = "push"
    test_summary: Optional[str] = "All automated tests passed"
    duration_seconds: Optional[int] = 30
    build_url: Optional[str] = None


class CICDBuildResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    workflow_name: str
    commit_hash: str
    branch: str
    status: str
    triggered_by: str
    test_summary: Optional[str] = None
    duration_seconds: int
    build_url: Optional[str] = None
    started_at: datetime
    completed_at: datetime


class BugPriorityUpdate(BaseModel):
    priority: BugPriority


class BugSeverityUpdate(BaseModel):
    severity: str = Field(min_length=2, max_length=20)


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: Optional[str] = None
    code_size_kloc: Optional[float] = Field(default=None, gt=0)


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str] = None
    code_size_kloc: Optional[str] = None
    created_by: Optional[int] = None
    created_at: datetime


class ModuleDefectStat(BaseModel):
    module_name: str
    total_issues: int
    open_issues: int
    resolved_issues: int
    defect_percentage: float


class MonthlyDefectTrend(BaseModel):
    month: str
    reported: int
    resolved: int
    pending: int = 0


class DefectTrendPoint(BaseModel):
    label: str
    reported: int
    resolved: int
    pending: int = 0


class ProjectPerformanceStat(BaseModel):
    project_name: str
    total_issues: int
    open_issues: int
    in_progress_issues: int
    testing_issues: int
    resolved_issues: int
    closed_issues: int
    pending_issues: int
    resolution_rate: float


class DeveloperPerformanceStat(BaseModel):
    developer_id: Optional[int] = None
    username: str
    assigned_issues: int
    open_issues: int
    in_progress_issues: int
    testing_issues: int
    resolved_issues: int
    closed_issues: int
    resolution_rate: float


class ProjectAnalyticsResponse(BaseModel):
    total_issues: int
    open_issues: int
    in_progress_issues: int
    testing_issues: int
    resolved_issues: int
    closed_issues: int
    pending_issues: int
    resolved_and_closed: int
    resolution_rate: float
    defect_density: Optional[float] = None
    defect_density_per_kloc: Optional[float] = None
    avg_resolution_time_hours: Optional[float] = None
    avg_resolution_time_days: Optional[float] = None
    software_quality_index: Optional[float] = None
    reopened_issues_count: int = 0
    reopen_rate: float = 0.0
    total_projects: int = 0
    total_developers: int = 0
    total_testers: int = 0
    module_breakdown: List[ModuleDefectStat]
    monthly_trends: List[MonthlyDefectTrend]
    daily_trends: List[DefectTrendPoint] = []
    weekly_trends: List[DefectTrendPoint] = []
    project_breakdown: List[ProjectPerformanceStat] = []
    developer_breakdown: List[DeveloperPerformanceStat] = []
    priority_breakdown: dict = {}
    severity_breakdown: dict
    filters_applied: dict = {}
