import hashlib
import json
import os
import re
import shutil
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import jwt
from jwt.exceptions import InvalidTokenError
from fastapi import (
    FastAPI,
    HTTPException,
    Depends,
    Query,
    status,
    Response,
    Request,
    File,
    UploadFile,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from pwdlib import PasswordHash
from sqlalchemy import func, text
from sqlalchemy.exc import SQLAlchemyError, IntegrityError
from sqlalchemy.orm import Session, noload

from app.database import engine, Base, SessionLocal
from app.models import (
    User,
    Bug,
    Comment,
    BugActivity,
    UserRole,
    Sprint,
    Attachment,
    GitHubIntegration,
    GitHubCommit,
    GitHubPullRequest,
    GitHubActivity,
    CICDBuildRun,
    GitHubWorkflowRun,
    CICDTestExecution,
    GitHubIssueSync,
    Project,
    GitHubWebhookEvent,
)
from app.reports import build_report_data, generate_pdf_report
from app.analytics import calculate_project_analytics
from app.schemas import (
    UserLogin,
    UserCreate,
    UserResponse,
    BugCreate,
    BugResponse,
    BugAssign,
    BugPriority,
    BugStatus,
    BugPriorityUpdate,
    BugSeverityUpdate,
    ProjectCreate,
    ProjectResponse,
    DeveloperGitHubMappingUpdate,
    CommentCreate,
    CommentResponse,
    BugActivityResponse,
    SprintCreate,
    SprintUpdate,
    SprintResponse,
    AttachmentResponse,
    AssignIssuesToSprint,
    GitHubCommitCreate,
    GitHubCommitResponse,
    GitHubIntegrationCreate,
    GitHubIntegrationResponse,
    GitHubStatusResponse,
    GitHubPullRequestCreate,
    GitHubPullRequestResponse,
    GitHubActivityResponse,
    CICDBuildCreate,
    CICDBuildResponse,
    ProjectAnalyticsResponse,
)
from app.github_service import (
    parse_repo_identifier,
    fetch_repo_metadata,
    fetch_remote_commits_with_status,
    fetch_remote_pull_requests_with_status,
    extract_bug_ids_from_message,
    verify_github_signature,
    link_commit_to_matching_bugs,
    sync_repository_activity,
    fetch_actions_workflows,
    fetch_actions_workflow_runs,
    fetch_actions_run_jobs,
    fetch_repo_deployments,
    fetch_commit_detail,
    dispatch_github_workflow,
    build_pipeline_stages_from_run,
    sync_workflow_runs_to_db,
    fetch_remote_github_issues_with_status,
    fetch_single_github_issue,
    sync_bug_to_github_issue,
    sync_all_bugs_with_github,
    process_github_issue_webhook_event,
    upsert_github_issue_sync_record,
    fetch_remote_branches_with_status,
    strip_bugflow_metadata_from_body,
)

Base.metadata.create_all(bind=engine)
with engine.begin() as _conn:
    _conn.execute(text("ALTER TABLE bugs ADD COLUMN IF NOT EXISTS github_issue_number INTEGER;"))
    _conn.execute(text("ALTER TABLE bugs ADD COLUMN IF NOT EXISTS github_issue_url VARCHAR(500);"))
    _conn.execute(text("ALTER TABLE bugs ADD COLUMN IF NOT EXISTS github_sync_status VARCHAR(40);"))
    _conn.execute(text("ALTER TABLE bugs ADD COLUMN IF NOT EXISTS github_sync_message TEXT;"))
    _conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS github_username VARCHAR(100);"))
    _conn.execute(text("CREATE INDEX IF NOT EXISTS idx_bugs_status ON bugs (status);"))
    _conn.execute(text("CREATE INDEX IF NOT EXISTS idx_bugs_assigned_to ON bugs (assigned_to);"))
    _conn.execute(text("CREATE INDEX IF NOT EXISTS idx_bugs_sprint_id ON bugs (sprint_id);"))
    _conn.execute(text("CREATE INDEX IF NOT EXISTS idx_bugs_affected_module ON bugs (affected_module);"))
    _conn.execute(text("CREATE INDEX IF NOT EXISTS idx_bug_activities_bug_id ON bug_activities (bug_id);"))
    _conn.execute(text("CREATE INDEX IF NOT EXISTS idx_bug_activities_created_at ON bug_activities (created_at);"))


def _seed_default_projects_if_empty():
    db = SessionLocal()
    try:
        if db.query(Project).count() == 0:
            modules = [
                row[0] for row in db.query(Bug.affected_module).distinct().all()
                if row[0] and row[0].strip()
            ]
            for mod_name in sorted(set(modules)):
                db.add(Project(name=mod_name.strip(), description=f"BugFlow {mod_name.strip()} module"))
            db.commit()
    except Exception as exc:
        print(f"[Project Seed Warning] {exc}")
        db.rollback()
    finally:
        db.close()


_seed_default_projects_if_empty()


def _resolve_github_token(integration: Optional[GitHubIntegration]) -> Optional[str]:
    db_tok = integration.access_token.strip() if integration and integration.access_token else None
    if db_tok and not db_tok.startswith("ghp_****"):
        return db_tok
    env_tok = os.getenv("GITHUB_TOKEN", "").strip()
    return env_tok or None


def _resolve_webhook_secret(integration: Optional[GitHubIntegration]) -> Optional[str]:
    db_sec = integration.webhook_secret.strip() if integration and integration.webhook_secret else None
    if db_sec:
        return db_sec
    env_sec = os.getenv("GITHUB_WEBHOOK_SECRET", "").strip()
    return env_sec or None

app = FastAPI(
    title="BugFlow API",
    description="Bug tracking and management system with Workflow Automation & Collaboration",
    version="2.0.0",
)

# Upload directory setup
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

ENVIRONMENT = os.getenv("ENVIRONMENT", "development").strip().lower()
_IS_PRODUCTION = ENVIRONMENT == "production" or bool(os.getenv("RENDER"))


def _build_cors_config():
    origins = []
    for raw in (os.getenv("ALLOWED_ORIGINS", ""), os.getenv("FRONTEND_URL", "")):
        for item in raw.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned not in origins:
                origins.append(cleaned)

    if not _IS_PRODUCTION:
        for dev_origin in (
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:5174",
            "http://127.0.0.1:5174",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ):
            if dev_origin not in origins:
                origins.append(dev_origin)
        origin_regex = os.getenv(
            "ALLOWED_ORIGIN_REGEX",
            r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$",
        )
    else:
        origin_regex = os.getenv("ALLOWED_ORIGIN_REGEX") or None

    return origins, origin_regex


_CORS_ORIGINS, _CORS_ORIGIN_REGEX = _build_cors_config()

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_origin_regex=_CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("X-XSS-Protection", "1; mode=block")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


SECRET_KEY = os.getenv("JWT_SECRET_KEY", "").strip()
_INSECURE_JWT_PLACEHOLDERS = {
    "",
    "replace-this-with-a-secure-random-secret",
    "change-this-to-a-strong-random-secret",
    "replace-with-a-strong-random-64-char-hex-secret",
}
if SECRET_KEY in _INSECURE_JWT_PLACEHOLDERS:
    raise RuntimeError(
        "JWT_SECRET_KEY environment variable is required and must not use a default placeholder."
    )
if _IS_PRODUCTION and len(SECRET_KEY) < 32:
    raise RuntimeError("JWT_SECRET_KEY must be at least 32 characters long in production.")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30

password_hash = PasswordHash.recommended()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/token")

# Milestone 2: Workflow Lifecycle Allowed Transitions
# Open -> In Progress -> Testing -> Resolved -> Closed
ALLOWED_TRANSITIONS = {
    "Open": ["In Progress"],
    "In Progress": ["Testing", "Open"],
    "Testing": ["Resolved", "In Progress"],
    "Resolved": ["Closed", "In Progress", "Open"],
    "Closed": ["Open"],
}


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
        )
        username = payload.get("sub")

        if not username:
            raise credentials_exception

    except (InvalidTokenError, ValueError, TypeError):
        raise credentials_exception

    user = db.query(User).filter(User.username == username).first()

    if user is None:
        raise credentials_exception

    return user


def require_roles(*allowed_roles):
    def role_checker(current_user: User = Depends(get_current_user)):
        current_role_str = (
            current_user.role.value
            if hasattr(current_user.role, "value")
            else str(current_user.role)
        )
        if current_role_str not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )
        return current_user

    return role_checker


def record_bug_activity(
    db: Session,
    bug_id: int,
    user_id: Optional[int],
    action: str,
    details: str,
):
    activity = BugActivity(
        bug_id=bug_id,
        user_id=user_id,
        action=action,
        details=details,
    )
    db.add(activity)


class BugUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[BugPriority] = None
    status: Optional[BugStatus] = None
    issue_type: Optional[str] = None
    severity: Optional[str] = None
    affected_module: Optional[str] = None
    business_impact: Optional[str] = None
    sprint_id: Optional[int] = None


@app.get("/")
def home():
    return {
        "message": "Welcome to BugFlow API",
        "status": "running",
        "docs": "/docs",
        "version": "2.0.0",
    }


@app.get("/health")
def health_check():
    return {"status": "healthy"}


@app.get("/db-health")
def database_health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {"database": "connected"}
    except SQLAlchemyError:
        raise HTTPException(
            status_code=503,
            detail="Database connection failed",
        )


@app.get("/admin/dashboard")
def admin_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin")),
):
    return {
        "message": "Welcome to the Admin Dashboard",
        "username": current_user.username,
        "total_users": db.query(User).count(),
        "total_bugs": db.query(Bug).count(),
        "total_comments": db.query(Comment).count(),
        "total_sprints": db.query(Sprint).count(),
    }


@app.get("/manager/dashboard")
def manager_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    return {
        "message": "Welcome to the Manager Dashboard",
        "username": current_user.username,
        "total_bugs": db.query(Bug).count(),
        "open_bugs": db.query(Bug).filter(
            Bug.status == BugStatus.OPEN.value
        ).count(),
        "active_sprints": db.query(Sprint).filter(
            Sprint.status == "Active"
        ).count(),
    }


@app.get("/developer/dashboard")
def developer_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Developer")),
):
    assigned_bugs = db.query(Bug).filter(
        Bug.assigned_to == current_user.id
    ).count()

    return {
        "message": "Welcome to the Developer Dashboard",
        "username": current_user.username,
        "assigned_bugs": assigned_bugs,
    }


@app.get("/tester/dashboard")
def tester_dashboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Tester")),
):
    return {
        "message": "Welcome to the Tester Dashboard",
        "username": current_user.username,
        "total_bugs": db.query(Bug).count(),
        "testing_bugs": db.query(Bug).filter(
            Bug.status == BugStatus.TESTING.value
        ).count(),
    }


@app.get("/reports")
def get_report(
    report_type: str = Query(default="Issue Summary Report"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    return build_report_data(db, report_type)


@app.get("/reports/export-pdf")
def export_report_pdf(
    report_type: str = Query(default="Issue Summary Report"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    report_data = build_report_data(db, report_type)
    pdf_bytes = generate_pdf_report(report_data, generated_by=current_user.username)
    clean_name = report_type.replace(" ", "_").replace("/", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="BugFlow_{clean_name}.pdf"'
        },
    )


@app.get("/reports/summary")
def get_reports_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    """
    Day 2 Reporting API returning total, status, priority, severity, developer,
    and project-wise defect breakdowns directly from PostgreSQL.
    """
    return build_report_data(db, "Issue Summary Report")


def _sync_bug_github_safe(
    db: Session,
    bug: Bug,
    user_id: Optional[int],
    only_if_linked: bool = False,
) -> None:
    """Safely synchronize a BugFlow bug to GitHub Issues and persist sync status in PostgreSQL."""
    if only_if_linked and not bug.github_issue_number:
        return

    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        bug.github_sync_status = "not_connected"
        bug.github_sync_message = "No active GitHub repository connected."
        db.commit()
        db.refresh(bug)
        return

    try:
        sync_bug_to_github_issue(db, bug, integration, user_id=user_id)
        db.refresh(bug)
    except Exception as exc:
        bug.github_sync_status = "failed"
        bug.github_sync_message = f"GitHub sync error: {exc}"
        db.commit()
        db.refresh(bug)


@app.post(
    "/bugs",
    response_model=BugResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_bug(
    bug_data: BugCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    data = bug_data.model_dump()
    bug = Bug(**data)

    db.add(bug)
    db.flush()

    record_bug_activity(
        db,
        bug.id,
        current_user.id,
        "CREATED",
        f"Issue '{bug.title}' ({bug.issue_type}) created with priority {bug.priority.value if hasattr(bug.priority, 'value') else bug.priority} and severity {bug.severity}",
    )

    db.commit()
    db.refresh(bug)

    _sync_bug_github_safe(db, bug, current_user.id, only_if_linked=False)

    return bug


@app.get("/bugs/stats")
def get_bug_statistics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = db.query(Bug.status, func.count(Bug.id)).group_by(Bug.status).all()
    counts = {str(status_val): int(cnt) for status_val, cnt in rows if status_val is not None}
    total_bugs = sum(counts.values())

    return {
        "total_bugs": total_bugs,
        "open": counts.get(BugStatus.OPEN.value, 0),
        "in_progress": counts.get(BugStatus.IN_PROGRESS.value, 0),
        "testing": counts.get(BugStatus.TESTING.value, 0),
        "resolved": counts.get(BugStatus.RESOLVED.value, 0),
        "closed": counts.get(BugStatus.CLOSED.value, 0),
    }


@app.get("/bugs", response_model=List[BugResponse])
def get_bugs(
    bug_status: Optional[BugStatus] = Query(
        default=None,
        alias="status",
    ),
    priority: Optional[BugPriority] = None,
    issue_type: Optional[str] = Query(default=None),
    severity: Optional[str] = Query(default=None),
    affected_module: Optional[str] = Query(default=None),
    sprint_id: Optional[int] = Query(default=None),
    search: Optional[str] = None,
    assigned_to: Optional[int] = Query(default=None),
    assignment: Optional[str] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=10, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(Bug)

    if bug_status is not None:
        query = query.filter(Bug.status == bug_status.value)

    if priority is not None:
        query = query.filter(Bug.priority == priority.value)

    if issue_type and issue_type != "ALL":
        query = query.filter(Bug.issue_type == issue_type)

    if severity and severity != "ALL":
        query = query.filter(Bug.severity == severity)

    if affected_module and affected_module != "ALL":
        query = query.filter(Bug.affected_module.ilike(f"%{affected_module}%"))

    if sprint_id is not None:
        if sprint_id == 0:
            query = query.filter(Bug.sprint_id.is_(None))
        else:
            query = query.filter(Bug.sprint_id == sprint_id)

    if search:
        query = query.filter(
            (Bug.title.ilike(f"%{search}%"))
            | (Bug.description.ilike(f"%{search}%"))
            | (Bug.affected_module.ilike(f"%{search}%"))
        )

    if assignment == "assigned":
        query = query.filter(Bug.assigned_to.isnot(None))
    elif assignment == "unassigned":
        query = query.filter(Bug.assigned_to.is_(None))

    if assigned_to is not None and assigned_to > 0:
        query = query.filter(Bug.assigned_to == assigned_to)

    s_dt = None
    if start_date and start_date.strip():
        try:
            s_dt = datetime.strptime(start_date.strip()[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            pass

    e_dt = None
    if end_date and end_date.strip():
        try:
            e_dt = datetime.strptime(end_date.strip()[:10], "%Y-%m-%d").replace(
                hour=23, minute=59, second=59, microsecond=999999, tzinfo=timezone.utc
            )
        except ValueError:
            pass

    if s_dt is None and e_dt is None:
        return query.order_by(Bug.id.desc()).offset(skip).limit(limit).all()

    all_matching = query.order_by(Bug.id.desc()).all()
    filtered = []
    for bug in all_matching:
        created = bug.created_at
        if created is None:
            continue
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        if s_dt and created < s_dt:
            continue
        if e_dt and created > e_dt:
            continue
        filtered.append(bug)
    return filtered[skip : skip + limit]


@app.get("/developers", response_model=List[UserResponse])
@app.get("/users/developers", response_model=List[UserResponse])
def get_developers(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return (
        db.query(User)
        .filter(User.role == UserRole.DEVELOPER)
        .order_by(User.username.asc())
        .all()
    )


@app.get("/bugs/assigned", response_model=List[BugResponse])
def get_assigned_bugs(
    developer_id: Optional[int] = Query(default=None),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieves issues assigned to the current user, or a specific developer (for Admin/PM).
    """
    target_user_id = current_user.id
    role_val = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )
    if developer_id is not None:
        if role_val not in ("Admin", "Project Manager") and developer_id != current_user.id:
            raise HTTPException(
                status_code=403,
                detail="Only Admin or Project Manager can inspect another developer's assigned bugs",
            )
        target_user_id = developer_id

    return (
        db.query(Bug)
        .filter(Bug.assigned_to == target_user_id)
        .order_by(Bug.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )


@app.get("/bugs/{bug_id}", response_model=BugResponse)
def get_bug(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    return bug


@app.put(
    "/bugs/{bug_id}/assign",
    response_model=BugResponse,
)
@app.patch(
    "/bugs/{bug_id}/assign",
    response_model=BugResponse,
)
@app.post(
    "/bugs/{bug_id}/assign",
    response_model=BugResponse,
)
def assign_bug(
    bug_id: int,
    assignment: BugAssign,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("Admin", "Project Manager")
    ),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    # Allow unassigning if assigned_to is None or 0
    if not assignment.assigned_to:
        previous_assignee = bug.assigned_to
        bug.assigned_to = None
        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "UNASSIGNED",
            f"Bug unassigned; previous assignee ID: {previous_assignee}",
        )
        db.commit()
        db.refresh(bug)
        return bug

    developer = db.query(User).filter(
        User.id == assignment.assigned_to
    ).first()

    if developer is None:
        raise HTTPException(
            status_code=404,
            detail="User not found",
        )

    dev_role = (
        developer.role.value
        if hasattr(developer.role, "value")
        else str(developer.role)
    )
    if dev_role != "Developer":
        raise HTTPException(
            status_code=400,
            detail="Bugs can only be assigned to Developers",
        )

    previous_assignee = bug.assigned_to
    bug.assigned_to = developer.id

    record_bug_activity(
        db,
        bug.id,
        current_user.id,
        "ASSIGNED",
        f"Bug assigned to {developer.username}; previous assignee ID: {previous_assignee}",
    )

    db.commit()
    db.refresh(bug)

    _sync_bug_github_safe(db, bug, current_user.id, only_if_linked=True)

    return bug


@app.put(
    "/bugs/{bug_id}/status",
    response_model=BugResponse,
)
@app.patch(
    "/bugs/{bug_id}/status",
    response_model=BugResponse,
)
def update_bug_status(
    bug_id: int,
    new_status: BugStatus,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    user_role_str = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )

    if (
        user_role_str == "Developer"
        and bug.assigned_to != current_user.id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can update only bugs assigned to you",
        )

    previous_status = (
        bug.status.value
        if hasattr(bug.status, "value")
        else str(bug.status)
    )
    target_status = (
        new_status.value
        if hasattr(new_status, "value")
        else str(new_status)
    )

    if previous_status != target_status:
        # Day 4: Workflow Lifecycle Validation
        allowed = ALLOWED_TRANSITIONS.get(previous_status, [])
        if target_status not in allowed:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid workflow status transition from '{previous_status}' to '{target_status}'. Permitted transitions: {', '.join(allowed) if allowed else 'None'}",
            )

        bug.status = target_status

        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "STATUS_UPDATED",
            f"Status changed from {previous_status} to {target_status}",
        )

        db.commit()
        db.refresh(bug)

        _sync_bug_github_safe(db, bug, current_user.id, only_if_linked=True)

    return bug


@app.put("/bugs/{bug_id}/priority", response_model=BugResponse)
@app.patch("/bugs/{bug_id}/priority", response_model=BugResponse)
def update_bug_priority(
    bug_id: int,
    payload: BugPriorityUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager", "Developer")),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found")

    user_role_str = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )
    if user_role_str == "Developer" and bug.assigned_to != current_user.id:
        raise HTTPException(status_code=403, detail="You can update only bugs assigned to you")

    prev = bug.priority.value if hasattr(bug.priority, "value") else str(bug.priority)
    new_val = payload.priority.value if hasattr(payload.priority, "value") else str(payload.priority)
    if prev != new_val:
        bug.priority = new_val
        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "PRIORITY_UPDATED",
            f"Priority changed from {prev} to {new_val}",
        )
        db.commit()
        db.refresh(bug)
        _sync_bug_github_safe(db, bug, current_user.id, only_if_linked=True)

    return bug


@app.put("/bugs/{bug_id}/severity", response_model=BugResponse)
@app.patch("/bugs/{bug_id}/severity", response_model=BugResponse)
def update_bug_severity(
    bug_id: int,
    payload: BugSeverityUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager", "Developer", "Tester")),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found")

    user_role_str = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )
    if user_role_str == "Developer" and bug.assigned_to != current_user.id:
        raise HTTPException(status_code=403, detail="You can update only bugs assigned to you")

    valid_severities = {"Critical", "High", "Medium", "Low"}
    cleaned = payload.severity.strip().title()
    if cleaned not in valid_severities:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid severity '{payload.severity}'. Allowed: Critical, High, Medium, Low",
        )

    prev = bug.severity or "Medium"
    if prev != cleaned:
        bug.severity = cleaned
        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "SEVERITY_UPDATED",
            f"Severity changed from {prev} to {cleaned}",
        )
        db.commit()
        db.refresh(bug)
        _sync_bug_github_safe(db, bug, current_user.id, only_if_linked=True)

    return bug


@app.put("/bugs/{bug_id}", response_model=BugResponse)
def update_bug(
    bug_id: int,
    bug_data: BugUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("Admin", "Project Manager", "Developer")
    ),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    user_role_str = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )

    if (
        user_role_str == "Developer"
        and bug.assigned_to != current_user.id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can update only bugs assigned to you",
        )

    changes = bug_data.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=400,
            detail="No fields provided for update",
        )

    # Validate status transition if status is being updated
    if "status" in changes and changes["status"] is not None:
        target_status = (
            changes["status"].value
            if hasattr(changes["status"], "value")
            else str(changes["status"])
        )
        previous_status = (
            bug.status.value
            if hasattr(bug.status, "value")
            else str(bug.status)
        )
        if target_status != previous_status:
            allowed = ALLOWED_TRANSITIONS.get(previous_status, [])
            if target_status not in allowed:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid workflow status transition from '{previous_status}' to '{target_status}'. Permitted transitions: {', '.join(allowed) if allowed else 'None'}",
                )

    changed_fields = []

    for field, value in changes.items():
        if value is None:
            continue

        if isinstance(value, (BugPriority, BugStatus)):
            value = value.value

        setattr(bug, field, value)
        changed_fields.append(field)

    if changed_fields:
        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "UPDATED",
            f"Updated fields: {', '.join(changed_fields)}",
        )

    db.commit()
    db.refresh(bug)

    if changed_fields:
        _sync_bug_github_safe(db, bug, current_user.id, only_if_linked=True)

    return bug


@app.delete("/bugs/{bug_id}")
def delete_bug(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_roles("Admin", "Project Manager")
    ),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    db.delete(bug)
    db.commit()

    return {
        "message": "Bug deleted successfully",
        "bug_id": bug_id,
    }


# ==========================================
# Day 2: Comments & Attachments Endpoints
# ==========================================


@app.post(
    "/bugs/{bug_id}/comments",
    response_model=CommentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_comment(
    bug_id: int,
    comment_data: CommentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    content = comment_data.content.strip()

    if not content:
        raise HTTPException(
            status_code=400,
            detail="Comment cannot be empty",
        )

    comment = Comment(
        bug_id=bug_id,
        user_id=current_user.id,
        content=content,
    )

    db.add(comment)

    record_bug_activity(
        db,
        bug_id,
        current_user.id,
        "COMMENT_ADDED",
        f"Comment added by {current_user.username}",
    )

    db.commit()
    db.refresh(comment)

    return comment


@app.get(
    "/bugs/{bug_id}/comments",
    response_model=List[CommentResponse],
)
def get_bug_comments(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    return (
        db.query(Comment)
        .filter(Comment.bug_id == bug_id)
        .order_by(Comment.created_at.asc())
        .all()
    )


@app.get(
    "/bugs/{bug_id}/activities",
    response_model=List[BugActivityResponse],
)
def get_bug_activities(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()

    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found",
        )

    return (
        db.query(BugActivity)
        .filter(BugActivity.bug_id == bug_id)
        .order_by(BugActivity.created_at.desc())
        .all()
    )


@app.post(
    "/bugs/{bug_id}/attachments",
    response_model=AttachmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_attachment(
    bug_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found")

    clean_filename = os.path.basename(file.filename or "attachment")
    timestamp_prefix = int(datetime.now().timestamp())
    saved_filename = f"{bug_id}_{timestamp_prefix}_{clean_filename}"
    saved_path = os.path.join(UPLOAD_DIR, saved_filename)

    with open(saved_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    file_size = os.path.getsize(saved_path)
    relative_path = f"/uploads/{saved_filename}"

    attachment = Attachment(
        bug_id=bug.id,
        user_id=current_user.id,
        filename=clean_filename,
        file_path=relative_path,
        file_size=file_size,
        content_type=file.content_type,
    )

    db.add(attachment)

    record_bug_activity(
        db,
        bug.id,
        current_user.id,
        "ATTACHMENT_UPLOADED",
        f"Uploaded attachment '{clean_filename}' ({file_size} bytes)",
    )

    db.commit()
    db.refresh(attachment)

    return attachment


@app.get(
    "/bugs/{bug_id}/attachments",
    response_model=List[AttachmentResponse],
)
def get_bug_attachments(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if bug is None:
        raise HTTPException(status_code=404, detail="Bug not found")

    return (
        db.query(Attachment)
        .filter(Attachment.bug_id == bug_id)
        .order_by(Attachment.uploaded_at.desc())
        .all()
    )


@app.get("/attachments/{attachment_id}/download")
def download_attachment(
    attachment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    attachment = db.query(Attachment).filter(Attachment.id == attachment_id).first()
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    filename = os.path.basename(attachment.file_path)
    upload_root = os.path.abspath(UPLOAD_DIR)
    disk_path = os.path.abspath(os.path.join(upload_root, filename))
    if not disk_path.startswith(upload_root + os.sep):
        raise HTTPException(status_code=403, detail="Invalid attachment file path")

    if not os.path.exists(disk_path):
        raise HTTPException(status_code=404, detail="File on disk not found")

    return FileResponse(
        path=disk_path,
        filename=attachment.filename,
        media_type=attachment.content_type or "application/octet-stream",
    )


@app.delete("/attachments/{attachment_id}")
def delete_attachment(
    attachment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    attachment = db.query(Attachment).filter(Attachment.id == attachment_id).first()
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")

    user_role_str = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )

    # Permission check: Admin, Manager, or the uploader can delete
    if (
        user_role_str not in ["Admin", "Project Manager"]
        and attachment.user_id != current_user.id
    ):
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to delete this attachment",
        )

    filename = os.path.basename(attachment.file_path)
    disk_path = os.path.join(UPLOAD_DIR, filename)
    if os.path.exists(disk_path):
        try:
            os.remove(disk_path)
        except OSError:
            pass

    bug_id = attachment.bug_id
    att_name = attachment.filename

    db.delete(attachment)

    record_bug_activity(
        db,
        bug_id,
        current_user.id,
        "ATTACHMENT_DELETED",
        f"Removed attachment '{att_name}'",
    )

    db.commit()

    return {"message": "Attachment deleted successfully", "id": attachment_id}


# ==========================================
# Day 3: Sprint Planning & Backlog Endpoints
# ==========================================


@app.post(
    "/sprints",
    response_model=SprintResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_sprint(
    sprint_data: SprintCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    sprint = Sprint(
        name=sprint_data.name.strip(),
        goal=sprint_data.goal.strip() if sprint_data.goal else None,
        start_date=sprint_data.start_date,
        end_date=sprint_data.end_date,
        status=sprint_data.status or "Active",
    )
    db.add(sprint)
    db.commit()
    db.refresh(sprint)

    sprint.issue_count = 0
    return sprint


@app.get(
    "/sprints",
    response_model=List[SprintResponse],
)
def get_sprints(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sprints = db.query(Sprint).order_by(Sprint.start_date.desc()).all()
    count_rows = (
        db.query(Bug.sprint_id, func.count(Bug.id))
        .filter(Bug.sprint_id.isnot(None))
        .group_by(Bug.sprint_id)
        .all()
    )
    sprint_counts = {int(sid): int(cnt) for sid, cnt in count_rows}
    for s in sprints:
        s.issue_count = sprint_counts.get(s.id, 0)
    return sprints


@app.get(
    "/sprints/{sprint_id}",
    response_model=SprintResponse,
)
def get_sprint(
    sprint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sprint = db.query(Sprint).filter(Sprint.id == sprint_id).first()
    if sprint is None:
        raise HTTPException(status_code=404, detail="Sprint not found")

    sprint.issue_count = db.query(Bug).filter(Bug.sprint_id == sprint.id).count()
    return sprint


@app.put(
    "/sprints/{sprint_id}",
    response_model=SprintResponse,
)
def update_sprint(
    sprint_id: int,
    sprint_data: SprintUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    sprint = db.query(Sprint).filter(Sprint.id == sprint_id).first()
    if sprint is None:
        raise HTTPException(status_code=404, detail="Sprint not found")

    changes = sprint_data.model_dump(exclude_unset=True)
    for field, val in changes.items():
        if val is not None:
            setattr(sprint, field, val)

    db.commit()
    db.refresh(sprint)
    sprint.issue_count = db.query(Bug).filter(Bug.sprint_id == sprint.id).count()
    return sprint


@app.delete("/sprints/{sprint_id}")
def delete_sprint(
    sprint_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    sprint = db.query(Sprint).filter(Sprint.id == sprint_id).first()
    if sprint is None:
        raise HTTPException(status_code=404, detail="Sprint not found")

    # Detach bugs back to backlog
    db.query(Bug).filter(Bug.sprint_id == sprint_id).update({"sprint_id": None})
    db.delete(sprint)
    db.commit()

    return {"message": "Sprint deleted successfully", "sprint_id": sprint_id}


@app.get(
    "/backlog",
    response_model=List[BugResponse],
)
def get_backlog(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Day 3: Display all unassigned issues in the backlog (issues not attached to any sprint).
    """
    return (
        db.query(Bug)
        .filter(Bug.sprint_id.is_(None))
        .order_by(Bug.id.desc())
        .all()
    )


@app.post(
    "/sprints/{sprint_id}/issues",
    response_model=List[BugResponse],
)
def assign_issues_to_sprint(
    sprint_id: int,
    payload: AssignIssuesToSprint,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    sprint = db.query(Sprint).filter(Sprint.id == sprint_id).first()
    if sprint is None:
        raise HTTPException(status_code=404, detail="Sprint not found")

    updated_bugs = []
    for b_id in payload.issue_ids:
        bug = db.query(Bug).filter(Bug.id == b_id).first()
        if bug:
            bug.sprint_id = sprint.id
            record_bug_activity(
                db,
                bug.id,
                current_user.id,
                "SPRINT_ASSIGNED",
                f"Assigned to sprint '{sprint.name}'",
            )
            updated_bugs.append(bug)

    db.commit()
    for bug in updated_bugs:
        db.refresh(bug)

    return updated_bugs


@app.delete("/sprints/{sprint_id}/issues/{bug_id}")
def remove_issue_from_sprint(
    sprint_id: int,
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    bug = db.query(Bug).filter(Bug.id == bug_id, Bug.sprint_id == sprint_id).first()
    if bug is None:
        raise HTTPException(
            status_code=404,
            detail="Bug not found in specified sprint",
        )

    sprint = db.query(Sprint).filter(Sprint.id == sprint_id).first()
    sprint_name = sprint.name if sprint else f"#{sprint_id}"

    bug.sprint_id = None
    record_bug_activity(
        db,
        bug.id,
        current_user.id,
        "SPRINT_REMOVED",
        f"Removed from sprint '{sprint_name}' back to backlog",
    )

    db.commit()
    db.refresh(bug)

    return {"message": f"Bug #{bug_id} removed from sprint", "bug_id": bug_id}


# ==========================================
# Auth Endpoints (Milestone 1 Preserved)
# ==========================================


@app.post(
    "/auth/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register_user(
    user_data: UserCreate,
    db: Session = Depends(get_db),
):
    existing_user = db.query(User).filter(
        (User.username == user_data.username)
        | (User.email == user_data.email)
    ).first()

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="Username or email already registered",
        )

    user = User(
        username=user_data.username,
        email=user_data.email,
        hashed_password=password_hash.hash(
            user_data.password
        ),
        role=UserRole.DEVELOPER,
    )

    db.add(user)

    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Username or email already registered",
        )

    return user


@app.post("/auth/login")
def login(
    user_data: UserLogin,
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        (User.username == user_data.username) | (User.email == user_data.username)
    ).first()

    if not user or not password_hash.verify(
        user_data.password,
        user.hashed_password,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username/email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    role_val = (
        user.role.value if hasattr(user.role, "value") else str(user.role)
    )

    access_token = create_access_token(
        data={
            "sub": user.username,
            "role": role_val,
        }
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "username": user.username,
            "email": user.email,
            "role": role_val,
        },
    }


@app.post("/auth/token")
def login_for_access_token(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.username == form_data.username
    ).first()

    if not user or not password_hash.verify(
        form_data.password,
        user.hashed_password,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = create_access_token(
        data={
            "sub": user.username,
            "role": user.role.value
            if hasattr(user.role, "value")
            else user.role,
        }
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
    }


# ==========================================
# Milestone 3: Analytics, APIs & Integrations
# ==========================================

# 1. Project Management & Project-wise Issue Retrieval APIs (Day 1 & Day 2)
@app.get("/projects", response_model=List[ProjectResponse])
def list_projects(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return db.query(Project).order_by(Project.name.asc()).all()


@app.post("/projects", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    project_data: ProjectCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    cleaned_name = project_data.name.strip()
    existing = db.query(Project).filter(Project.name.ilike(cleaned_name)).first()
    if existing:
        raise HTTPException(
            status_code=400,
            detail=f"Project '{cleaned_name}' already exists",
        )

    new_proj = Project(
        name=cleaned_name,
        description=project_data.description,
        code_size_kloc=str(project_data.code_size_kloc) if project_data.code_size_kloc is not None else None,
        created_by=current_user.id,
    )
    db.add(new_proj)
    db.commit()
    db.refresh(new_proj)
    return new_proj


@app.get("/projects/issues")
@app.get("/projects/{project_name}/issues")
@app.get("/bugs/project-wise")
def get_project_wise_issues(
    project_name: Optional[str] = "BugFlow Core",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bugs = (
        db.query(Bug)
        .options(
            noload(Bug.activities),
            noload(Bug.github_commits),
            noload(Bug.sprint),
        )
        .order_by(Bug.id.asc())
        .all()
    )

    # Group by affected module as sub-projects / modules
    modules_map = {}
    for b in bugs:
        mod = b.affected_module or "General"
        if mod not in modules_map:
            modules_map[mod] = {
                "module_name": mod,
                "total": 0,
                "open": 0,
                "in_progress": 0,
                "testing": 0,
                "resolved": 0,
                "closed": 0,
                "issues": [],
            }
        modules_map[mod]["total"] += 1
        s_val = b.status.value if hasattr(b.status, "value") else str(b.status)
        if s_val == "Open":
            modules_map[mod]["open"] += 1
        elif s_val == "In Progress":
            modules_map[mod]["in_progress"] += 1
        elif s_val == "Testing":
            modules_map[mod]["testing"] += 1
        elif s_val == "Resolved":
            modules_map[mod]["resolved"] += 1
        elif s_val == "Closed":
            modules_map[mod]["closed"] += 1

        modules_map[mod]["issues"].append({
            "id": b.id,
            "title": b.title,
            "priority": b.priority.value if hasattr(b.priority, "value") else str(b.priority),
            "status": s_val,
            "severity": b.severity,
            "assigned_to_username": b.assigned_to_username,
        })

    return {
        "project_name": project_name,
        "total_issues": len(bugs),
        "modules_count": len(modules_map),
        "modules": list(modules_map.values()),
    }


# 2. Project Analytics & Software Quality Monitoring (Day 3 & 4)
@app.get("/analytics/project", response_model=ProjectAnalyticsResponse)
def get_project_analytics_endpoint(
    project_name: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = Query(default=None),
    severity: Optional[str] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Computes real-time project analytics, defect density, MTTR, reopening stats,
    and daily/weekly/monthly trends with optional filters.
    """
    return calculate_project_analytics(
        db,
        project_name=project_name,
        status=status_filter,
        priority=priority,
        severity=severity,
        start_date=start_date,
        end_date=end_date,
    )


@app.get("/analytics/quality-metrics")
def get_software_quality_metrics(
    project_name: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = Query(default=None),
    severity: Optional[str] = Query(default=None),
    start_date: Optional[str] = Query(default=None),
    end_date: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    analytics = calculate_project_analytics(
        db,
        project_name=project_name,
        status=status_filter,
        priority=priority,
        severity=severity,
        start_date=start_date,
        end_date=end_date,
    )
    return {
        "status": "success",
        "metrics": {
            "total_defects": analytics["total_issues"],
            "pending_defects": analytics["pending_issues"],
            "resolved_defects": analytics["resolved_and_closed"],
            "resolution_rate_percent": analytics["resolution_rate"],
            "reopened_issues_count": analytics["reopened_issues_count"],
            "reopen_rate_percent": analytics["reopen_rate"],
            "defect_density_per_kloc": analytics["defect_density_per_kloc"],
            "defect_density_per_module": analytics["defect_density"],
            "mean_time_to_resolution_hours": analytics["avg_resolution_time_hours"],
            "mean_time_to_resolution_days": analytics["avg_resolution_time_days"],
            "software_quality_health_score": analytics["software_quality_index"],
        },
    }


# =======================================================
# GitHub Integration & Development Tracking
# =======================================================

@app.get("/github/connection/status", response_model=GitHubStatusResponse)
def get_github_connection_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        return GitHubStatusResponse(
            is_connected=False,
            repo_name=integration.repo_name if integration else None,
            repo_url=integration.repo_url if integration else None,
            owner=integration.owner if integration else None,
            default_branch=integration.default_branch if integration else "main",
            has_token=bool(integration.access_token) if integration else False,
            requires_auth=False,
            auth_message=None,
            stars_count=0,
            forks_count=0,
            open_issues_count=0,
            last_synced_at=integration.last_synced_at if integration else None,
            total_commits=0,
            total_pull_requests=0,
            total_linked_issues=0,
            connected_at=integration.connected_at if integration else None,
        )

    total_commits = db.query(GitHubCommit).count()
    total_prs = db.query(GitHubPullRequest).count()
    total_linked_issues = (
        db.query(Bug.id)
        .join(GitHubCommit, Bug.id == GitHubCommit.bug_id)
        .distinct()
        .count()
    )

    owner_name = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    resolved_token = _resolve_github_token(integration)
    meta = fetch_repo_metadata(owner_name, repo_clean, resolved_token)
    requires_auth = meta.get("requires_auth", not bool(resolved_token))
    auth_message = meta.get("auth_message")

    return GitHubStatusResponse(
        is_connected=True,
        repo_name=integration.repo_name,
        repo_url=integration.repo_url,
        owner=owner_name,
        default_branch=integration.default_branch or "main",
        has_token=bool(resolved_token),
        requires_auth=requires_auth,
        auth_message=auth_message,
        stars_count=integration.stars_count or 0,
        forks_count=integration.forks_count or 0,
        open_issues_count=integration.open_issues_count or 0,
        last_synced_at=integration.last_synced_at,
        total_commits=total_commits,
        total_pull_requests=total_prs,
        total_linked_issues=total_linked_issues,
        connected_at=integration.connected_at,
    )


@app.get("/integrations/github", response_model=GitHubIntegrationResponse)
def get_github_integration(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration = db.query(GitHubIntegration).first()
    if not integration:
        integration = GitHubIntegration(
            repo_name="Santhosh739651/Bug-Flow",
            repo_url="https://github.com/Santhosh739651/Bug-Flow",
            owner="Santhosh739651",
            default_branch="main",
            is_active=True,
        )
        db.add(integration)
        db.commit()
        db.refresh(integration)

    total_commits = db.query(GitHubCommit).count()
    total_prs = db.query(GitHubPullRequest).count()
    return GitHubIntegrationResponse(
        id=integration.id,
        repo_name=integration.repo_name,
        repo_url=integration.repo_url,
        owner=integration.owner or "Santhosh739651",
        default_branch=integration.default_branch,
        is_active=integration.is_active,
        has_token=bool(integration.access_token),
        stars_count=integration.stars_count or 0,
        forks_count=integration.forks_count or 0,
        open_issues_count=integration.open_issues_count or 0,
        last_synced_at=integration.last_synced_at,
        connected_at=integration.connected_at,
        updated_at=integration.updated_at,
        total_linked_commits=total_commits,
        total_pull_requests=total_prs,
    )


@app.post("/github/connect", response_model=GitHubIntegrationResponse)
@app.post("/integrations/github", response_model=GitHubIntegrationResponse)
def connect_github_repository(
    config: GitHubIntegrationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    parsed_owner, repo_name_clean = parse_repo_identifier(config.repo_name)
    owner = config.owner.strip() if config.owner and config.owner.strip() else parsed_owner
    if not owner or owner.lower() == "santhosh":
        owner = "Santhosh739651"
    repo_url = config.repo_url or f"https://github.com/{owner}/{repo_name_clean}"

    # Validate repository via GitHub API using backend env var fallback
    integration = db.query(GitHubIntegration).first()
    effective_token = (
        config.access_token.strip()
        if config.access_token and config.access_token.strip()
        else _resolve_github_token(integration)
    )
    meta = fetch_repo_metadata(owner, repo_name_clean, effective_token)

    if not integration:
        integration = GitHubIntegration(
            repo_name=f"{owner}/{repo_name_clean}",
            repo_url=meta.get("html_url") or repo_url,
            owner=owner,
            default_branch=meta.get("default_branch") or config.default_branch or "main",
            access_token=config.access_token.strip() if config.access_token else None,
            webhook_secret=config.webhook_secret.strip() if config.webhook_secret else None,
            is_active=True,
            stars_count=meta.get("stars_count", 0),
            forks_count=meta.get("forks_count", 0),
            open_issues_count=meta.get("open_issues_count", 0),
        )
        db.add(integration)
    else:
        integration.repo_name = f"{owner}/{repo_name_clean}"
        integration.repo_url = meta.get("html_url") or repo_url
        integration.owner = owner
        integration.default_branch = meta.get("default_branch") or config.default_branch or integration.default_branch
        if config.access_token:
            integration.access_token = config.access_token.strip()
        if config.webhook_secret is not None:
            integration.webhook_secret = config.webhook_secret.strip() if config.webhook_secret else None
        integration.is_active = True
        integration.stars_count = meta.get("stars_count", integration.stars_count)
        integration.forks_count = meta.get("forks_count", integration.forks_count)
        integration.open_issues_count = meta.get("open_issues_count", integration.open_issues_count)

    # Log connection activity
    db.add(
        GitHubActivity(
            activity_type="SYNC",
            developer=current_user.username,
            description=f"Connected repository {owner}/{repo_name_clean} (Default branch: {integration.default_branch})",
            status="Connected",
            ref_url=integration.repo_url,
            activity_date=datetime.now(timezone.utc),
        )
    )

    db.commit()
    db.refresh(integration)

    total_commits = db.query(GitHubCommit).count()
    total_prs = db.query(GitHubPullRequest).count()

    return GitHubIntegrationResponse(
        id=integration.id,
        repo_name=integration.repo_name,
        repo_url=integration.repo_url,
        owner=integration.owner or owner,
        default_branch=integration.default_branch,
        is_active=integration.is_active,
        has_token=bool(integration.access_token),
        stars_count=integration.stars_count or 0,
        forks_count=integration.forks_count or 0,
        open_issues_count=integration.open_issues_count or 0,
        last_synced_at=integration.last_synced_at,
        connected_at=integration.connected_at,
        updated_at=integration.updated_at,
        total_linked_commits=total_commits,
        total_pull_requests=total_prs,
    )


@app.delete("/github/disconnect")
def disconnect_github_repository(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        return {"message": "No active GitHub repository connection found"}

    integration.is_active = False
    db.add(
        GitHubActivity(
            activity_type="SYNC",
            developer=current_user.username,
            description=f"Disconnected GitHub repository {integration.repo_name}",
            status="Disconnected",
            ref_url=integration.repo_url,
            activity_date=datetime.now(timezone.utc),
        )
    )
    db.commit()
    return {"message": f"Successfully disconnected {integration.repo_name}"}


@app.post("/github/sync")
def sync_github_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        raise HTTPException(
            status_code=400,
            detail="No active GitHub repository connection found. Please connect a repository first.",
        )

    return sync_repository_activity(
        db=db,
        integration=integration,
        triggered_by=current_user.username,
    )


@app.get("/github/repositories")
def get_github_repositories(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration = db.query(GitHubIntegration).first()
    if not integration:
        return []

    total_commits = db.query(GitHubCommit).count()
    total_prs = db.query(GitHubPullRequest).count()

    return [
        {
            "id": integration.id,
            "name": integration.repo_name.split("/")[-1],
            "full_name": integration.repo_name,
            "repo_name": integration.repo_name,
            "repo_url": integration.repo_url,
            "owner": integration.owner or "Santhosh739651",
            "url": integration.repo_url,
            "default_branch": integration.default_branch,
            "is_active": integration.is_active,
            "has_token": bool(integration.access_token),
            "stars_count": integration.stars_count,
            "forks_count": integration.forks_count,
            "open_issues_count": integration.open_issues_count,
            "last_synced_at": integration.last_synced_at,
            "total_commits": total_commits,
            "total_pull_requests": total_prs,
        }
    ]


@app.get("/github/remote/commits")
def get_remote_github_commits(
    bug_id: Optional[int] = Query(default=None),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fetches live commits directly from the connected GitHub repository via GitHub REST API.
    Marks already-linked commits for the requested bug_id and extracts bug references from messages.
    """
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        return {
            "repository": None,
            "repo_url": None,
            "branch": "main",
            "commits": [],
            "error": "No active GitHub repository connected. Configure your repository in GitHub Integration.",
            "requires_auth": False,
        }

    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    branch = integration.default_branch or "main"

    remote_res = fetch_remote_commits_with_status(
        owner=owner,
        repo=repo_clean,
        token=_resolve_github_token(integration),
        branch=branch,
        limit=limit,
    )

    commits = remote_res.get("commits", [])

    linked_hashes = set()
    if bug_id is not None:
        linked_rows = db.query(GitHubCommit.commit_hash).filter(GitHubCommit.bug_id == bug_id).all()
        linked_hashes = {row[0] for row in linked_rows}

    # Pre-load existing bug IDs to validate detected commit references
    existing_bug_ids = {row[0] for row in db.query(Bug.id).all()}

    filtered = []
    search_lower = search.strip().lower() if search and search.strip() else None
    for c in commits:
        sha = c.get("commit_hash", "")
        msg = c.get("commit_message", "")
        author = c.get("author_name", "")
        if search_lower:
            if (
                search_lower not in sha.lower()
                and search_lower not in msg.lower()
                and search_lower not in author.lower()
            ):
                continue

        detected_ids = c.get("detected_bug_ids") or extract_bug_ids_from_message(msg)
        valid_referenced_ids = [bid for bid in detected_ids if bid in existing_bug_ids]
        dt_val = c.get("committed_at")

        filtered.append({
            "commit_hash": sha,
            "commit_message": msg,
            "author_name": author,
            "author_email": c.get("author_email"),
            "commit_url": c.get("commit_url"),
            "branch": c.get("branch") or branch,
            "committed_at": dt_val.isoformat() if isinstance(dt_val, datetime) else dt_val,
            "already_linked": sha in linked_hashes,
            "detected_bug_ids": valid_referenced_ids,
            "matches_current_bug": bool(bug_id is not None and bug_id in valid_referenced_ids),
        })

    # Sort commits that match the current bug first while preserving commit chronology within groups
    if bug_id is not None:
        filtered.sort(key=lambda item: (not item["matches_current_bug"],))

    return {
        "repository": integration.repo_name,
        "repo_url": integration.repo_url,
        "branch": branch,
        "commits": filtered,
        "error": remote_res.get("error"),
        "requires_auth": remote_res.get("requires_auth", False),
    }


@app.get("/github/remote/pull-requests")
def get_remote_github_pull_requests(
    bug_id: Optional[int] = Query(default=None),
    state: str = Query(default="all"),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fetches live pull requests directly from the connected GitHub repository via GitHub REST API.
    Supports searching and marks already-linked PRs for the requested bug_id.
    """
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        return {
            "repository": None,
            "repo_url": None,
            "pull_requests": [],
            "error": "No active GitHub repository connected. Configure your repository in GitHub Integration.",
            "requires_auth": False,
        }

    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]

    remote_res = fetch_remote_pull_requests_with_status(
        owner=owner,
        repo=repo_clean,
        token=_resolve_github_token(integration),
        state="all",
        limit=limit,
    )

    prs = remote_res.get("pull_requests", [])

    linked_pr_numbers = set()
    if bug_id is not None:
        linked_rows = db.query(GitHubPullRequest.pr_number).filter(GitHubPullRequest.bug_id == bug_id).all()
        linked_pr_numbers = {row[0] for row in linked_rows}

    existing_bug_ids = {row[0] for row in db.query(Bug.id).all()}
    state_filter = state.lower().strip() if state else "all"
    search_lower = search.strip().lower() if search and search.strip() else None

    filtered = []
    for pr in prs:
        pr_state = (pr.get("state") or "open").lower()
        if state_filter != "all" and pr_state != state_filter:
            continue

        pr_num = pr.get("pr_number")
        title = pr.get("title", "")
        author = pr.get("author_name", "")
        src_branch = pr.get("source_branch") or ""
        tgt_branch = pr.get("target_branch") or "main"

        if search_lower:
            if (
                search_lower not in str(pr_num)
                and search_lower not in title.lower()
                and search_lower not in author.lower()
                and search_lower not in src_branch.lower()
            ):
                continue

        detected_ids = pr.get("detected_bug_ids") or extract_bug_ids_from_message(title)
        valid_referenced_ids = [bid for bid in detected_ids if bid in existing_bug_ids]

        filtered.append({
            "pr_number": pr_num,
            "title": title,
            "state": pr_state,
            "author_name": author,
            "author_avatar_url": pr.get("author_avatar_url"),
            "source_branch": src_branch,
            "target_branch": tgt_branch,
            "pr_url": pr.get("pr_url"),
            "created_at": pr.get("created_at"),
            "updated_at": pr.get("updated_at"),
            "merged_at": pr.get("merged_at"),
            "closed_at": pr.get("closed_at"),
            "already_linked": pr_num in linked_pr_numbers,
            "detected_bug_ids": valid_referenced_ids,
            "matches_current_bug": bool(bug_id is not None and bug_id in valid_referenced_ids),
        })

    if bug_id is not None:
        filtered.sort(key=lambda item: (not item["matches_current_bug"],))

    return {
        "repository": integration.repo_name,
        "repo_url": integration.repo_url,
        "pull_requests": filtered,
        "error": remote_res.get("error"),
        "requires_auth": remote_res.get("requires_auth", False),
    }


@app.get("/github/commits", response_model=List[GitHubCommitResponse])
def get_all_github_commits(
    bug_id: Optional[int] = Query(default=None),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    skip: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(GitHubCommit)
    if bug_id is not None:
        query = query.filter(GitHubCommit.bug_id == bug_id)
    if search:
        query = query.filter(
            (GitHubCommit.commit_message.ilike(f"%{search}%"))
            | (GitHubCommit.commit_hash.ilike(f"%{search}%"))
            | (GitHubCommit.author_name.ilike(f"%{search}%"))
        )

    commits = query.order_by(GitHubCommit.committed_at.desc()).offset(skip).limit(limit).all()
    results = []
    for c in commits:
        bug_title = None
        if c.bug_id:
            b = db.query(Bug).filter(Bug.id == c.bug_id).first()
            if b:
                bug_title = b.title

        results.append(
            GitHubCommitResponse(
                id=c.id,
                bug_id=c.bug_id,
                commit_hash=c.commit_hash,
                commit_message=c.commit_message,
                author_name=c.author_name,
                author_email=c.author_email,
                branch=c.branch or "main",
                commit_url=c.commit_url,
                bug_title=bug_title,
                committed_at=c.committed_at,
                created_at=c.created_at,
            )
        )
    return results


@app.get("/github/bugs/{bug_id}/commits", response_model=List[GitHubCommitResponse])
@app.get("/bugs/{bug_id}/commits", response_model=List[GitHubCommitResponse])
def get_bug_commits_endpoint(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    commits = (
        db.query(GitHubCommit)
        .filter(GitHubCommit.bug_id == bug_id)
        .order_by(GitHubCommit.committed_at.desc())
        .all()
    )
    return [
        GitHubCommitResponse(
            id=c.id,
            bug_id=c.bug_id,
            commit_hash=c.commit_hash,
            commit_message=c.commit_message,
            author_name=c.author_name,
            author_email=c.author_email,
            branch=c.branch or "main",
            commit_url=c.commit_url,
            bug_title=bug.title,
            committed_at=c.committed_at,
            created_at=c.created_at,
        )
        for c in commits
    ]


@app.post(
    "/github/bugs/{bug_id}/commits",
    response_model=GitHubCommitResponse,
    status_code=status.HTTP_201_CREATED,
)
@app.post(
    "/bugs/{bug_id}/commits",
    response_model=GitHubCommitResponse,
    status_code=status.HTTP_201_CREATED,
)
def link_bug_commit_endpoint(
    bug_id: int,
    commit_data: GitHubCommitCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    # Prevent duplicate commit for this bug
    existing = (
        db.query(GitHubCommit)
        .filter(
            GitHubCommit.commit_hash == commit_data.commit_hash,
            GitHubCommit.bug_id == bug.id,
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Commit [{commit_data.commit_hash[:7]}] is already linked to Defect #{bug.id}.",
        )

    # Format commit URL
    commit_url = commit_data.commit_url
    if not commit_url:
        integration = db.query(GitHubIntegration).first()
        base_url = (
            integration.repo_url
            if integration
            else "https://github.com/Santhosh739651/Bug-Flow"
        )
        commit_url = f"{base_url.rstrip('/')}/commit/{commit_data.commit_hash}"

    commit = GitHubCommit(
        bug_id=bug.id,
        commit_hash=commit_data.commit_hash,
        commit_message=commit_data.commit_message,
        author_name=commit_data.author_name or current_user.username,
        author_email=commit_data.author_email or current_user.email,
        branch=commit_data.branch or "main",
        commit_url=commit_url,
        committed_at=commit_data.committed_at or datetime.now(timezone.utc),
    )
    db.add(commit)

    # Record bug activity
    record_bug_activity(
        db,
        bug.id,
        current_user.id,
        "GITHUB_COMMIT",
        f"Linked GitHub commit [{commit_data.commit_hash[:7]}]: {commit_data.commit_message}",
    )

    # Record GitHub activity feed
    db.add(
        GitHubActivity(
            activity_type="COMMIT",
            developer=commit.author_name,
            description=f"Associated commit [{commit.commit_hash[:7]}] with Defect #{bug.id}: {commit.commit_message[:80]}",
            status="Committed",
            ref_url=commit_url,
            activity_date=commit.committed_at,
        )
    )

    db.commit()
    db.refresh(commit)

    return GitHubCommitResponse(
        id=commit.id,
        bug_id=commit.bug_id,
        commit_hash=commit.commit_hash,
        commit_message=commit.commit_message,
        author_name=commit.author_name,
        author_email=commit.author_email,
        branch=commit.branch,
        commit_url=commit.commit_url,
        bug_title=bug.title,
        committed_at=commit.committed_at,
        created_at=commit.created_at,
    )


@app.delete("/github/bugs/{bug_id}/commits/{commit_id}")
@app.delete("/bugs/{bug_id}/commits/{commit_id}")
def unlink_bug_commit_endpoint(
    bug_id: int,
    commit_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    commit = (
        db.query(GitHubCommit)
        .filter(
            GitHubCommit.id == commit_id,
            GitHubCommit.bug_id == bug_id,
        )
        .first()
    )
    if not commit:
        raise HTTPException(status_code=404, detail="Commit link not found")

    commit_hash_short = commit.commit_hash[:7]
    db.delete(commit)
    record_bug_activity(
        db,
        bug_id,
        current_user.id,
        "GITHUB_UNLINK",
        f"Unlinked commit {commit_hash_short}",
    )
    db.commit()
    return {"message": "Commit unlinked successfully", "commit_id": commit_id}


@app.post("/github/bugs/{bug_id}/commits/auto-link")
def auto_link_bug_commits_from_github(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fetches live commits from the connected GitHub repository and automatically links
    commits whose message references '#<bug_id>' or 'BUG-<bug_id>' to this bug.
    """
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        raise HTTPException(
            status_code=400,
            detail="No active GitHub repository connected. Configure your repository first.",
        )

    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    branch = integration.default_branch or "main"

    remote_res = fetch_remote_commits_with_status(
        owner=owner,
        repo=repo_clean,
        token=_resolve_github_token(integration),
        branch=branch,
        limit=50,
    )
    if remote_res.get("error"):
        upstream_status = remote_res.get("status_code")
        http_status = 400 if upstream_status in (401, 403, 404) else (upstream_status or 502)
        raise HTTPException(
            status_code=http_status,
            detail=remote_res["error"],
        )

    linked_count = 0
    already_linked_count = 0
    matched_commits = []

    for c in remote_res.get("commits", []):
        detected_ids = c.get("detected_bug_ids") or extract_bug_ids_from_message(c.get("commit_message", ""))
        if bug.id not in detected_ids:
            continue

        sha = c["commit_hash"]
        existing = (
            db.query(GitHubCommit)
            .filter(GitHubCommit.commit_hash == sha, GitHubCommit.bug_id == bug.id)
            .first()
        )
        if existing:
            already_linked_count += 1
            continue

        commit_obj = GitHubCommit(
            bug_id=bug.id,
            commit_hash=sha,
            commit_message=c["commit_message"],
            author_name=c["author_name"],
            author_email=c.get("author_email"),
            branch=c.get("branch") or branch,
            commit_url=c["commit_url"],
            committed_at=c.get("committed_at") or datetime.now(timezone.utc),
        )
        db.add(commit_obj)
        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "GITHUB_COMMIT",
            f"Auto-linked GitHub commit [{sha[:7]}] by reference: {c['commit_message']}",
        )
        db.add(
            GitHubActivity(
                activity_type="COMMIT",
                developer=c["author_name"],
                description=f"Auto-linked commit [{sha[:7]}] with Defect #{bug.id}: {c['commit_message'][:80]}",
                status="Committed",
                ref_url=c["commit_url"],
                activity_date=c.get("committed_at") or datetime.now(timezone.utc),
            )
        )
        linked_count += 1
        matched_commits.append(sha[:7])

    db.commit()
    return {
        "bug_id": bug.id,
        "linked_count": linked_count,
        "already_linked_count": already_linked_count,
        "matched_commits": matched_commits,
        "message": (
            f"Auto-linked {linked_count} commit(s) referencing #{bug.id}."
            if linked_count > 0
            else f"No new GitHub commits referencing #{bug.id} were found."
        ),
    }


@app.post("/github/commits/link-reference")
def link_commit_by_message_reference(
    commit_data: GitHubCommitCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Parses '#<id>' or 'BUG-<id>' references from commit_message and associates
    the commit with every matching valid Bug in PostgreSQL (preventing duplicates).
    """
    detected_ids = extract_bug_ids_from_message(commit_data.commit_message)
    if not detected_ids:
        raise HTTPException(
            status_code=400,
            detail="No valid bug reference (e.g. 'refs #3' or '#3') detected in commit message.",
        )

    integration = db.query(GitHubIntegration).first()
    base_url = integration.repo_url if integration else "https://github.com/Santhosh739651/Bug-Flow"
    commit_url = commit_data.commit_url or f"{base_url.rstrip('/')}/commit/{commit_data.commit_hash}"

    valid_bug_ids = []
    linked_bug_ids = []
    skipped_duplicates = []

    for b_id in detected_ids:
        bug = db.query(Bug).filter(Bug.id == b_id).first()
        if not bug:
            continue
        valid_bug_ids.append(bug.id)

        existing = (
            db.query(GitHubCommit)
            .filter(GitHubCommit.commit_hash == commit_data.commit_hash, GitHubCommit.bug_id == bug.id)
            .first()
        )
        if existing:
            skipped_duplicates.append(bug.id)
            continue

        new_commit = GitHubCommit(
            bug_id=bug.id,
            commit_hash=commit_data.commit_hash,
            commit_message=commit_data.commit_message,
            author_name=commit_data.author_name or current_user.username,
            author_email=commit_data.author_email or current_user.email,
            branch=commit_data.branch or "main",
            commit_url=commit_url,
            committed_at=commit_data.committed_at or datetime.now(timezone.utc),
        )
        db.add(new_commit)
        record_bug_activity(
            db,
            bug.id,
            current_user.id,
            "GITHUB_COMMIT",
            f"Linked GitHub commit [{commit_data.commit_hash[:7]}] via reference: {commit_data.commit_message}",
        )
        db.add(
            GitHubActivity(
                activity_type="COMMIT",
                developer=new_commit.author_name,
                description=f"Associated commit [{new_commit.commit_hash[:7]}] with Defect #{bug.id}: {new_commit.commit_message[:80]}",
                status="Committed",
                ref_url=commit_url,
                activity_date=new_commit.committed_at,
            )
        )
        linked_bug_ids.append(bug.id)

    if not valid_bug_ids:
        raise HTTPException(
            status_code=404,
            detail=f"Referenced bug ID(s) {detected_ids} do not exist in BugFlow.",
        )

    db.commit()
    return {
        "recognized_bug_ids": valid_bug_ids,
        "linked_bug_ids": linked_bug_ids,
        "skipped_duplicates": skipped_duplicates,
        "commit_hash": commit_data.commit_hash,
        "message": (
            f"Linked commit [{commit_data.commit_hash[:7]}] to Bug(s) {', '.join(f'#{i}' for i in linked_bug_ids)}."
            if linked_bug_ids
            else f"Commit [{commit_data.commit_hash[:7]}] is already linked to referenced Bug(s)."
        ),
    }


@app.get("/github/pull-requests", response_model=List[GitHubPullRequestResponse])
def get_github_pull_requests(
    state: Optional[str] = Query(default=None),
    bug_id: Optional[int] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    skip: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(GitHubPullRequest)
    if state and state.lower() != "all":
        query = query.filter(GitHubPullRequest.state == state.lower())
    if bug_id is not None:
        query = query.filter(GitHubPullRequest.bug_id == bug_id)

    prs = query.order_by(GitHubPullRequest.created_at.desc()).offset(skip).limit(limit).all()
    results = []
    for pr in prs:
        bug_title = None
        if pr.bug_id:
            b = db.query(Bug).filter(Bug.id == pr.bug_id).first()
            if b:
                bug_title = b.title

        results.append(
            GitHubPullRequestResponse(
                id=pr.id,
                pr_number=pr.pr_number,
                title=pr.title,
                state=pr.state,
                author_name=pr.author_name,
                author_avatar_url=pr.author_avatar_url,
                source_branch=pr.source_branch,
                target_branch=pr.target_branch,
                pr_url=pr.pr_url,
                bug_id=pr.bug_id,
                bug_title=bug_title,
                created_at=pr.created_at,
                updated_at=pr.updated_at,
                merged_at=pr.merged_at,
                closed_at=pr.closed_at,
            )
        )
    return results


@app.get("/github/bugs/{bug_id}/pull-requests", response_model=List[GitHubPullRequestResponse])
def get_bug_pull_requests(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    prs = (
        db.query(GitHubPullRequest)
        .filter(GitHubPullRequest.bug_id == bug_id)
        .order_by(GitHubPullRequest.created_at.desc())
        .all()
    )
    return [
        GitHubPullRequestResponse(
            id=pr.id,
            pr_number=pr.pr_number,
            title=pr.title,
            state=pr.state,
            author_name=pr.author_name,
            author_avatar_url=pr.author_avatar_url,
            source_branch=pr.source_branch,
            target_branch=pr.target_branch,
            pr_url=pr.pr_url,
            bug_id=pr.bug_id,
            bug_title=bug.title,
            created_at=pr.created_at,
            updated_at=pr.updated_at,
            merged_at=pr.merged_at,
            closed_at=pr.closed_at,
        )
        for pr in prs
    ]


@app.post(
    "/github/bugs/{bug_id}/pull-requests",
    response_model=GitHubPullRequestResponse,
    status_code=status.HTTP_201_CREATED,
)
def link_bug_pull_request(
    bug_id: int,
    pr_data: GitHubPullRequestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    # Prevent duplicate pull request association for this bug
    existing_for_bug = (
        db.query(GitHubPullRequest)
        .filter(
            GitHubPullRequest.pr_number == pr_data.pr_number,
            GitHubPullRequest.bug_id == bug.id,
        )
        .first()
    )
    if existing_for_bug:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Pull Request #{pr_data.pr_number} is already linked to Defect #{bug.id}.",
        )

    integration = db.query(GitHubIntegration).first()
    pr_url = pr_data.pr_url
    if not pr_url:
        base_url = integration.repo_url if integration else "https://github.com/Santhosh739651/Bug-Flow"
        pr_url = f"{base_url.rstrip('/')}/pull/{pr_data.pr_number}"

    unlinked_pr = (
        db.query(GitHubPullRequest)
        .filter(
            GitHubPullRequest.pr_number == pr_data.pr_number,
            GitHubPullRequest.bug_id.is_(None),
        )
        .first()
    )
    if unlinked_pr:
        unlinked_pr.bug_id = bug.id
        unlinked_pr.title = pr_data.title
        unlinked_pr.state = pr_data.state or unlinked_pr.state
        unlinked_pr.pr_url = pr_url
        if pr_data.source_branch:
            unlinked_pr.source_branch = pr_data.source_branch
        if pr_data.target_branch:
            unlinked_pr.target_branch = pr_data.target_branch
        if pr_data.author_name:
            unlinked_pr.author_name = pr_data.author_name
        if pr_data.merged_at:
            unlinked_pr.merged_at = pr_data.merged_at
        if pr_data.closed_at:
            unlinked_pr.closed_at = pr_data.closed_at
        pr_record = unlinked_pr
    else:
        pr_record = GitHubPullRequest(
            pr_number=pr_data.pr_number,
            title=pr_data.title,
            state=pr_data.state or "open",
            author_name=pr_data.author_name,
            author_avatar_url=pr_data.author_avatar_url,
            source_branch=pr_data.source_branch,
            target_branch=pr_data.target_branch or "main",
            pr_url=pr_url,
            bug_id=bug.id,
            merged_at=pr_data.merged_at,
            closed_at=pr_data.closed_at,
        )
        if pr_data.created_at:
            pr_record.created_at = pr_data.created_at
        db.add(pr_record)

    record_bug_activity(
        db,
        bug.id,
        current_user.id,
        "GITHUB_PULL_REQUEST",
        f"Linked GitHub Pull Request #{pr_data.pr_number}: {pr_data.title}",
    )

    db.add(
        GitHubActivity(
            activity_type="PULL_REQUEST",
            developer=pr_data.author_name,
            description=f"Linked Pull Request #{pr_data.pr_number} with Defect #{bug.id}: {pr_data.title[:80]}",
            status="Linked",
            ref_url=pr_url,
            activity_date=datetime.now(timezone.utc),
        )
    )

    db.commit()
    db.refresh(pr_record)

    return GitHubPullRequestResponse(
        id=pr_record.id,
        pr_number=pr_record.pr_number,
        title=pr_record.title,
        state=pr_record.state,
        author_name=pr_record.author_name,
        author_avatar_url=pr_record.author_avatar_url,
        source_branch=pr_record.source_branch,
        target_branch=pr_record.target_branch,
        pr_url=pr_record.pr_url,
        bug_id=bug.id,
        bug_title=bug.title,
        created_at=pr_record.created_at,
        updated_at=pr_record.updated_at,
        merged_at=pr_record.merged_at,
        closed_at=pr_record.closed_at,
    )


@app.delete("/github/bugs/{bug_id}/pull-requests/{pr_id}")
def unlink_bug_pull_request_endpoint(
    bug_id: int,
    pr_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    pr = (
        db.query(GitHubPullRequest)
        .filter(
            GitHubPullRequest.id == pr_id,
            GitHubPullRequest.bug_id == bug_id,
        )
        .first()
    )
    if not pr:
        raise HTTPException(status_code=404, detail="Pull Request link not found")

    pr_num = pr.pr_number
    db.delete(pr)

    record_bug_activity(
        db,
        bug_id,
        current_user.id,
        "GITHUB_PR_UNLINK",
        f"Unlinked Pull Request #{pr_num}",
    )
    db.commit()
    return {"message": f"Pull Request #{pr_num} unlinked successfully", "pr_id": pr_id}


def _serialize_github_issue_record(rec: GitHubIssueSync) -> dict:
    labels = []
    if rec.labels_json:
        try:
            labels = json.loads(rec.labels_json)
        except Exception:
            labels = []

    return {
        "id": rec.id,
        "bug_id": rec.bug_id,
        "github_issue_number": rec.github_issue_number,
        "title": rec.title,
        "description": strip_bugflow_metadata_from_body(rec.body or ""),
        "state": rec.state,
        "labels": labels,
        "assignee": rec.assignee_login,
        "github_issue_url": rec.github_issue_url,
        "github_created_at": rec.github_created_at.isoformat() if rec.github_created_at else None,
        "github_updated_at": rec.github_updated_at.isoformat() if rec.github_updated_at else None,
        "last_synced_at": rec.last_synced_at.isoformat() if rec.last_synced_at else None,
        "sync_source": rec.sync_source,
    }


@app.get("/github/issues")
def get_github_issues(
    state: str = Query(default="all"),
    limit: int = Query(default=100, ge=1, le=100),
    refresh: bool = Query(default=True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fetches GitHub Issues for the connected repository and reconciles with PostgreSQL cache.
    Returns all required GitHub Issue metadata without exposing access tokens.
    """
    integration = db.query(GitHubIntegration).first()
    cached_rows = (
        db.query(GitHubIssueSync)
        .order_by(GitHubIssueSync.github_issue_number.desc())
        .all()
    )

    if not integration or not integration.is_active:
        filtered_cache = [
            _serialize_github_issue_record(r)
            for r in cached_rows
            if state == "all" or (r.state or "open").lower() == state.lower()
        ]
        return {
            "repository": None,
            "repo_url": None,
            "branch": "main",
            "issues": filtered_cache,
            "error": "No active GitHub repository connected. Configure Santhosh739651/Bug-Flow in GitHub Integration.",
            "requires_auth": False,
        }

    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    resolved_token = _resolve_github_token(integration)
    remote_error = None
    requires_auth = False
    rate_limited = False

    if refresh:
        remote_res = fetch_remote_github_issues_with_status(
            owner=owner,
            repo=repo_clean,
            token=resolved_token,
            state=state,
            limit=limit,
        )
        remote_error = remote_res.get("error")
        requires_auth = remote_res.get("requires_auth", False)
        rate_limited = remote_res.get("rate_limited", False)

        if not remote_error:
            remote_issues = remote_res.get("issues", [])
            serialized = []
            for gh_issue in remote_issues:
                gh_num = gh_issue["github_issue_number"]
                sync_row = (
                    db.query(GitHubIssueSync)
                    .filter(GitHubIssueSync.github_issue_number == gh_num)
                    .first()
                )
                matched_bug = None
                if sync_row and sync_row.bug_id:
                    matched_bug = db.query(Bug).filter(Bug.id == sync_row.bug_id).first()
                if not matched_bug:
                    matched_bug = db.query(Bug).filter(Bug.github_issue_number == gh_num).first()
                if not matched_bug and gh_issue.get("detected_bug_id"):
                    matched_bug = db.query(Bug).filter(Bug.id == gh_issue["detected_bug_id"]).first()

                sync_rec = upsert_github_issue_sync_record(db, matched_bug, gh_issue, sync_source="github")
                serialized.append(_serialize_github_issue_record(sync_rec))

            db.commit()
            return {
                "repository": integration.repo_name,
                "repo_url": integration.repo_url,
                "branch": integration.default_branch or "main",
                "issues": serialized,
                "error": None,
                "requires_auth": False,
                "rate_limited": False,
            }

    filtered_cache = [
        _serialize_github_issue_record(r)
        for r in cached_rows
        if state == "all" or (r.state or "open").lower() == state.lower()
    ]
    return {
        "repository": integration.repo_name,
        "repo_url": integration.repo_url,
        "branch": integration.default_branch or "main",
        "issues": filtered_cache,
        "error": remote_error,
        "requires_auth": requires_auth,
        "rate_limited": rate_limited,
    }


@app.post("/github/issues/sync")
def sync_all_github_issues(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    """
    Synchronizes all existing BugFlow issues in PostgreSQL with GitHub Issues,
    creating missing GitHub issues without duplicates (Admin & PM only).
    """
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        return {
            "status": "error",
            "created_count": 0,
            "updated_count": 0,
            "already_synced_count": 0,
            "requires_auth": False,
            "rate_limited": False,
            "error": "No active GitHub repository connected. Configure Santhosh739651/Bug-Flow in GitHub Integration.",
            "message": "No active GitHub repository connected.",
        }

    return sync_all_bugs_with_github(
        db=db,
        integration=integration,
        triggered_by=current_user.username,
        user_id=current_user.id,
    )


@app.get("/github/bugs/{bug_id}/issue")
def get_bug_github_issue(
    bug_id: int,
    refresh: bool = Query(default=True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieves linked GitHub Issue information and synchronization status for a specific BugFlow defect.
    """
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    sync_rec = db.query(GitHubIssueSync).filter(GitHubIssueSync.bug_id == bug.id).first()
    if not sync_rec and bug.github_issue_number:
        sync_rec = (
            db.query(GitHubIssueSync)
            .filter(GitHubIssueSync.github_issue_number == bug.github_issue_number)
            .first()
        )

    fetch_error = None
    requires_auth = False
    rate_limited = False
    integration = db.query(GitHubIntegration).first()
    issue_num = bug.github_issue_number or (sync_rec.github_issue_number if sync_rec else None)

    if refresh and issue_num and integration and integration.is_active:
        owner = integration.owner or "Santhosh739651"
        repo_clean = integration.repo_name.split("/")[-1]
        remote_res = fetch_single_github_issue(
            owner=owner,
            repo=repo_clean,
            issue_number=issue_num,
            token=_resolve_github_token(integration),
        )
        if remote_res.get("issue"):
            sync_rec = upsert_github_issue_sync_record(db, bug, remote_res["issue"], sync_source="github")
            db.commit()
            db.refresh(sync_rec)
        elif remote_res.get("error"):
            fetch_error = remote_res["error"]
            requires_auth = remote_res.get("requires_auth", False)
            rate_limited = remote_res.get("rate_limited", False)

    sync_status_val = bug.github_sync_status or ("synced" if bug.github_issue_number else "not_synced")
    sync_msg_val = bug.github_sync_message

    if sync_rec:
        return {
            "linked": True,
            "sync_status": sync_status_val,
            "sync_message": sync_msg_val,
            "issue": _serialize_github_issue_record(sync_rec),
            "error": fetch_error,
            "requires_auth": requires_auth,
            "rate_limited": rate_limited,
        }

    if bug.github_issue_number:
        bug_status_val = bug.status.value if hasattr(bug.status, "value") else str(bug.status)
        return {
            "linked": True,
            "sync_status": sync_status_val,
            "sync_message": sync_msg_val,
            "issue": {
                "bug_id": bug.id,
                "github_issue_number": bug.github_issue_number,
                "title": bug.title,
                "description": bug.description,
                "state": "closed" if bug_status_val in ("Resolved", "Closed") else "open",
                "labels": [],
                "assignee": None,
                "github_issue_url": bug.github_issue_url,
                "github_created_at": bug.created_at.isoformat() if bug.created_at else None,
                "github_updated_at": bug.updated_at.isoformat() if bug.updated_at else None,
                "last_synced_at": None,
                "sync_source": "bugflow",
            },
            "error": fetch_error,
            "requires_auth": requires_auth,
            "rate_limited": rate_limited,
        }

    return {
        "linked": False,
        "sync_status": sync_status_val,
        "sync_message": sync_msg_val,
        "issue": None,
        "error": fetch_error,
        "requires_auth": requires_auth,
        "rate_limited": rate_limited,
    }


@app.post("/github/bugs/{bug_id}/issue/sync")
@app.post("/github/bugs/{bug_id}/issue/retry")
def sync_single_bug_github_issue(
    bug_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager", "Developer")),
):
    """
    Allows authorized users (Admin, Project Manager, or assigned Developer) to manually
    synchronize or retry failed synchronization for a BugFlow defect to GitHub Issues.
    """
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    user_role_str = (
        current_user.role.value
        if hasattr(current_user.role, "value")
        else str(current_user.role)
    )
    if user_role_str == "Developer" and bug.assigned_to != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Only Admin, Project Manager, or the assigned Developer can retry GitHub synchronization",
        )

    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        bug.github_sync_status = "not_connected"
        bug.github_sync_message = "No active GitHub repository connected. Configure Santhosh739651/Bug-Flow first."
        db.commit()
        return {
            "synced": False,
            "status": "not_connected",
            "requires_auth": False,
            "rate_limited": False,
            "error": bug.github_sync_message,
            "message": "No active GitHub repository connected.",
            "issue": None,
        }

    res = sync_bug_to_github_issue(db, bug, integration, user_id=current_user.id)
    db.refresh(bug)
    sync_rec = db.query(GitHubIssueSync).filter(GitHubIssueSync.bug_id == bug.id).first()
    serialized = _serialize_github_issue_record(sync_rec) if sync_rec else res.get("issue")
    return {
        "synced": bool(res.get("synced")),
        "action": res.get("action"),
        "status": "synced" if res.get("synced") else res.get("status", "failed"),
        "requires_auth": bool(res.get("requires_auth", False)),
        "rate_limited": bool(res.get("rate_limited", False)),
        "error": None if res.get("synced") else res.get("message"),
        "message": res.get("message") or f"Synchronized BUG-{bug.id} with GitHub Issue #{bug.github_issue_number}.",
        "github_issue_number": bug.github_issue_number,
        "github_issue_url": bug.github_issue_url,
        "issue": serialized,
    }


@app.get("/github/developers/mapping")
def get_developer_github_mappings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Lists BugFlow developers (and technical leads) with their mapped GitHub usernames.
    """
    users = (
        db.query(User)
        .filter(User.role.in_([UserRole.DEVELOPER, UserRole.ADMIN, UserRole.PROJECT_MANAGER]))
        .order_by(User.id.asc())
        .all()
    )
    assigned_counts = dict(
        db.query(Bug.assigned_to, func.count(Bug.id))
        .filter(Bug.assigned_to.isnot(None))
        .group_by(Bug.assigned_to)
        .all()
    )
    return [
        {
            "id": u.id,
            "username": u.username,
            "email": u.email,
            "role": u.role.value if hasattr(u.role, "value") else str(u.role),
            "github_username": u.github_username,
            "github_profile_url": f"https://github.com/{u.github_username}" if u.github_username else None,
            "assigned_bugs_count": assigned_counts.get(u.id, 0),
        }
        for u in users
    ]


@app.put("/github/developers/{user_id}/mapping")
def update_developer_github_mapping(
    user_id: int,
    payload: DeveloperGitHubMappingUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Maps a BugFlow developer to their GitHub username.
    Admin/Project Manager can map any developer; a developer can map their own username.
    """
    role_val = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    if role_val not in ("Admin", "Project Manager") and current_user.id != user_id:
        raise HTTPException(
            status_code=403,
            detail="Only Admin, Project Manager, or the user themselves can update GitHub username mapping",
        )

    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

    cleaned_handle = payload.github_username.strip().lstrip("@") if payload.github_username else None
    if cleaned_handle == "":
        cleaned_handle = None

    target_user.github_username = cleaned_handle
    db.commit()
    db.refresh(target_user)
    return {
        "id": target_user.id,
        "username": target_user.username,
        "role": target_user.role.value if hasattr(target_user.role, "value") else str(target_user.role),
        "github_username": target_user.github_username,
        "github_profile_url": f"https://github.com/{target_user.github_username}" if target_user.github_username else None,
        "message": (
            f"Mapped '{target_user.username}' to GitHub '@{target_user.github_username}'."
            if target_user.github_username
            else f"Cleared GitHub username mapping for '{target_user.username}'."
        ),
    }


@app.get("/github/bugs/{bug_id}/branches")
def get_bug_associated_branches(
    bug_id: int,
    include_remote: bool = Query(default=True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns distinct Git branches associated with a BugFlow bug via linked commits,
    linked Pull Requests, and matching GitHub repository branch names.
    """
    bug = db.query(Bug).filter(Bug.id == bug_id).first()
    if not bug:
        raise HTTPException(status_code=404, detail="Bug not found")

    integration = db.query(GitHubIntegration).first()
    owner = (integration.owner if integration and integration.owner else "Santhosh739651")
    repo_name = integration.repo_name if integration else "Santhosh739651/Bug-Flow"
    repo_clean = repo_name.split("/")[-1]
    base_url = (integration.repo_url if integration and integration.repo_url else f"https://github.com/{owner}/{repo_clean}").rstrip("/")

    branches_map = {}

    def _add_branch(branch_name: Optional[str], source: str, sha: Optional[str] = None):
        if not branch_name or not str(branch_name).strip():
            return
        bname = str(branch_name).strip()
        if bname not in branches_map:
            branches_map[bname] = {
                "name": bname,
                "branch_url": f"{base_url}/tree/{bname}",
                "sources": [],
                "latest_sha": sha,
            }
        if source not in branches_map[bname]["sources"]:
            branches_map[bname]["sources"].append(source)
        if sha and not branches_map[bname]["latest_sha"]:
            branches_map[bname]["latest_sha"] = sha

    commits = db.query(GitHubCommit).filter(GitHubCommit.bug_id == bug_id).all()
    for c in commits:
        _add_branch(c.branch, "commit", c.commit_hash)

    prs = db.query(GitHubPullRequest).filter(GitHubPullRequest.bug_id == bug_id).all()
    for p in prs:
        _add_branch(p.source_branch, f"pr_head:#{p.pr_number}")
        _add_branch(p.target_branch, f"pr_base:#{p.pr_number}")

    remote_error = None
    requires_auth = False
    if include_remote and integration and integration.is_active:
        remote_res = fetch_remote_branches_with_status(
            owner=owner,
            repo=repo_clean,
            token=_resolve_github_token(integration),
        )
        remote_error = remote_res.get("error")
        requires_auth = remote_res.get("requires_auth", False)
        for rb in remote_res.get("branches", []):
            bname = rb.get("name", "")
            matched_ids = extract_bug_ids_from_message(bname)
            if bug_id in matched_ids or re.search(rf"(?:bug|issue|fix|feat)[-_/#]*0*{bug_id}(?:\D|$)", bname, re.IGNORECASE):
                _add_branch(bname, "github_branch", rb.get("sha"))

    return {
        "bug_id": bug_id,
        "repository": repo_name,
        "branches": list(branches_map.values()),
        "error": remote_error,
        "requires_auth": requires_auth,
    }


@app.get("/github/activity", response_model=List[GitHubActivityResponse])
def get_github_development_activity(
    limit: int = Query(default=50, ge=1, le=100),
    activity_type: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(GitHubActivity)
    if activity_type:
        query = query.filter(GitHubActivity.activity_type == activity_type.upper())

    return query.order_by(GitHubActivity.activity_date.desc()).limit(limit).all()


@app.get("/github/webhooks/events")
def get_github_webhook_events(
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    rows = (
        db.query(GitHubWebhookEvent)
        .order_by(GitHubWebhookEvent.received_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "delivery_id": r.delivery_id,
            "payload_hash": r.payload_hash,
            "event_type": r.event_type,
            "action": r.action,
            "status": r.status,
            "summary": r.summary,
            "received_at": r.received_at.isoformat() if r.received_at else None,
        }
        for r in rows
    ]


@app.post("/github/webhook")
@app.post("/integrations/github/webhook")
async def github_webhook_endpoint(
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Secure GitHub webhook handler with HMAC SHA256 signature verification
    and delivery/payload deduplication via GitHubWebhookEvent log.
    """
    body_bytes = await request.body()
    integration = db.query(GitHubIntegration).first()

    # Verify signature if secret configured (DB or GITHUB_WEBHOOK_SECRET env var)
    sig_header = request.headers.get("X-Hub-Signature-256")
    webhook_secret = _resolve_webhook_secret(integration)
    if webhook_secret:
        if not verify_github_signature(body_bytes, webhook_secret, sig_header):
            raise HTTPException(status_code=401, detail="Invalid GitHub webhook signature")

    try:
        payload = json.loads(body_bytes.decode("utf-8")) if body_bytes else {}
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Webhook payload must be a JSON object")

    event_type = request.headers.get("X-GitHub-Event", "push")
    delivery_id = request.headers.get("X-GitHub-Delivery")
    payload_hash = hashlib.sha256(body_bytes or b"{}").hexdigest()

    # Duplicate delivery prevention when X-GitHub-Delivery is provided
    if delivery_id:
        existing_delivery = (
            db.query(GitHubWebhookEvent)
            .filter(GitHubWebhookEvent.delivery_id == delivery_id)
            .first()
        )
        if existing_delivery:
            return {
                "status": "duplicate_ignored",
                "delivery_id": delivery_id,
                "event": event_type,
                "linked_events": [],
            }

    linked_results = []

    # Handle PUSH event
    if event_type == "push" or "commits" in payload:
        commits = payload.get("commits", [])
        for c in commits:
            c_hash = c.get("id") or c.get("sha") or "unknown"
            c_msg = c.get("message", "")
            c_author = c.get("author", {}).get("name", "GitHub Developer")
            c_email = c.get("author", {}).get("email")
            c_url = c.get("url") or (f"{integration.repo_url}/commit/{c_hash}" if integration else None)

            linked_ids = link_commit_to_matching_bugs(
                db=db,
                commit_hash=c_hash,
                commit_msg=c_msg,
                author_name=c_author,
                author_email=c_email,
                commit_url=c_url,
                committed_at=datetime.now(timezone.utc),
                branch=payload.get("ref", "refs/heads/main").replace("refs/heads/", ""),
            )
            for b_id in linked_ids:
                linked_results.append({
                    "bug_id": b_id,
                    "commit": c_hash[:7],
                    "status": "linked",
                })

    # Handle PULL REQUEST event
    elif event_type == "pull_request" or "pull_request" in payload:
        pr_data = payload.get("pull_request", {})
        action = payload.get("action", "opened")
        pr_num = pr_data.get("number")
        if pr_num:
            is_merged = bool(pr_data.get("merged"))
            pr_state = "merged" if is_merged else pr_data.get("state", "open")
            pr_title = pr_data.get("title", f"Pull Request #{pr_num}")
            pr_body = pr_data.get("body") or ""
            pr_user = pr_data.get("user", {}).get("login", "Developer")
            pr_avatar = pr_data.get("user", {}).get("avatar_url")
            pr_url = pr_data.get("html_url")
            head_branch = pr_data.get("head", {}).get("ref")
            base_branch = pr_data.get("base", {}).get("ref", "main")
            now_utc = datetime.now(timezone.utc)

            candidate_ids = extract_bug_ids_from_message(f"{pr_title} {pr_body} {head_branch or ''}")
            bug_id = None
            for cid in candidate_ids:
                if db.query(Bug.id).filter(Bug.id == cid).first():
                    bug_id = cid
                    break

            existing_pr = db.query(GitHubPullRequest).filter(GitHubPullRequest.pr_number == pr_num).first()
            if not existing_pr:
                existing_pr = GitHubPullRequest(
                    pr_number=pr_num,
                    title=pr_title,
                    state=pr_state,
                    author_name=pr_user,
                    author_avatar_url=pr_avatar,
                    source_branch=head_branch,
                    target_branch=base_branch,
                    pr_url=pr_url,
                    bug_id=bug_id,
                    merged_at=now_utc if is_merged else None,
                    closed_at=now_utc if pr_state in ("merged", "closed") else None,
                )
                db.add(existing_pr)
            else:
                existing_pr.state = pr_state
                existing_pr.title = pr_title
                if head_branch:
                    existing_pr.source_branch = head_branch
                if base_branch:
                    existing_pr.target_branch = base_branch
                if bug_id:
                    existing_pr.bug_id = bug_id
                if is_merged and not existing_pr.merged_at:
                    existing_pr.merged_at = now_utc
                if pr_state in ("merged", "closed") and not existing_pr.closed_at:
                    existing_pr.closed_at = now_utc

            linked_bug_id = bug_id or existing_pr.bug_id
            if linked_bug_id:
                db.add(
                    BugActivity(
                        bug_id=linked_bug_id,
                        user_id=None,
                        action="GITHUB_PR",
                        details=f"GitHub PR #{pr_num} {pr_state} ({head_branch or '?'} -> {base_branch}): {pr_title[:100]}",
                    )
                )
                linked_results.append({
                    "type": "pull_request",
                    "bug_id": linked_bug_id,
                    "pr_number": pr_num,
                    "state": pr_state,
                })

            db.add(
                GitHubActivity(
                    activity_type="PULL_REQUEST",
                    developer=pr_user,
                    description=f"PR #{pr_num} {pr_state}: {pr_title[:80]}",
                    status="Merged" if pr_state == "merged" else ("Opened" if pr_state == "open" else "Closed"),
                    ref_url=pr_url,
                    activity_date=now_utc,
                )
            )

    # Handle WORKFLOW_RUN event from GitHub Actions
    elif event_type == "workflow_run" or "workflow_run" in payload:
        wf = payload.get("workflow_run", {}) or {}
        gh_run_id = wf.get("id")
        if gh_run_id:
            head_commit = wf.get("head_commit") or {}
            wf_record = {
                "github_run_id": str(gh_run_id),
                "workflow_name": wf.get("name") or "BugFlow CI/CD Pipeline",
                "run_number": wf.get("run_number"),
                "event": wf.get("event") or "push",
                "branch": wf.get("head_branch") or "main",
                "commit_sha": wf.get("head_sha") or "",
                "commit_message": head_commit.get("message") or wf.get("display_title") or "",
                "author_name": (wf.get("actor") or {}).get("login") or "GitHub Actions",
                "status": wf.get("status") or "queued",
                "conclusion": wf.get("conclusion"),
                "duration_seconds": 0,
                "html_url": wf.get("html_url"),
                "triggered_at": wf.get("created_at"),
            }
            sync_workflow_runs_to_db(db, [wf_record])
            db.add(
                GitHubActivity(
                    activity_type="CICD_WORKFLOW",
                    developer=wf_record["author_name"],
                    description=f"GitHub Actions '{wf_record['workflow_name']}' #{wf_record['run_number'] or gh_run_id} ({wf_record['conclusion'] or wf_record['status']})",
                    status=(wf_record["conclusion"] or wf_record["status"]).title(),
                    ref_url=wf_record["html_url"],
                    activity_date=datetime.now(timezone.utc),
                )
            )
    elif event_type == "issues" or "issue" in payload:
        issue_sync_result = process_github_issue_webhook_event(db, payload)
        linked_results.append({"type": "github_issue_sync", **issue_sync_result})

    db.add(
        GitHubWebhookEvent(
            delivery_id=delivery_id,
            payload_hash=payload_hash,
            event_type=event_type,
            action=payload.get("action"),
            status="processed",
            summary=json.dumps(linked_results)[:500] if linked_results else "No bug updates required",
        )
    )

    db.commit()
    return {
        "status": "processed",
        "delivery_id": delivery_id,
        "event": event_type,
        "linked_events": linked_results,
    }


# 4. CI/CD Integration & Synchronization (Day 6)
@app.get("/integrations/ci/builds", response_model=List[CICDBuildResponse])
def get_cicd_builds(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return (
        db.query(CICDBuildRun)
        .order_by(CICDBuildRun.started_at.desc())
        .limit(20)
        .all()
    )


@app.post(
    "/integrations/ci/builds",
    response_model=CICDBuildResponse,
    status_code=status.HTTP_201_CREATED,
)
def record_cicd_build(
    build_data: CICDBuildCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = CICDBuildRun(
        workflow_name=build_data.workflow_name or "BugFlow CI/CD Pipeline",
        commit_hash=build_data.commit_hash,
        branch=build_data.branch or "main",
        status=build_data.status or "Success",
        triggered_by=build_data.triggered_by or current_user.username,
        test_summary=build_data.test_summary,
        duration_seconds=build_data.duration_seconds or 35,
        build_url=build_data.build_url,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


@app.post("/integrations/ci/simulate", response_model=CICDBuildResponse)
def simulate_cicd_pipeline_run(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Simulates an automated CI/CD pipeline execution with test validation
    and issue status synchronization.
    """
    import random

    short_hash = "".join(random.choices("0123456789abcdef", k=7))
    duration = random.randint(25, 48)
    tests_count = random.randint(18, 24)

    run = CICDBuildRun(
        workflow_name="BugFlow CI/CD Automated Test Suite",
        commit_hash=short_hash,
        branch="main",
        status="Success",
        triggered_by=f"{current_user.username} (Manual / Push)",
        test_summary=f"All {tests_count} unit & integration tests PASSED (100% success rate)",
        duration_seconds=duration,
        build_url=f"https://github.com/Santhosh739651/Bug-Flow/actions/runs/{random.randint(1000000, 9999999)}",
    )
    db.add(run)

    # Synchronize issues in Testing: if tests pass, advance one to Resolved
    testing_bug = db.query(Bug).filter(Bug.status == BugStatus.TESTING).first()
    if testing_bug:
        testing_bug.status = BugStatus.RESOLVED
        record_bug_activity(
            db,
            testing_bug.id,
            current_user.id,
            "CI_CD_SYNC",
            f"CI/CD Pipeline [{short_hash}] passed automated validation; synchronized status to Resolved",
        )

    db.commit()
    db.refresh(run)
    return run


@app.post("/integrations/ci/sync")
def sync_issues_with_cicd(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    """
    Verifies development and CI/CD status for all issues linked with verified commits.
    """
    sync_count = 0
    bugs = db.query(Bug).all()
    for b in bugs:
        if b.github_commits and b.status == BugStatus.IN_PROGRESS:
            b.status = BugStatus.TESTING
            record_bug_activity(
                db,
                b.id,
                current_user.id,
                "CI_CD_SYNC",
                "Automated CI/CD sync: Code committed, advanced to Testing",
            )
            sync_count += 1

    db.commit()
    return {
        "message": f"CI/CD synchronization completed for {sync_count} issues",
        "synchronized_issues_count": sync_count,
    }


# ==============================================================================
# 5. Automated GitHub Actions CI/CD Integration Dashboard APIs
# ==============================================================================

def _get_active_repo_context(db: Session):
    integration = db.query(GitHubIntegration).first()
    if not integration or not integration.is_active:
        return None, "Santhosh739651", "Bug-Flow", "main", None
    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    branch = integration.default_branch or "main"
    return integration, owner, repo_clean, branch, integration.access_token


@app.get("/cicd/repository")
def get_cicd_repository_info(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration, owner, repo_clean, branch, token = _get_active_repo_context(db)
    if not integration:
        return {
            "is_connected": False,
            "repo_name": None,
            "owner": None,
            "default_branch": "main",
            "repo_url": None,
            "has_token": False,
            "requires_auth": True,
            "auth_message": "No active GitHub repository connected. Configure your repository in GitHub Integration.",
            "repositories": [],
        }

    meta = fetch_repo_metadata(owner, repo_clean, token)
    return {
        "is_connected": True,
        "repo_name": integration.repo_name,
        "owner": owner,
        "default_branch": meta.get("default_branch") or branch,
        "repo_url": meta.get("html_url") or integration.repo_url,
        "has_token": bool(token),
        "requires_auth": meta.get("requires_auth", not bool(token)),
        "auth_message": meta.get("auth_message"),
        "stars_count": meta.get("stars_count", integration.stars_count or 0),
        "forks_count": meta.get("forks_count", integration.forks_count or 0),
        "repositories": [
            {
                "id": integration.id,
                "repo_name": integration.repo_name,
                "owner": owner,
                "default_branch": meta.get("default_branch") or branch,
                "repo_url": meta.get("html_url") or integration.repo_url,
            }
        ],
    }


@app.get("/cicd/workflows/runs")
def get_cicd_workflow_runs(
    branch: Optional[str] = Query(default=None),
    limit: int = Query(default=15, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration, owner, repo_clean, default_branch, token = _get_active_repo_context(db)
    if not integration:
        return {
            "repository": None,
            "workflows": [],
            "runs": [],
            "error": "No active GitHub repository connected.",
            "requires_auth": False,
        }

    wf_res = fetch_actions_workflows(owner, repo_clean, token)
    runs_res = fetch_actions_workflow_runs(
        owner, repo_clean, token, branch=branch or None, limit=limit
    )
    runs = runs_res.get("runs", [])
    if runs:
        sync_workflow_runs_to_db(db, runs)

    return {
        "repository": integration.repo_name,
        "repo_url": integration.repo_url,
        "branch": branch or default_branch,
        "workflows": wf_res.get("workflows", []),
        "runs": runs,
        "error": runs_res.get("error") or wf_res.get("error"),
        "requires_auth": bool(runs_res.get("requires_auth") or wf_res.get("requires_auth")),
    }


@app.get("/cicd/workflows/latest")
def get_latest_cicd_workflow_status(
    branch: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    import json
    integration, owner, repo_clean, default_branch, token = _get_active_repo_context(db)
    if not integration:
        return {
            "repository": None,
            "repo_url": None,
            "has_run": False,
            "workflow_status": "not_connected",
            "latest_run": None,
            "stages": [],
            "error": "No active GitHub repository connected.",
            "requires_auth": False,
        }

    runs_res = fetch_actions_workflow_runs(
        owner, repo_clean, token, branch=branch or None, limit=5
    )
    runs = runs_res.get("runs", [])
    err = runs_res.get("error")
    req_auth = runs_res.get("requires_auth", False)

    if err or not runs:
        return {
            "repository": integration.repo_name,
            "repo_url": integration.repo_url,
            "branch": branch or default_branch,
            "has_run": False,
            "workflow_status": "unauthenticated" if req_auth else "no_runs",
            "latest_run": None,
            "stages": [],
            "error": err or f"No GitHub Actions workflow runs found yet for {integration.repo_name}. Push '.github/workflows/bugflow-ci-cd.yml' to trigger the pipeline.",
            "requires_auth": req_auth,
        }

    latest_run = runs[0]
    jobs = fetch_actions_run_jobs(owner, repo_clean, latest_run["github_run_id"], token)
    deployments = fetch_repo_deployments(owner, repo_clean, token)
    latest_test_exec = (
        db.query(CICDTestExecution)
        .order_by(CICDTestExecution.executed_at.desc())
        .first()
    )

    stages = build_pipeline_stages_from_run(
        run=latest_run,
        jobs=jobs,
        deployments=deployments,
        latest_test_exec=latest_test_exec,
    )
    sync_workflow_runs_to_db(db, runs, latest_stages=stages)

    # Determine accurate overall workflow banner status
    st = (latest_run.get("status") or "").lower()
    conc = (latest_run.get("conclusion") or "").lower()
    if st in ("queued", "in_progress", "waiting"):
        workflow_status = "running"
    elif conc == "success":
        workflow_status = "success"
    elif conc in ("failure", "timed_out"):
        workflow_status = "failed"
    elif conc == "cancelled":
        workflow_status = "cancelled"
    else:
        workflow_status = st or "pending"

    return {
        "repository": integration.repo_name,
        "repo_url": integration.repo_url,
        "branch": latest_run.get("branch") or default_branch,
        "has_run": True,
        "workflow_status": workflow_status,
        "latest_run": latest_run,
        "jobs": jobs,
        "deployments": deployments,
        "stages": stages,
        "error": None,
        "requires_auth": False,
    }


@app.get("/cicd/history")
def get_cicd_execution_history(
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        db.query(GitHubWorkflowRun)
        .order_by(GitHubWorkflowRun.triggered_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "github_run_id": r.github_run_id,
            "workflow_name": r.workflow_name,
            "run_number": r.run_number,
            "event": r.event,
            "branch": r.branch,
            "commit_sha": r.commit_sha,
            "commit_message": r.commit_message,
            "author_name": r.author_name,
            "status": r.status,
            "conclusion": r.conclusion,
            "duration_seconds": r.duration_seconds,
            "html_url": r.html_url,
            "deployment_status": r.deployment_status,
            "deployment_time": r.deployment_time,
            "triggered_at": r.triggered_at,
        }
        for r in rows
    ]


@app.get("/cicd/commits")
def get_cicd_commits(
    limit: int = Query(default=15, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration, owner, repo_clean, branch, token = _get_active_repo_context(db)
    if not integration:
        return {"repository": None, "commits": [], "error": "No active repository connected.", "requires_auth": False}
    res = fetch_remote_commits_with_status(owner, repo_clean, token, branch=branch, limit=limit)
    return {
        "repository": integration.repo_name,
        "branch": branch,
        "commits": res.get("commits", []),
        "error": res.get("error"),
        "requires_auth": res.get("requires_auth", False),
    }


@app.get("/cicd/commits/{sha}")
def get_cicd_commit_details(
    sha: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration, owner, repo_clean, _, token = _get_active_repo_context(db)
    if not integration:
        raise HTTPException(status_code=400, detail="No active repository connected.")
    detail = fetch_commit_detail(owner, repo_clean, sha, token)
    if detail.get("error"):
        raise HTTPException(status_code=400, detail=detail["error"])
    return detail


@app.get("/cicd/pull-requests")
def get_cicd_pull_requests(
    state: str = Query(default="all"),
    limit: int = Query(default=15, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    integration, owner, repo_clean, _, token = _get_active_repo_context(db)
    if not integration:
        return {"repository": None, "pull_requests": [], "error": "No active repository connected.", "requires_auth": False}
    res = fetch_remote_pull_requests_with_status(owner, repo_clean, token, state=state, limit=limit)
    return {
        "repository": integration.repo_name,
        "pull_requests": res.get("pull_requests", []),
        "error": res.get("error"),
        "requires_auth": res.get("requires_auth", False),
    }


DEFAULT_TEST_CATEGORIES = [
    "Login API Test",
    "Issue Creation Test",
    "Analytics API Test",
    "Dashboard Load Test",
    "GitHub Integration Test",
]


@app.get("/cicd/test-results")
def get_cicd_test_results(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    import json
    latest = (
        db.query(CICDTestExecution)
        .order_by(CICDTestExecution.executed_at.desc())
        .first()
    )
    if not latest:
        return {
            "has_results": False,
            "source": None,
            "total_tests": len(DEFAULT_TEST_CATEGORIES),
            "passed_tests": 0,
            "failed_tests": 0,
            "pass_percentage": 0,
            "executed_at": None,
            "tests": [
                {
                    "name": name,
                    "status": "pending",
                    "duration_ms": 0,
                    "details": "Awaiting automated test execution.",
                }
                for name in DEFAULT_TEST_CATEGORIES
            ],
        }

    try:
        parsed_tests = json.loads(latest.results_json)
    except Exception:
        parsed_tests = []

    return {
        "has_results": True,
        "id": latest.id,
        "workflow_run_id": latest.workflow_run_id,
        "source": latest.source,
        "commit_sha": latest.commit_sha,
        "total_tests": latest.total_tests,
        "passed_tests": latest.passed_tests,
        "failed_tests": latest.failed_tests,
        "pass_percentage": latest.pass_percentage,
        "executed_at": latest.executed_at,
        "tests": parsed_tests,
    }


@app.post("/cicd/test-results/run")
def execute_cicd_test_suite(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Executes the real BugFlow automated verification suite (test_cicd_suite.py)
    and persists genuine pass/fail results in PostgreSQL.
    """
    import json
    import sys
    import subprocess
    import tempfile

    project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    script_path = os.path.join(project_root, "test_cicd_suite.py")
    if not os.path.exists(script_path):
        raise HTTPException(status_code=404, detail="Automated test suite script not found.")

    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tmp:
        tmp_path = tmp.name

    try:
        proc = subprocess.run(
            [sys.executable, script_path, "--json-out", tmp_path],
            cwd=project_root,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if not os.path.exists(tmp_path):
            raise HTTPException(
                status_code=500,
                detail=f"Test suite did not produce results output. {proc.stderr}",
            )

        with open(tmp_path, "r", encoding="utf-8") as f:
            report = json.load(f)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass

    latest_run = db.query(GitHubWorkflowRun).order_by(GitHubWorkflowRun.triggered_at.desc()).first()
    exec_record = CICDTestExecution(
        workflow_run_id=latest_run.github_run_id if latest_run else None,
        source="backend_runner",
        commit_sha=latest_run.commit_sha if latest_run else None,
        total_tests=report["total_tests"],
        passed_tests=report["passed_tests"],
        failed_tests=report["failed_tests"],
        pass_percentage=report["pass_percentage"],
        results_json=json.dumps(report["tests"]),
    )
    db.add(exec_record)
    db.commit()
    db.refresh(exec_record)

    return {
        "has_results": True,
        "id": exec_record.id,
        "workflow_run_id": exec_record.workflow_run_id,
        "source": exec_record.source,
        "commit_sha": exec_record.commit_sha,
        "total_tests": exec_record.total_tests,
        "passed_tests": exec_record.passed_tests,
        "failed_tests": exec_record.failed_tests,
        "pass_percentage": exec_record.pass_percentage,
        "executed_at": exec_record.executed_at,
        "tests": report["tests"],
    }


@app.post("/cicd/workflows/dispatch")
def trigger_github_actions_workflow(
    workflow_file: str = Query(default="bugflow-ci-cd.yml"),
    branch: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("Admin", "Project Manager")),
):
    integration, owner, repo_clean, default_branch, token = _get_active_repo_context(db)
    if not integration:
        raise HTTPException(status_code=400, detail="No active GitHub repository connected.")

    target_branch = branch or default_branch
    res = dispatch_github_workflow(
        owner=owner,
        repo=repo_clean,
        workflow_file=workflow_file,
        branch=target_branch,
        token=token,
    )
    if not res.get("dispatched"):
        raise HTTPException(status_code=400, detail=res.get("error") or "Failed to trigger GitHub Actions workflow.")

    db.add(
        GitHubActivity(
            activity_type="CICD_WORKFLOW",
            developer=current_user.username,
            description=f"Triggered GitHub Actions workflow '{workflow_file}' on branch '{target_branch}'",
            status="Triggered",
            ref_url=f"{integration.repo_url}/actions",
            activity_date=datetime.now(timezone.utc),
        )
    )
    db.commit()
    return res


@app.get("/cicd/related-issues")
def get_cicd_related_issues(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieves actual BugFlow issues referenced by linked commits, pull requests,
    or workflow run commit messages, along with their genuine latest status
    and most recent authorized status/integration activity message.
    Never modifies issue status automatically just because a build passes.
    """
    bug_sources: dict[int, list[str]] = {}

    # 1. Linked GitHub commits
    commits = db.query(GitHubCommit).filter(GitHubCommit.bug_id.isnot(None)).order_by(GitHubCommit.committed_at.desc()).all()
    for c in commits:
        bug_sources.setdefault(c.bug_id, []).append(f"Commit [{c.commit_hash[:7]}]: {c.commit_message[:70]}")

    # 2. Linked GitHub Pull Requests
    prs = db.query(GitHubPullRequest).filter(GitHubPullRequest.bug_id.isnot(None)).order_by(GitHubPullRequest.created_at.desc()).all()
    for pr in prs:
        bug_sources.setdefault(pr.bug_id, []).append(f"PR #{pr.pr_number} ({pr.state}): {pr.title[:70]}")

    # 3. Workflow runs commit messages containing '#<id>'
    wf_runs = db.query(GitHubWorkflowRun).order_by(GitHubWorkflowRun.triggered_at.desc()).limit(10).all()
    for r in wf_runs:
        for b_id in extract_bug_ids_from_message(r.commit_message):
            bug_sources.setdefault(b_id, []).append(
                f"Workflow '{r.workflow_name}' Run #{r.run_number or r.github_run_id} ({r.conclusion or r.status})"
            )

    if not bug_sources:
        return []

    related_items = []
    for bug_id, references in bug_sources.items():
        bug = db.query(Bug).filter(Bug.id == bug_id).first()
        if not bug:
            continue

        latest_act = (
            db.query(BugActivity)
            .filter(BugActivity.bug_id == bug.id)
            .order_by(BugActivity.created_at.desc())
            .first()
        )
        status_val = bug.status.value if hasattr(bug.status, "value") else str(bug.status)
        priority_val = bug.priority.value if hasattr(bug.priority, "value") else str(bug.priority)

        related_items.append({
            "bug_id": bug.id,
            "bug_code": f"BUG-{bug.id}",
            "title": bug.title,
            "status": status_val,
            "priority": priority_val,
            "update_message": latest_act.details if latest_act else references[0],
            "update_action": latest_act.action if latest_act else "LINKED",
            "updated_at": latest_act.created_at if latest_act else None,
            "references": references[:3],
        })

    return related_items
