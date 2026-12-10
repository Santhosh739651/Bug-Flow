import enum

from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    Boolean,
    ForeignKey,
    DateTime,
    func,
    Enum as SQLAlchemyEnum,
)

from app.database import Base
from sqlalchemy.orm import relationship


class UserRole(str, enum.Enum):
    ADMIN = "Admin"
    PROJECT_MANAGER = "Project Manager"
    DEVELOPER = "Developer"
    TESTER = "Tester"


class BugPriority(str, enum.Enum):
    LOW = "Low"
    MEDIUM = "Medium"
    HIGH = "High"
    CRITICAL = "Critical"
    P1 = "P1"
    P2 = "P2"
    P3 = "P3"
    P4 = "P4"


class BugStatus(str, enum.Enum):
    OPEN = "Open"
    IN_PROGRESS = "In Progress"
    TESTING = "Testing"
    RESOLVED = "Resolved"
    CLOSED = "Closed"


class IssueType(str, enum.Enum):
    BUG = "Bug"
    FEATURE_REQUEST = "Feature Request"
    ENHANCEMENT = "Enhancement"
    TECHNICAL_DEBT = "Technical Debt"


class IssueSeverity(str, enum.Enum):
    CRITICAL = "Critical"
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, nullable=False, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    github_username = Column(String(100), nullable=True, index=True)

    role = Column(
        SQLAlchemyEnum(
            UserRole,
            name="userrole",
            values_callable=lambda enum_class: [
                member.value for member in enum_class
            ],
        ),
        nullable=False,
        default=UserRole.DEVELOPER,
    )


class Sprint(Base):
    __tablename__ = "sprints"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    goal = Column(Text, nullable=True)
    start_date = Column(DateTime(timezone=True), nullable=False)
    end_date = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(30), default="Active", nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    bugs = relationship("Bug", back_populates="sprint")


class Bug(Base):
    __tablename__ = "bugs"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False)

    priority = Column(
        SQLAlchemyEnum(
            BugPriority,
            name="bugpriority",
            values_callable=lambda enum_class: [
                member.value for member in enum_class
            ],
        ),
        nullable=False,
        default=BugPriority.MEDIUM,
    )

    status = Column(
        SQLAlchemyEnum(
            BugStatus,
            name="bugstatus",
            values_callable=lambda enum_class: [
                member.value for member in enum_class
            ],
        ),
        nullable=False,
        default=BugStatus.OPEN,
    )

    issue_type = Column(String(50), nullable=False, default="Bug")
    severity = Column(String(20), nullable=False, default="Medium")
    affected_module = Column(String(100), nullable=False, default="General")
    business_impact = Column(String(50), nullable=False, default="Moderate")

    assigned_to = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    sprint_id = Column(
        Integer,
        ForeignKey("sprints.id", ondelete="SET NULL"),
        nullable=True,
    )

    github_issue_number = Column(Integer, nullable=True, index=True)
    github_issue_url = Column(String(500), nullable=True)
    github_sync_status = Column(String(40), nullable=True)
    github_sync_message = Column(Text, nullable=True)

    assigned_user = relationship("User", foreign_keys=[assigned_to], lazy="joined")
    sprint = relationship("Sprint", back_populates="bugs", lazy="joined")
    activities = relationship("BugActivity", backref="bug", cascade="all, delete-orphan", lazy="selectin")
    comments = relationship("Comment", backref="bug", cascade="all, delete-orphan", lazy="select")
    attachments = relationship("Attachment", backref="bug", cascade="all, delete-orphan", lazy="select")
    github_commits = relationship("GitHubCommit", backref="bug", cascade="all, delete-orphan", lazy="selectin")
    github_pull_requests = relationship("GitHubPullRequest", backref="bug", lazy="select")
    github_issue = relationship("GitHubIssueSync", back_populates="bug", uselist=False, lazy="select")

    @property
    def assigned_to_username(self):
        return self.assigned_user.username if self.assigned_user else None

    @property
    def assigned_to_github_username(self):
        return self.assigned_user.github_username if self.assigned_user else None

    @property
    def sprint_name(self):
        return self.sprint.name if self.sprint else None

    @property
    def sprint_end_date(self):
        return self.sprint.end_date if self.sprint else None

    @property
    def commit_count(self):
        return len(self.github_commits) if self.github_commits else 0

    @property
    def created_at(self):
        if self.activities:
            for act in self.activities:
                if act.action == "CREATED":
                    return act.created_at
            return self.activities[0].created_at
        return None


class Comment(Base):
    __tablename__ = "comments"

    id = Column(Integer, primary_key=True, index=True)
    bug_id = Column(
        Integer,
        ForeignKey("bugs.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    content = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    user = relationship("User", foreign_keys=[user_id], lazy="joined")

    @property
    def username(self):
        return self.user.username if self.user else None


class BugActivity(Base):
    __tablename__ = "bug_activities"

    id = Column(Integer, primary_key=True, index=True)
    bug_id = Column(
        Integer,
        ForeignKey("bugs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    action = Column(String(50), nullable=False)
    details = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    user = relationship("User", foreign_keys=[user_id], lazy="joined")

    @property
    def username(self):
        return self.user.username if self.user else None


class Attachment(Base):
    __tablename__ = "attachments"

    id = Column(Integer, primary_key=True, index=True)
    bug_id = Column(
        Integer,
        ForeignKey("bugs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    filename = Column(String(255), nullable=False)
    file_path = Column(String(500), nullable=False)
    file_size = Column(Integer, nullable=False)
    content_type = Column(String(100), nullable=True)
    uploaded_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    uploader = relationship("User", foreign_keys=[user_id], lazy="joined")

    @property
    def uploader_username(self):
        return self.uploader.username if self.uploader else None


class GitHubIntegration(Base):
    __tablename__ = "github_integrations"

    id = Column(Integer, primary_key=True, index=True)
    repo_name = Column(String(200), nullable=False, default="Santhosh739651/Bug-Flow")
    repo_url = Column(String(500), nullable=False, default="https://github.com/Santhosh739651/Bug-Flow")
    owner = Column(String(100), nullable=True, default="Santhosh739651")
    default_branch = Column(String(50), nullable=False, default="main")
    access_token = Column(String(255), nullable=True)
    webhook_secret = Column(String(100), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True)
    stars_count = Column(Integer, nullable=False, default=0)
    forks_count = Column(Integer, nullable=False, default=0)
    open_issues_count = Column(Integer, nullable=False, default=0)
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    connected_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class GitHubCommit(Base):
    __tablename__ = "github_commits"

    id = Column(Integer, primary_key=True, index=True)
    bug_id = Column(
        Integer,
        ForeignKey("bugs.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    commit_hash = Column(String(40), nullable=False, index=True)
    commit_message = Column(Text, nullable=False)
    author_name = Column(String(100), nullable=False)
    author_email = Column(String(255), nullable=True)
    branch = Column(String(100), nullable=True, default="main")
    commit_url = Column(String(500), nullable=True)
    committed_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class GitHubPullRequest(Base):
    __tablename__ = "github_pull_requests"

    id = Column(Integer, primary_key=True, index=True)
    pr_number = Column(Integer, nullable=False, index=True)
    title = Column(String(300), nullable=False)
    state = Column(String(30), nullable=False, default="open")  # open, closed, merged
    author_name = Column(String(100), nullable=False)
    author_avatar_url = Column(String(500), nullable=True)
    source_branch = Column(String(100), nullable=True)
    target_branch = Column(String(100), nullable=False, default="main")
    pr_url = Column(String(500), nullable=True)
    bug_id = Column(
        Integer,
        ForeignKey("bugs.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
    merged_at = Column(DateTime(timezone=True), nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)


class GitHubActivity(Base):
    __tablename__ = "github_activities"

    id = Column(Integer, primary_key=True, index=True)
    activity_type = Column(String(50), nullable=False, index=True)  # COMMIT, PULL_REQUEST, BRANCH, SYNC, WEBHOOK
    developer = Column(String(100), nullable=False)
    description = Column(Text, nullable=False)
    status = Column(String(50), nullable=False, default="Updated")  # Committed, Opened, Merged, Closed, Synced
    ref_url = Column(String(500), nullable=True)
    activity_date = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class CICDBuildRun(Base):
    __tablename__ = "cicd_build_runs"

    id = Column(Integer, primary_key=True, index=True)
    workflow_name = Column(String(100), nullable=False, default="BugFlow CI/CD Pipeline")
    commit_hash = Column(String(40), nullable=False, index=True)
    branch = Column(String(50), nullable=False, default="main")
    status = Column(String(30), nullable=False, default="Success")  # Success, Failed, Running
    triggered_by = Column(String(100), nullable=False, default="push")
    test_summary = Column(Text, nullable=True, default="All automated unit and regression tests passed")
    duration_seconds = Column(Integer, nullable=False, default=38)
    build_url = Column(String(500), nullable=True)
    started_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    completed_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class GitHubWorkflowRun(Base):
    __tablename__ = "cicd_workflow_runs"

    id = Column(Integer, primary_key=True, index=True)
    github_run_id = Column(String(64), unique=True, nullable=False, index=True)
    workflow_name = Column(String(200), nullable=False, default="BugFlow CI/CD Pipeline")
    run_number = Column(Integer, nullable=True)
    event = Column(String(50), nullable=False, default="push")
    branch = Column(String(100), nullable=False, default="main")
    commit_sha = Column(String(40), nullable=False, index=True)
    commit_message = Column(Text, nullable=True)
    author_name = Column(String(100), nullable=True)
    status = Column(String(50), nullable=False, default="queued")
    conclusion = Column(String(50), nullable=True)
    duration_seconds = Column(Integer, nullable=False, default=0)
    html_url = Column(String(500), nullable=True)
    stages_json = Column(Text, nullable=True)
    deployment_status = Column(String(50), nullable=True)
    deployment_time = Column(DateTime(timezone=True), nullable=True)
    triggered_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class CICDTestExecution(Base):
    __tablename__ = "cicd_test_executions"

    id = Column(Integer, primary_key=True, index=True)
    workflow_run_id = Column(String(64), nullable=True, index=True)
    source = Column(String(50), nullable=False, default="backend_runner")
    commit_sha = Column(String(40), nullable=True)
    total_tests = Column(Integer, nullable=False, default=0)
    passed_tests = Column(Integer, nullable=False, default=0)
    failed_tests = Column(Integer, nullable=False, default=0)
    pass_percentage = Column(Integer, nullable=False, default=0)
    results_json = Column(Text, nullable=False)
    executed_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class GitHubIssueSync(Base):
    __tablename__ = "github_issues"

    id = Column(Integer, primary_key=True, index=True)
    bug_id = Column(
        Integer,
        ForeignKey("bugs.id", ondelete="CASCADE"),
        nullable=True,
        unique=True,
        index=True,
    )
    github_issue_number = Column(Integer, unique=True, nullable=False, index=True)
    title = Column(String(300), nullable=False)
    body = Column(Text, nullable=True)
    state = Column(String(30), nullable=False, default="open")
    labels_json = Column(Text, nullable=True)
    assignee_login = Column(String(100), nullable=True)
    github_issue_url = Column(String(500), nullable=False)
    github_created_at = Column(DateTime(timezone=True), nullable=True)
    github_updated_at = Column(DateTime(timezone=True), nullable=True)
    last_synced_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    sync_source = Column(String(30), nullable=False, default="bugflow")

    bug = relationship("Bug", back_populates="github_issue")


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), unique=True, nullable=False, index=True)
    description = Column(Text, nullable=True)
    code_size_kloc = Column(String(20), nullable=True)
    created_by = Column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class GitHubWebhookEvent(Base):
    __tablename__ = "github_webhook_events"

    id = Column(Integer, primary_key=True, index=True)
    delivery_id = Column(String(120), unique=True, nullable=True, index=True)
    payload_hash = Column(String(64), nullable=False, index=True)
    event_type = Column(String(60), nullable=False, index=True)
    action = Column(String(60), nullable=True)
    status = Column(String(40), nullable=False, default="processed")
    summary = Column(Text, nullable=True)
    received_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )
