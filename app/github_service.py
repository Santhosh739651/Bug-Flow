import os
import re
import json
import hmac
import hashlib
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List, Tuple
import httpx
from sqlalchemy.orm import Session

from app.models import (
    GitHubIntegration,
    GitHubCommit,
    GitHubPullRequest,
    GitHubActivity,
    GitHubWorkflowRun,
    CICDTestExecution,
    GitHubIssueSync,
    Bug,
    BugActivity,
    BugPriority,
    BugStatus,
)


def parse_repo_identifier(repo_input: str) -> Tuple[str, str]:
    """
    Parses owner and repository name from input string.
    Supports formats:
      - 'owner/repo'
      - 'https://github.com/owner/repo'
      - 'https://github.com/owner/repo.git'
      - 'git@github.com:owner/repo.git'
      - 'repo' (defaults owner to 'Santhosh739651')
    """
    cleaned = repo_input.strip()
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]

    # Handle URL formats
    url_match = re.search(r"github\.com[/:]([^/]+)/([^/]+)", cleaned)
    if url_match:
        return url_match.group(1).strip(), url_match.group(2).strip()

    # Handle 'owner/repo'
    parts = cleaned.split("/")
    if len(parts) >= 2:
        return parts[0].strip(), parts[1].strip()

    return "Santhosh739651", cleaned or "Bug-Flow"


def get_github_headers(token: Optional[str] = None) -> Dict[str, str]:
    headers = {
        "User-Agent": "BugFlow-Intelligent-Tracker/3.0",
        "Accept": "application/vnd.github.v3+json",
    }
    if token and token.strip():
        # Masked token check or actual token
        if not token.startswith("ghp_****"):
            headers["Authorization"] = f"Bearer {token.strip()}"
    return headers


def fetch_repo_metadata(
    owner: str,
    repo: str,
    token: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Fetches live repository metadata from GitHub REST API.
    Gracefully handles private repositories and API rate limits.
    """
    owner_clean = owner.strip() if owner and owner.strip() else "Santhosh739651"
    repo_clean = repo.strip() if repo and repo.strip() else "Bug-Flow"
    url = f"https://api.github.com/repos/{owner_clean}/{repo_clean}"
    try:
        with httpx.Client(timeout=4.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                data = resp.json()
                return {
                    "exists": True,
                    "requires_auth": False,
                    "name": data.get("name", repo_clean),
                    "full_name": data.get("full_name", f"{owner_clean}/{repo_clean}"),
                    "html_url": data.get("html_url", f"https://github.com/{owner_clean}/{repo_clean}"),
                    "owner": data.get("owner", {}).get("login", owner_clean),
                    "default_branch": data.get("default_branch", "main"),
                    "stars_count": data.get("stargazers_count", 0),
                    "forks_count": data.get("forks_count", 0),
                    "open_issues_count": data.get("open_issues_count", 0),
                    "is_private": data.get("private", False),
                    "description": data.get("description") or "BugFlow Defect Tracking Project",
                }
            elif resp.status_code in [401, 403, 404]:
                # If 404 on GitHub for private repo without token, or token expired
                has_valid_token = bool(token and token.strip() and not token.startswith("ghp_****"))
                return {
                    "exists": True,
                    "requires_auth": not has_valid_token,
                    "name": repo_clean,
                    "full_name": f"{owner_clean}/{repo_clean}",
                    "html_url": f"https://github.com/{owner_clean}/{repo_clean}",
                    "owner": owner_clean,
                    "default_branch": "main",
                    "stars_count": 0,
                    "forks_count": 0,
                    "open_issues_count": 0,
                    "is_private": True,
                    "description": "BugFlow Defect Tracking System with Resolution Assistance",
                    "auth_message": (
                        "Repository requires GitHub authentication (private repo). "
                        "Please configure a Personal Access Token (PAT) with 'repo' scope."
                        if not has_valid_token else "GitHub authentication failed or token lacks permissions."
                    ),
                }
    except Exception as e:
        print(f"[GitHub API Warning] Could not reach GitHub API: {e}")

    return {
        "exists": True,
        "requires_auth": not bool(token and token.strip()),
        "name": repo_clean,
        "full_name": f"{owner_clean}/{repo_clean}",
        "html_url": f"https://github.com/{owner_clean}/{repo_clean}",
        "owner": owner_clean,
        "default_branch": "main",
        "stars_count": 0,
        "forks_count": 0,
        "open_issues_count": 0,
        "is_private": True,
        "description": "BugFlow Defect Tracking System with Resolution Assistance",
    }


def extract_bug_ids_from_message(message: Optional[str]) -> List[int]:
    """
    Extracts referenced BugFlow defect IDs from commit messages or PR titles.
    Supports patterns like '#3', '(refs #3)', 'fixes #12', 'BUG-4', 'bug 7'.
    """
    if not message:
        return []
    matches = re.findall(r"(?:#|BUG-?|bug\s+)(\d+)", message, re.IGNORECASE)
    return sorted(list(set(int(m) for m in matches)))


def _resolve_service_token(token: Optional[str] = None) -> Optional[str]:
    if token and token.strip() and not token.startswith("ghp_****"):
        return token.strip()
    env_tok = os.getenv("GITHUB_TOKEN", "").strip()
    return env_tok or None


def _build_github_api_error(resp: httpx.Response, owner: str, repo: str, token: Optional[str], resource: str) -> Dict[str, Any]:
    resolved_token = _resolve_service_token(token)
    has_valid_token = bool(resolved_token)
    status_code = resp.status_code

    if status_code == 401:
        return {
            "error": "GitHub authentication failed. Your Personal Access Token (PAT) is invalid or expired.",
            "requires_auth": True,
            "rate_limited": False,
            "status_code": 401,
        }
    if status_code in (403, 429):
        remaining = resp.headers.get("X-RateLimit-Remaining")
        retry_after = resp.headers.get("Retry-After")
        reset_epoch = resp.headers.get("X-RateLimit-Reset")
        body_lower = (resp.text or "").lower()
        is_rate_limit = status_code == 429 or remaining == "0" or "rate limit" in body_lower
        if is_rate_limit:
            wait_hint = ""
            if retry_after:
                wait_hint = f" Retry after {retry_after}s."
            elif reset_epoch and reset_epoch.isdigit():
                reset_dt = datetime.fromtimestamp(int(reset_epoch), tz=timezone.utc).strftime("%H:%M:%S UTC")
                wait_hint = f" Rate limit resets at {reset_dt}."
            return {
                "error": (
                    f"GitHub API rate limit exceeded while accessing {resource}.{wait_hint} "
                    "Please wait before retrying or configure a Personal Access Token (PAT) in GitHub Integration Settings."
                ),
                "requires_auth": not has_valid_token,
                "rate_limited": True,
                "status_code": status_code,
            }
        return {
            "error": f"Access forbidden when retrieving {resource} for '{owner}/{repo}'. Ensure your GitHub token has 'repo' permissions.",
            "requires_auth": True,
            "rate_limited": False,
            "status_code": 403,
        }
    if status_code == 404:
        if not has_valid_token:
            return {
                "error": (
                    f"Repository '{owner}/{repo}' is private or not publicly accessible. "
                    "Please configure a GitHub Personal Access Token (PAT) with 'repo' scope in GitHub Integration Settings."
                ),
                "requires_auth": True,
                "rate_limited": False,
                "status_code": 404,
            }
        return {
            "error": f"Unable to access {resource} in '{owner}/{repo}'. Verify the repository name, branch, and token 'repo' permissions.",
            "requires_auth": True,
            "rate_limited": False,
            "status_code": 404,
        }

    return {
        "error": f"GitHub API returned unexpected status {status_code} while fetching {resource}.",
        "requires_auth": False,
        "rate_limited": False,
        "status_code": status_code,
    }


def fetch_remote_commits_with_status(
    owner: str,
    repo: str,
    token: Optional[str] = None,
    branch: Optional[str] = None,
    limit: int = 30,
) -> Dict[str, Any]:
    """
    Fetches live commits from GitHub REST API and returns both results and structured error/auth status.
    """
    url = f"https://api.github.com/repos/{owner}/{repo}/commits?per_page={limit}"
    if branch and branch.strip():
        url += f"&sha={branch.strip()}"

    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                data = resp.json()
                results = []
                for item in data:
                    c = item.get("commit", {}) or {}
                    author = c.get("author", {}) or {}
                    gh_author = item.get("author") or {}
                    dt_str = author.get("date")
                    dt_val = (
                        datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
                        if dt_str
                        else datetime.now(timezone.utc)
                    )
                    sha = item.get("sha", "")
                    message = c.get("message", "Commit update")
                    results.append({
                        "commit_hash": sha,
                        "commit_message": message,
                        "author_name": author.get("name") or gh_author.get("login") or "Developer",
                        "author_email": author.get("email"),
                        "commit_url": item.get("html_url", f"https://github.com/{owner}/{repo}/commit/{sha}"),
                        "committed_at": dt_val,
                        "branch": branch or "main",
                        "detected_bug_ids": extract_bug_ids_from_message(message),
                    })
                return {
                    "commits": results,
                    "error": None,
                    "requires_auth": False,
                    "status_code": 200,
                }
            err_info = _build_github_api_error(resp, owner, repo, token, "commits")
            return {
                "commits": [],
                **err_info,
            }
    except Exception as e:
        print(f"[GitHub API Commits Warning] {e}")
        return {
            "commits": [],
            "error": f"Unable to reach GitHub API to fetch commits: {e}",
            "requires_auth": False,
            "status_code": 503,
        }


def fetch_remote_pull_requests_with_status(
    owner: str,
    repo: str,
    token: Optional[str] = None,
    state: str = "all",
    limit: int = 30,
) -> Dict[str, Any]:
    """
    Fetches live pull requests from GitHub REST API and returns both results and structured error/auth status.
    """
    url = f"https://api.github.com/repos/{owner}/{repo}/pulls?state={state}&per_page={limit}"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                data = resp.json()
                results = []
                for item in data:
                    user_info = item.get("user") or {}
                    head = item.get("head") or {}
                    base = item.get("base") or {}
                    title = item.get("title", f"Pull Request #{item.get('number')}")
                    results.append({
                        "pr_number": item.get("number"),
                        "title": title,
                        "state": "merged" if item.get("merged_at") else item.get("state", "open"),
                        "author_name": user_info.get("login", "Developer"),
                        "author_avatar_url": user_info.get("avatar_url"),
                        "source_branch": head.get("ref", "feature-branch"),
                        "target_branch": base.get("ref", "main"),
                        "pr_url": item.get("html_url"),
                        "created_at": item.get("created_at"),
                        "updated_at": item.get("updated_at"),
                        "merged_at": item.get("merged_at"),
                        "closed_at": item.get("closed_at"),
                        "detected_bug_ids": extract_bug_ids_from_message(title),
                    })
                return {
                    "pull_requests": results,
                    "error": None,
                    "requires_auth": False,
                    "status_code": 200,
                }
            err_info = _build_github_api_error(resp, owner, repo, token, "pull requests")
            return {
                "pull_requests": [],
                **err_info,
            }
    except Exception as e:
        print(f"[GitHub API PR Warning] {e}")
        return {
            "pull_requests": [],
            "error": f"Unable to reach GitHub API to fetch pull requests: {e}",
            "requires_auth": False,
            "status_code": 503,
        }


def verify_github_signature(
    payload_body: bytes,
    secret: Optional[str],
    signature_header: Optional[str],
) -> bool:
    """
    Verifies GitHub Webhook HMAC SHA256 signature if secret is configured.
    """
    if not secret or not secret.strip():
        return True  # If no secret configured, allow payload

    if not signature_header:
        return False

    try:
        hash_type, signature = signature_header.split("=")
        if hash_type != "sha256":
            return False

        mac = hmac.new(secret.encode("utf-8"), msg=payload_body, digestmod=hashlib.sha256)
        expected_sig = mac.hexdigest()
        return hmac.compare_digest(expected_sig, signature)
    except Exception:
        return False


def link_commit_to_matching_bugs(
    db: Session,
    commit_hash: str,
    commit_msg: str,
    author_name: str,
    author_email: Optional[str],
    commit_url: str,
    committed_at: datetime,
    branch: str = "main",
) -> List[int]:
    """
    Scans commit message for '#<id>' or 'BUG-<id>' or 'fixes #<id>'
    and associates the commit with corresponding defects.
    Auto-resolves bugs when fix keywords are used.
    """
    linked_ids = []
    # Match both '#12' and 'BUG-12' and 'bug 12'
    matches = re.findall(r"(?:#|BUG-?|bug\s+)(\d+)", commit_msg, re.IGNORECASE)
    unique_ids = sorted(list(set(int(m) for m in matches)))

    is_fix = bool(
        re.search(
            r"\b(fix|fixes|fixed|close|closes|closed|resolve|resolves|resolved)\b",
            commit_msg,
            re.IGNORECASE,
        )
    )

    for b_id in unique_ids:
        bug = db.query(Bug).filter(Bug.id == b_id).first()
        if not bug:
            continue

        # Check if already linked
        existing = (
            db.query(GitHubCommit)
            .filter(
                GitHubCommit.commit_hash == commit_hash,
                GitHubCommit.bug_id == bug.id,
            )
            .first()
        )
        if not existing:
            new_commit = GitHubCommit(
                bug_id=bug.id,
                commit_hash=commit_hash,
                commit_message=commit_msg,
                author_name=author_name,
                author_email=author_email,
                branch=branch,
                commit_url=commit_url,
                committed_at=committed_at,
            )
            db.add(new_commit)

        # Transition status if fix keyword was used
        status_note = ""
        if is_fix and bug.status not in [BugStatus.RESOLVED, BugStatus.CLOSED]:
            bug.status = BugStatus.RESOLVED
            status_note = " and transitioned status to Resolved"

        # Record activity
        act_desc = f"Linked GitHub commit [{commit_hash[:7]}]{status_note}: {commit_msg[:90]}"
        act_entry = (
            db.query(GitHubActivity)
            .filter(
                GitHubActivity.ref_url == commit_url,
                GitHubActivity.activity_type == "COMMIT",
            )
            .first()
        )
        if not act_entry:
            db.add(
                GitHubActivity(
                    activity_type="COMMIT",
                    developer=author_name,
                    description=act_desc,
                    status="Committed",
                    ref_url=commit_url,
                    activity_date=committed_at,
                )
            )

        linked_ids.append(bug.id)

    # If no bug match was found, record commit as unlinked repo-level commit
    if not unique_ids:
        existing_unlinked = (
            db.query(GitHubCommit)
            .filter(
                GitHubCommit.commit_hash == commit_hash,
                GitHubCommit.bug_id.is_(None),
            )
            .first()
        )
        if not existing_unlinked:
            db.add(
                GitHubCommit(
                    bug_id=None,
                    commit_hash=commit_hash,
                    commit_message=commit_msg,
                    author_name=author_name,
                    author_email=author_email,
                    branch=branch,
                    commit_url=commit_url,
                    committed_at=committed_at,
                )
            )
            db.add(
                GitHubActivity(
                    activity_type="COMMIT",
                    developer=author_name,
                    description=f"Commit [{commit_hash[:7]}]: {commit_msg[:90]}",
                    status="Committed",
                    ref_url=commit_url,
                    activity_date=committed_at,
                )
            )

    return linked_ids


def sync_repository_activity(
    db: Session,
    integration: GitHubIntegration,
    triggered_by: str = "Admin",
) -> Dict[str, Any]:
    """
    Full synchronization mechanism:
    1. Fetches repository details, commits, and pull requests from GitHub API.
    2. Stores new commits and links to bug issues based on '#<id>'.
    3. Stores pull requests and links to bug issues.
    4. Logs activities and updates last_synced_at timestamp.
    """
    owner = integration.owner or "Santhosh739651"
    repo_name_only = integration.repo_name.split("/")[-1]
    token = _resolve_service_token(integration.access_token)

    # 1. Update repo metadata
    meta = fetch_repo_metadata(owner, repo_name_only, token)
    integration.stars_count = meta.get("stars_count", integration.stars_count)
    integration.forks_count = meta.get("forks_count", integration.forks_count)
    integration.open_issues_count = meta.get("open_issues_count", integration.open_issues_count)
    integration.default_branch = meta.get("default_branch", integration.default_branch)
    integration.last_synced_at = datetime.now(timezone.utc)

    # 2. Fetch & process remote commits
    commits_res = fetch_remote_commits_with_status(
        owner, repo_name_only, token, branch=integration.default_branch, limit=30
    )
    commits = commits_res["commits"]
    commits_synced = 0
    bugs_linked_count = 0

    for c in commits:
        linked = link_commit_to_matching_bugs(
            db=db,
            commit_hash=c["commit_hash"],
            commit_msg=c["commit_message"],
            author_name=c["author_name"],
            author_email=c.get("author_email"),
            commit_url=c["commit_url"],
            committed_at=c["committed_at"],
            branch=integration.default_branch,
        )
        commits_synced += 1
        if linked:
            bugs_linked_count += len(linked)

    # 3. Fetch & process remote pull requests
    prs_res = fetch_remote_pull_requests_with_status(owner, repo_name_only, token, limit=30)
    prs = prs_res["pull_requests"]
    prs_synced = 0

    for pr in prs:
        pr_num = pr["pr_number"]
        if not pr_num:
            continue

        existing_pr = db.query(GitHubPullRequest).filter(GitHubPullRequest.pr_number == pr_num).first()
        bug_ids = extract_bug_ids_from_message(pr["title"])
        matched_bug_id = None
        for candidate_id in bug_ids:
            if db.query(Bug.id).filter(Bug.id == candidate_id).first():
                matched_bug_id = candidate_id
                break

        if not existing_pr:
            new_pr = GitHubPullRequest(
                pr_number=pr_num,
                title=pr["title"],
                state=pr["state"],
                author_name=pr["author_name"],
                author_avatar_url=pr.get("author_avatar_url"),
                source_branch=pr.get("source_branch"),
                target_branch=pr.get("target_branch", "main"),
                pr_url=pr.get("pr_url"),
                bug_id=matched_bug_id,
            )
            db.add(new_pr)
            prs_synced += 1

            # Log PR activity
            db.add(
                GitHubActivity(
                    activity_type="PULL_REQUEST",
                    developer=pr["author_name"],
                    description=f"Pull Request #{pr_num} [{pr['state']}]: {pr['title'][:80]}",
                    status="Merged" if pr["state"] == "merged" else ("Opened" if pr["state"] == "open" else "Closed"),
                    ref_url=pr.get("pr_url"),
                    activity_date=datetime.now(timezone.utc),
                )
            )
        else:
            existing_pr.state = pr["state"]
            existing_pr.title = pr["title"]
            if matched_bug_id and not existing_pr.bug_id:
                existing_pr.bug_id = matched_bug_id

    # 4. Record sync activity
    db.add(
        GitHubActivity(
            activity_type="SYNC",
            developer=triggered_by,
            description=f"Synchronized repository {integration.repo_name} ({commits_synced} commits, {prs_synced} PRs)",
            status="Synchronized",
            ref_url=integration.repo_url,
            activity_date=datetime.now(timezone.utc),
        )
    )

    db.commit()

    total_commits = db.query(GitHubCommit).count()
    total_prs = db.query(GitHubPullRequest).count()

    api_error = commits_res.get("error") or prs_res.get("error")
    requires_auth = bool(commits_res.get("requires_auth") or prs_res.get("requires_auth"))

    return {
        "status": "warning" if api_error else "success",
        "message": (
            api_error
            if api_error
            else f"Successfully synchronized repository {integration.repo_name} ({commits_synced} commits, {prs_synced} PRs)"
        ),
        "repository": integration.repo_name,
        "commits_processed": commits_synced,
        "pull_requests_processed": prs_synced,
        "bugs_linked": bugs_linked_count,
        "total_tracked_commits": total_commits,
        "total_tracked_prs": total_prs,
        "requires_auth": requires_auth,
        "error": api_error,
        "last_synced_at": integration.last_synced_at.isoformat() if integration.last_synced_at else None,
    }


# ==============================================================================
# GitHub Actions CI/CD REST API Helpers
# ==============================================================================

def _parse_iso_dt(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except Exception:
        return None


def fetch_actions_workflows(
    owner: str,
    repo: str,
    token: Optional[str] = None,
) -> Dict[str, Any]:
    url = f"https://api.github.com/repos/{owner}/{repo}/actions/workflows"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                data = resp.json()
                workflows = [
                    {
                        "id": w.get("id"),
                        "name": w.get("name"),
                        "path": w.get("path"),
                        "state": w.get("state"),
                        "html_url": w.get("html_url"),
                        "badge_url": w.get("badge_url"),
                    }
                    for w in data.get("workflows", [])
                ]
                return {"workflows": workflows, "error": None, "requires_auth": False, "status_code": 200}
            err_info = _build_github_api_error(resp, owner, repo, token, "GitHub Actions workflows")
            return {"workflows": [], **err_info}
    except Exception as e:
        return {
            "workflows": [],
            "error": f"Unable to reach GitHub Actions API: {e}",
            "requires_auth": False,
            "status_code": 503,
        }


def fetch_actions_workflow_runs(
    owner: str,
    repo: str,
    token: Optional[str] = None,
    branch: Optional[str] = None,
    limit: int = 15,
) -> Dict[str, Any]:
    url = f"https://api.github.com/repos/{owner}/{repo}/actions/runs?per_page={limit}"
    if branch and branch.strip():
        url += f"&branch={branch.strip()}"

    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                data = resp.json()
                runs = []
                for item in data.get("workflow_runs", []):
                    head_commit = item.get("head_commit") or {}
                    actor = item.get("actor") or {}
                    started_dt = _parse_iso_dt(item.get("run_started_at") or item.get("created_at"))
                    updated_dt = _parse_iso_dt(item.get("updated_at"))
                    duration_sec = 0
                    if started_dt and updated_dt and updated_dt >= started_dt:
                        duration_sec = int((updated_dt - started_dt).total_seconds())

                    runs.append({
                        "github_run_id": str(item.get("id")),
                        "workflow_name": item.get("name") or "BugFlow CI/CD Pipeline",
                        "run_number": item.get("run_number"),
                        "event": item.get("event", "push"),
                        "branch": item.get("head_branch") or "main",
                        "commit_sha": item.get("head_sha") or "",
                        "commit_message": head_commit.get("message") or item.get("display_title") or "Workflow execution",
                        "author_name": (head_commit.get("author") or {}).get("name") or actor.get("login") or "GitHub Actor",
                        "status": item.get("status") or "queued",
                        "conclusion": item.get("conclusion"),
                        "duration_seconds": duration_sec,
                        "html_url": item.get("html_url"),
                        "triggered_at": item.get("created_at"),
                        "updated_at": item.get("updated_at"),
                    })
                return {"runs": runs, "error": None, "requires_auth": False, "status_code": 200}
            err_info = _build_github_api_error(resp, owner, repo, token, "GitHub Actions workflow runs")
            return {"runs": [], **err_info}
    except Exception as e:
        return {
            "runs": [],
            "error": f"Unable to reach GitHub Actions API: {e}",
            "requires_auth": False,
            "status_code": 503,
        }


def fetch_actions_run_jobs(
    owner: str,
    repo: str,
    run_id: str,
    token: Optional[str] = None,
) -> List[Dict[str, Any]]:
    url = f"https://api.github.com/repos/{owner}/{repo}/actions/runs/{run_id}/jobs"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                data = resp.json()
                jobs = []
                for job in data.get("jobs", []):
                    steps = [
                        {
                            "number": s.get("number"),
                            "name": s.get("name"),
                            "status": s.get("status"),
                            "conclusion": s.get("conclusion"),
                        }
                        for s in job.get("steps", [])
                    ]
                    jobs.append({
                        "id": job.get("id"),
                        "name": job.get("name", ""),
                        "status": job.get("status"),
                        "conclusion": job.get("conclusion"),
                        "started_at": job.get("started_at"),
                        "completed_at": job.get("completed_at"),
                        "html_url": job.get("html_url"),
                        "steps": steps,
                    })
                return jobs
    except Exception as e:
        print(f"[GitHub Actions Jobs Warning] {e}")
    return []


def fetch_repo_deployments(
    owner: str,
    repo: str,
    token: Optional[str] = None,
) -> List[Dict[str, Any]]:
    url = f"https://api.github.com/repos/{owner}/{repo}/deployments?per_page=5"
    try:
        with httpx.Client(timeout=6.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                items = resp.json()
                deployments = []
                for d in items[:3]:
                    dep_status = None
                    statuses_url = d.get("statuses_url")
                    if statuses_url:
                        s_resp = client.get(statuses_url, headers=get_github_headers(token))
                        if s_resp.status_code == 200 and s_resp.json():
                            dep_status = s_resp.json()[0].get("state")
                    deployments.append({
                        "id": d.get("id"),
                        "environment": d.get("environment", "production"),
                        "sha": d.get("sha"),
                        "state": dep_status or "pending",
                        "created_at": d.get("created_at"),
                        "updated_at": d.get("updated_at"),
                    })
                return deployments
    except Exception as e:
        print(f"[GitHub Deployments Warning] {e}")
    return []


def fetch_commit_detail(
    owner: str,
    repo: str,
    sha: str,
    token: Optional[str] = None,
) -> Dict[str, Any]:
    url = f"https://api.github.com/repos/{owner}/{repo}/commits/{sha}"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(token))
            if resp.status_code == 200:
                item = resp.json()
                c = item.get("commit", {}) or {}
                author = c.get("author", {}) or {}
                gh_author = item.get("author") or {}
                files = [
                    {
                        "filename": f.get("filename"),
                        "status": f.get("status"),
                        "additions": f.get("additions", 0),
                        "deletions": f.get("deletions", 0),
                    }
                    for f in item.get("files", [])[:25]
                ]
                return {
                    "commit_hash": item.get("sha", sha),
                    "commit_message": c.get("message", ""),
                    "author_name": author.get("name") or gh_author.get("login") or "Developer",
                    "author_email": author.get("email"),
                    "committed_at": author.get("date"),
                    "commit_url": item.get("html_url"),
                    "stats": item.get("stats") or {},
                    "files": files,
                    "detected_bug_ids": extract_bug_ids_from_message(c.get("message", "")),
                    "error": None,
                    "requires_auth": False,
                }
            err_info = _build_github_api_error(resp, owner, repo, token, f"commit {sha[:7]}")
            return {"commit_hash": sha, **err_info}
    except Exception as e:
        return {"commit_hash": sha, "error": f"Unable to reach GitHub API: {e}", "requires_auth": False}


def dispatch_github_workflow(
    owner: str,
    repo: str,
    workflow_file: str = "bugflow-ci-cd.yml",
    branch: str = "main",
    token: Optional[str] = None,
) -> Dict[str, Any]:
    if not token or not token.strip() or token.startswith("ghp_****"):
        return {
            "dispatched": False,
            "error": "A GitHub Personal Access Token (PAT) with 'repo' and 'workflow' scopes is required to trigger GitHub Actions workflows.",
            "requires_auth": True,
        }
    url = f"https://api.github.com/repos/{owner}/{repo}/actions/workflows/{workflow_file}/dispatches"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.post(
                url,
                headers=get_github_headers(token),
                json={"ref": branch},
            )
            if resp.status_code in (200, 201, 204):
                return {
                    "dispatched": True,
                    "message": f"Dispatched workflow '{workflow_file}' on branch '{branch}'.",
                    "error": None,
                }
            err_info = _build_github_api_error(resp, owner, repo, token, f"workflow dispatch '{workflow_file}'")
            return {"dispatched": False, **err_info}
    except Exception as e:
        return {"dispatched": False, "error": f"Failed to dispatch GitHub workflow: {e}", "requires_auth": False}


def _map_job_status(job: Optional[Dict[str, Any]], fallback_run: Dict[str, Any]) -> str:
    if not job:
        st = (fallback_run.get("status") or "").lower()
        conc = (fallback_run.get("conclusion") or "").lower()
        if st in ("queued", "in_progress", "waiting"):
            return "running"
        if conc == "success":
            return "success"
        if conc in ("failure", "timed_out"):
            return "failed"
        if conc == "cancelled":
            return "cancelled"
        return "pending"

    st = (job.get("status") or "").lower()
    conc = (job.get("conclusion") or "").lower()
    if st in ("queued", "in_progress", "waiting"):
        return "running"
    if conc == "success":
        return "success"
    if conc in ("failure", "timed_out"):
        return "failed"
    if conc == "cancelled":
        return "cancelled"
    if conc == "skipped":
        return "skipped"
    return "pending"


def build_pipeline_stages_from_run(
    run: Dict[str, Any],
    jobs: List[Dict[str, Any]],
    deployments: List[Dict[str, Any]],
    latest_test_exec: Optional[CICDTestExecution] = None,
) -> List[Dict[str, Any]]:
    """
    Maps an actual GitHub Actions workflow run + its jobs + deployments into
    the 4 horizontal pipeline stages without fabricating success statuses.
    """
    build_job = None
    test_job = None
    deploy_job = None

    for j in jobs:
        name_lower = (j.get("name") or "").lower()
        if any(k in name_lower for k in ("deploy", "release", "production")):
            deploy_job = j
        elif any(k in name_lower for k in ("test", "qa", "verification")):
            test_job = j
        elif any(k in name_lower for k in ("build", "validate", "lint", "frontend", "backend")):
            build_job = j

    # Fallback if workflow has a single combined job
    if not build_job and jobs:
        build_job = jobs[0]
    if not test_job and len(jobs) > 1:
        test_job = jobs[1]

    # Stage 1: Code Push
    stage_1 = {
        "key": "code_push",
        "stage_number": 1,
        "title": "Code Push",
        "status": "success" if run.get("commit_sha") else "pending",
        "commit_sha": run.get("commit_sha", ""),
        "commit_time": run.get("triggered_at"),
        "details": f"{run.get('event', 'push').replace('_', ' ').title()} on {run.get('branch', 'main')}",
    }

    # Stage 2: Build & Test (Validation)
    build_status = _map_job_status(build_job, run)
    build_steps = build_job.get("steps", []) if build_job else []
    passed_steps = sum(1 for s in build_steps if s.get("conclusion") == "success")
    stage_2 = {
        "key": "build_test",
        "stage_number": 2,
        "title": "Build & Test",
        "status": build_status,
        "completed_at": build_job.get("completed_at") if build_job else run.get("updated_at"),
        "details": (
            f"{passed_steps}/{len(build_steps)} build steps passed"
            if build_steps
            else f"Job: {build_job.get('name')}" if build_job else f"Run status: {run.get('conclusion') or run.get('status')}"
        ),
    }

    # Stage 3: Tests Passed
    test_status = _map_job_status(test_job or build_job, run)
    passed_count = latest_test_exec.passed_tests if latest_test_exec else None
    failed_count = latest_test_exec.failed_tests if latest_test_exec else None
    if passed_count is not None:
        test_details = f"{passed_count} passed, {failed_count} failed"
    elif test_job and test_job.get("steps"):
        t_steps = test_job["steps"]
        t_pass = sum(1 for s in t_steps if s.get("conclusion") == "success")
        t_fail = sum(1 for s in t_steps if s.get("conclusion") == "failure")
        test_details = f"{t_pass} step(s) passed, {t_fail} failed"
    else:
        test_details = (
            "All test steps passed"
            if test_status == "success"
            else ("Tests failed" if test_status == "failed" else "Executing tests..." if test_status == "running" else "Awaiting test results")
        )

    stage_3 = {
        "key": "tests_passed",
        "stage_number": 3,
        "title": "Tests Passed",
        "status": test_status,
        "passed_count": passed_count,
        "failed_count": failed_count,
        "completed_at": test_job.get("completed_at") if test_job else run.get("updated_at"),
        "details": test_details,
    }

    # Stage 4: Deployment
    deploy_status = "not_configured"
    deploy_time = None
    deploy_details = "Environment not configured"

    if deploy_job:
        d_mapped = _map_job_status(deploy_job, run)
        if d_mapped == "skipped":
            deploy_status = "not_configured"
            deploy_details = "Skipped (deployment environment disabled/not configured)"
        elif d_mapped == "success":
            deploy_status = "success"
            deploy_time = deploy_job.get("completed_at")
            deploy_details = "Deployed to production environment"
        elif d_mapped == "failed":
            deploy_status = "failed"
            deploy_time = deploy_job.get("completed_at")
            deploy_details = "Deployment job failed"
        elif d_mapped == "running":
            deploy_status = "running"
            deploy_details = "Deploying..."
    elif deployments:
        latest_dep = deployments[0]
        dep_state = (latest_dep.get("state") or "").lower()
        deploy_time = latest_dep.get("updated_at") or latest_dep.get("created_at")
        if dep_state == "success":
            deploy_status = "success"
            deploy_details = f"Deployed to {latest_dep.get('environment', 'production')}"
        elif dep_state in ("failure", "error"):
            deploy_status = "failed"
            deploy_details = f"Deployment failed ({latest_dep.get('environment', 'production')})"
        elif dep_state in ("in_progress", "queued", "pending"):
            deploy_status = "running"
            deploy_details = f"Deploying to {latest_dep.get('environment', 'production')}..."

    stage_4 = {
        "key": "deployment",
        "stage_number": 4,
        "title": "Deployment",
        "status": deploy_status,
        "deployed_at": deploy_time,
        "details": deploy_details,
    }

    return [stage_1, stage_2, stage_3, stage_4]


def sync_workflow_runs_to_db(
    db: Session,
    runs: List[Dict[str, Any]],
    latest_stages: Optional[List[Dict[str, Any]]] = None,
) -> None:
    """
    Persists GitHub Actions workflow runs in PostgreSQL cicd_workflow_runs.
    """
    for idx, r in enumerate(runs):
        gh_id = str(r.get("github_run_id") or "")
        if not gh_id:
            continue

        existing = (
            db.query(GitHubWorkflowRun)
            .filter(GitHubWorkflowRun.github_run_id == gh_id)
            .first()
        )
        trig_dt = _parse_iso_dt(r.get("triggered_at")) or datetime.now(timezone.utc)
        stages_payload = json.dumps(latest_stages) if (idx == 0 and latest_stages) else None
        deploy_stage = latest_stages[3] if (idx == 0 and latest_stages and len(latest_stages) >= 4) else None

        if not existing:
            rec = GitHubWorkflowRun(
                github_run_id=gh_id,
                workflow_name=r.get("workflow_name") or "BugFlow CI/CD Pipeline",
                run_number=r.get("run_number"),
                event=r.get("event") or "push",
                branch=r.get("branch") or "main",
                commit_sha=r.get("commit_sha") or "",
                commit_message=r.get("commit_message"),
                author_name=r.get("author_name"),
                status=r.get("status") or "queued",
                conclusion=r.get("conclusion"),
                duration_seconds=r.get("duration_seconds") or 0,
                html_url=r.get("html_url"),
                stages_json=stages_payload,
                deployment_status=deploy_stage.get("status") if deploy_stage else None,
                deployment_time=_parse_iso_dt(deploy_stage.get("deployed_at")) if deploy_stage else None,
                triggered_at=trig_dt,
            )
            db.add(rec)
        else:
            existing.workflow_name = r.get("workflow_name") or existing.workflow_name
            existing.status = r.get("status") or existing.status
            existing.conclusion = r.get("conclusion")
            existing.duration_seconds = r.get("duration_seconds") or existing.duration_seconds
            existing.html_url = r.get("html_url") or existing.html_url
            if stages_payload:
                existing.stages_json = stages_payload
            if deploy_stage:
                existing.deployment_status = deploy_stage.get("status")
                existing.deployment_time = _parse_iso_dt(deploy_stage.get("deployed_at"))

    db.commit()


# ==============================================================================
# Two-Way GitHub Issues Synchronization
# ==============================================================================

_BUGFLOW_META_SEPARATOR = "\n\n---\n**BugFlow Metadata**"


def _enum_str(value: Any, default: str = "") -> str:
    if value is None:
        return default
    return value.value if hasattr(value, "value") else str(value)


def build_github_issue_title(bug: Bug) -> str:
    return f"[BUG-{bug.id}] {bug.title}"


def build_github_issue_labels(bug: Bug) -> List[str]:
    priority = _enum_str(bug.priority, "Medium")
    status = _enum_str(bug.status, "Open")
    severity = bug.severity or "Medium"
    issue_type = bug.issue_type or "Bug"
    module = bug.affected_module or "General"

    labels = [
        f"priority:{priority}",
        f"severity:{severity}",
        f"type:{issue_type}",
        f"module:{module}",
        f"status:{status}",
    ]
    return [lbl.strip() for lbl in labels if lbl.strip()]


def build_github_issue_body(bug: Bug) -> str:
    priority = _enum_str(bug.priority, "Medium")
    status = _enum_str(bug.status, "Open")
    severity = bug.severity or "Medium"
    issue_type = bug.issue_type or "Bug"
    module = bug.affected_module or "General"
    impact = bug.business_impact or "Moderate"

    return (
        f"{bug.description}\n\n"
        f"---\n"
        f"**BugFlow Metadata**\n"
        f"- **BugFlow ID:** #{bug.id} (BUG-{bug.id})\n"
        f"- **Type:** {issue_type}\n"
        f"- **Priority:** {priority}\n"
        f"- **Severity:** {severity}\n"
        f"- **Affected Module:** {module}\n"
        f"- **Business Impact:** {impact}\n"
        f"- **Status:** {status}"
    )


def strip_bugflow_metadata_from_body(body: Optional[str]) -> str:
    if not body:
        return ""
    if _BUGFLOW_META_SEPARATOR in body:
        return body.split(_BUGFLOW_META_SEPARATOR, 1)[0].strip()
    if "\n---\n**BugFlow Metadata**" in body:
        return body.split("\n---\n**BugFlow Metadata**", 1)[0].strip()
    return body.strip()


def strip_bugflow_prefix_from_title(title: Optional[str]) -> str:
    if not title:
        return "GitHub Issue"
    return re.sub(r"^\[BUG-\d+\]\s*", "", title).strip()


def extract_bugflow_id_from_issue(title: Optional[str], body: Optional[str]) -> Optional[int]:
    if body:
        m = re.search(r"BugFlow ID:\**\s*#(\d+)", body, re.IGNORECASE)
        if m:
            return int(m.group(1))
    if title:
        m2 = re.search(r"\[BUG-(\d+)\]", title, re.IGNORECASE)
        if m2:
            return int(m2.group(1))
    return None


def map_bugflow_status_to_github_state(status_val: str) -> Tuple[str, str]:
    if status_val in ("Resolved", "Closed"):
        return "closed", "completed"
    return "open", "reopened"


def map_github_issue_to_bugflow_status(
    gh_state: str,
    labels: List[str],
    current_status: Optional[str] = None,
) -> str:
    valid_statuses = {"Open", "In Progress", "Testing", "Resolved", "Closed"}
    for lbl in labels:
        if lbl.lower().startswith("status:"):
            candidate = lbl.split(":", 1)[1].strip()
            for valid in valid_statuses:
                if candidate.lower() == valid.lower():
                    if gh_state == "closed" and valid not in ("Resolved", "Closed"):
                        return "Closed"
                    if gh_state == "open" and valid in ("Resolved", "Closed"):
                        return "Open"
                    return valid

    if gh_state == "closed":
        return current_status if current_status in ("Resolved", "Closed") else "Closed"
    if current_status in ("In Progress", "Testing", "Open"):
        return current_status
    return "Open"


def _parse_github_issue_payload(item: Dict[str, Any]) -> Dict[str, Any]:
    labels_raw = item.get("labels") or []
    labels = [
        lbl.get("name") if isinstance(lbl, dict) else str(lbl)
        for lbl in labels_raw
        if lbl
    ]
    assignee_obj = item.get("assignee") or (item.get("assignees")[0] if item.get("assignees") else None)
    assignee_login = assignee_obj.get("login") if isinstance(assignee_obj, dict) else None
    title = item.get("title") or f"GitHub Issue #{item.get('number')}"
    body = item.get("body") or ""

    return {
        "github_issue_number": item.get("number"),
        "title": title,
        "body": body,
        "description": strip_bugflow_metadata_from_body(body),
        "state": item.get("state", "open"),
        "labels": labels,
        "assignee": assignee_login,
        "github_issue_url": item.get("html_url"),
        "github_created_at": item.get("created_at"),
        "github_updated_at": item.get("updated_at"),
        "detected_bug_id": extract_bugflow_id_from_issue(title, body),
    }


def fetch_remote_github_issues_with_status(
    owner: str,
    repo: str,
    token: Optional[str] = None,
    state: str = "all",
    limit: int = 100,
) -> Dict[str, Any]:
    resolved_token = _resolve_service_token(token)
    url = f"https://api.github.com/repos/{owner}/{repo}/issues?state={state}&per_page={limit}"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(resolved_token))
            if resp.status_code == 200:
                issues = []
                for item in resp.json():
                    if "pull_request" in item:
                        continue
                    issues.append(_parse_github_issue_payload(item))
                return {"issues": issues, "error": None, "requires_auth": False, "rate_limited": False, "status_code": 200}
            err_info = _build_github_api_error(resp, owner, repo, resolved_token, "GitHub issues")
            return {"issues": [], **err_info}
    except Exception as e:
        return {"issues": [], "error": f"Unable to reach GitHub API: {e}", "requires_auth": False, "rate_limited": False, "status_code": 503}


def fetch_single_github_issue(
    owner: str,
    repo: str,
    issue_number: int,
    token: Optional[str] = None,
) -> Dict[str, Any]:
    resolved_token = _resolve_service_token(token)
    url = f"https://api.github.com/repos/{owner}/{repo}/issues/{issue_number}"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(resolved_token))
            if resp.status_code == 200:
                return {"issue": _parse_github_issue_payload(resp.json()), "error": None, "requires_auth": False, "rate_limited": False}
            err_info = _build_github_api_error(resp, owner, repo, resolved_token, f"GitHub issue #{issue_number}")
            return {"issue": None, **err_info}
    except Exception as e:
        return {"issue": None, "error": f"Unable to reach GitHub API: {e}", "requires_auth": False, "rate_limited": False}


def _send_github_issue_write(
    method: str,
    url: str,
    bug: Bug,
    extra_payload: Optional[Dict[str, Any]],
    owner: str,
    repo: str,
    token: Optional[str],
    result_key: str,
    success_statuses: Tuple[int, ...],
    resource: str,
) -> Dict[str, Any]:
    resolved_token = _resolve_service_token(token)
    if not resolved_token:
        return {
            result_key: False,
            "issue": None,
            "requires_auth": True,
            "rate_limited": False,
            "error": f"GitHub Personal Access Token (PAT) with 'repo' scope is required to {resource}.",
        }

    payload: Dict[str, Any] = {
        "title": build_github_issue_title(bug),
        "body": build_github_issue_body(bug),
        "labels": build_github_issue_labels(bug),
    }
    if extra_payload:
        payload.update(extra_payload)
    gh_assignee = getattr(bug, "assigned_to_github_username", None)
    if gh_assignee and str(gh_assignee).strip():
        payload["assignees"] = [str(gh_assignee).strip().lstrip("@")]

    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            sender = getattr(client, method)
            resp = sender(url, headers=get_github_headers(resolved_token), json=payload)
            if resp.status_code == 422 and "assignees" in payload:
                payload.pop("assignees", None)
                resp = sender(url, headers=get_github_headers(resolved_token), json=payload)
            if resp.status_code in success_statuses:
                return {
                    result_key: True,
                    "issue": _parse_github_issue_payload(resp.json()),
                    "error": None,
                    "requires_auth": False,
                    "rate_limited": False,
                }
            err_info = _build_github_api_error(resp, owner, repo, resolved_token, resource)
            return {result_key: False, "issue": None, **err_info}
    except Exception as e:
        return {
            result_key: False,
            "issue": None,
            "requires_auth": False,
            "rate_limited": False,
            "error": f"GitHub API error: {e}",
        }


def create_remote_github_issue(
    owner: str,
    repo: str,
    bug: Bug,
    token: Optional[str],
) -> Dict[str, Any]:
    return _send_github_issue_write(
        method="post",
        url=f"https://api.github.com/repos/{owner}/{repo}/issues",
        bug=bug,
        extra_payload=None,
        owner=owner,
        repo=repo,
        token=token,
        result_key="created",
        success_statuses=(200, 201),
        resource="create GitHub issue",
    )


def update_remote_github_issue(
    owner: str,
    repo: str,
    issue_number: int,
    bug: Bug,
    token: Optional[str],
) -> Dict[str, Any]:
    status_val = _enum_str(bug.status, "Open")
    gh_state, gh_reason = map_bugflow_status_to_github_state(status_val)
    extra: Dict[str, Any] = {"state": gh_state}
    if gh_state == "closed":
        extra["state_reason"] = gh_reason

    return _send_github_issue_write(
        method="patch",
        url=f"https://api.github.com/repos/{owner}/{repo}/issues/{issue_number}",
        bug=bug,
        extra_payload=extra,
        owner=owner,
        repo=repo,
        token=token,
        result_key="updated",
        success_statuses=(200,),
        resource=f"update GitHub issue #{issue_number}",
    )


def upsert_github_issue_sync_record(
    db: Session,
    bug: Optional[Bug],
    gh_issue: Dict[str, Any],
    sync_source: str = "bugflow",
) -> GitHubIssueSync:
    gh_num = gh_issue["github_issue_number"]
    record = (
        db.query(GitHubIssueSync)
        .filter(GitHubIssueSync.github_issue_number == gh_num)
        .first()
    )
    if not record and bug:
        record = (
            db.query(GitHubIssueSync)
            .filter(GitHubIssueSync.bug_id == bug.id)
            .first()
        )

    labels_str = json.dumps(gh_issue.get("labels") or [])
    gh_created = _parse_iso_dt(gh_issue.get("github_created_at"))
    gh_updated = _parse_iso_dt(gh_issue.get("github_updated_at"))

    if not record:
        record = GitHubIssueSync(
            bug_id=bug.id if bug else None,
            github_issue_number=gh_num,
            title=gh_issue.get("title") or f"GitHub Issue #{gh_num}",
            body=gh_issue.get("body") or "",
            state=gh_issue.get("state") or "open",
            labels_json=labels_str,
            assignee_login=gh_issue.get("assignee"),
            github_issue_url=gh_issue.get("github_issue_url") or "",
            github_created_at=gh_created,
            github_updated_at=gh_updated,
            sync_source=sync_source,
        )
        db.add(record)
    else:
        if bug:
            record.bug_id = bug.id
        record.github_issue_number = gh_num
        record.title = gh_issue.get("title") or record.title
        record.body = gh_issue.get("body") if gh_issue.get("body") is not None else record.body
        record.state = gh_issue.get("state") or record.state
        record.labels_json = labels_str
        record.assignee_login = gh_issue.get("assignee")
        record.github_issue_url = gh_issue.get("github_issue_url") or record.github_issue_url
        if gh_created:
            record.github_created_at = gh_created
        if gh_updated:
            record.github_updated_at = gh_updated
        record.last_synced_at = datetime.now(timezone.utc)
        record.sync_source = sync_source

    if bug:
        bug.github_issue_number = gh_num
        bug.github_issue_url = gh_issue.get("github_issue_url") or bug.github_issue_url
        bug.github_sync_status = "synced"
        bug.github_sync_message = f"Synchronized with GitHub Issue #{gh_num}"

    return record


def _record_bug_sync_failure(db: Session, bug: Bug, status_str: str, message: str) -> None:
    bug.github_sync_status = status_str
    bug.github_sync_message = message[:1000] if message else "GitHub synchronization failed"
    db.commit()


def _handle_issue_sync_error(
    db: Session,
    bug: Bug,
    res: Dict[str, Any],
    fallback_msg: str,
) -> Dict[str, Any]:
    st = (
        "rate_limited"
        if res.get("rate_limited")
        else ("auth_required" if res.get("requires_auth") else "failed")
    )
    err_msg = res.get("error") or fallback_msg
    _record_bug_sync_failure(db, bug, st, err_msg)
    return {
        "synced": False,
        "status": st,
        "requires_auth": res.get("requires_auth", False),
        "rate_limited": res.get("rate_limited", False),
        "message": err_msg,
    }


def sync_bug_to_github_issue(
    db: Session,
    bug: Bug,
    integration: Optional[GitHubIntegration],
    user_id: Optional[int] = None,
    existing_remote_issues: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Creates or updates a corresponding GitHub Issue for a BugFlow bug.
    Prevents duplicates by checking existing DB links and remote GitHub issue references.
    Persists sync status/error in PostgreSQL for UI visibility and manual retries.
    """
    if not integration or not integration.is_active:
        msg = "No active GitHub repository connected."
        _record_bug_sync_failure(db, bug, "not_connected", msg)
        return {"synced": False, "status": "not_connected", "message": msg}

    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    token = _resolve_service_token(integration.access_token)

    # Check local link first
    existing_sync = db.query(GitHubIssueSync).filter(GitHubIssueSync.bug_id == bug.id).first()
    linked_num = bug.github_issue_number or (existing_sync.github_issue_number if existing_sync else None)

    # If not locally linked, check remote issues to prevent duplicates
    if not linked_num:
        if existing_remote_issues is None:
            remote_list_res = fetch_remote_github_issues_with_status(owner, repo_clean, token, state="all", limit=100)
            if remote_list_res.get("error"):
                return _handle_issue_sync_error(db, bug, remote_list_res, "Failed to list GitHub Issues.")
            existing_remote_issues = remote_list_res.get("issues", [])

        for r_issue in existing_remote_issues:
            if r_issue.get("detected_bug_id") == bug.id:
                linked_num = r_issue["github_issue_number"]
                break

    if linked_num:
        upd_res = update_remote_github_issue(owner, repo_clean, linked_num, bug, token)
        if not upd_res.get("updated"):
            return _handle_issue_sync_error(db, bug, upd_res, "Failed to update GitHub Issue.")
        gh_issue = upd_res["issue"]
        upsert_github_issue_sync_record(db, bug, gh_issue, sync_source="bugflow")
        db.commit()
        return {
            "synced": True,
            "action": "updated",
            "status": "synced",
            "message": f"Synchronized with GitHub Issue #{gh_issue['github_issue_number']}",
            "github_issue_number": gh_issue["github_issue_number"],
            "github_issue_url": gh_issue["github_issue_url"],
            "issue": gh_issue,
        }

    # Create new GitHub issue
    create_res = create_remote_github_issue(owner, repo_clean, bug, token)
    if not create_res.get("created"):
        return _handle_issue_sync_error(db, bug, create_res, "Failed to create GitHub Issue.")

    gh_issue = create_res["issue"]
    upsert_github_issue_sync_record(db, bug, gh_issue, sync_source="bugflow")

    if user_id:
        db.add(
            BugActivity(
                bug_id=bug.id,
                user_id=user_id,
                action="GITHUB_ISSUE_CREATED",
                details=f"Automatically created GitHub Issue #{gh_issue['github_issue_number']}: {gh_issue['github_issue_url']}",
            )
        )
    db.add(
        GitHubActivity(
            activity_type="ISSUE_SYNC",
            developer=owner,
            description=f"Created GitHub Issue #{gh_issue['github_issue_number']} for BUG-{bug.id}: {bug.title[:70]}",
            status="Created",
            ref_url=gh_issue["github_issue_url"],
            activity_date=datetime.now(timezone.utc),
        )
    )
    db.commit()
    return {
        "synced": True,
        "action": "created",
        "status": "synced",
        "github_issue_number": gh_issue["github_issue_number"],
        "github_issue_url": gh_issue["github_issue_url"],
        "issue": gh_issue,
    }


def sync_all_bugs_with_github(
    db: Session,
    integration: GitHubIntegration,
    triggered_by: str = "Admin",
    user_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Synchronizes all existing BugFlow bugs with GitHub Issues (preventing duplicates),
    and pulls latest GitHub issue updates into PostgreSQL.
    """
    owner = integration.owner or "Santhosh739651"
    repo_clean = integration.repo_name.split("/")[-1]
    token = _resolve_service_token(integration.access_token)

    remote_res = fetch_remote_github_issues_with_status(owner, repo_clean, token, state="all", limit=100)
    if remote_res.get("error"):
        return {
            "status": "error",
            "created_count": 0,
            "updated_count": 0,
            "already_synced_count": 0,
            "imported_from_github_count": 0,
            "requires_auth": remote_res.get("requires_auth", False),
            "rate_limited": remote_res.get("rate_limited", False),
            "error": remote_res["error"],
            "message": remote_res["error"],
        }

    remote_issues = remote_res.get("issues", [])
    remote_by_bug_id = {
        r["detected_bug_id"]: r
        for r in remote_issues
        if r.get("detected_bug_id") is not None
    }
    remote_by_num = {r["github_issue_number"]: r for r in remote_issues}

    bugs = db.query(Bug).order_by(Bug.id.asc()).all()
    created_count = 0
    updated_count = 0
    already_synced_count = 0
    failed_messages = []

    for bug in bugs:
        # Check if bug is already linked via DB or matched on GitHub
        if not bug.github_issue_number and bug.id in remote_by_bug_id:
            matched = remote_by_bug_id[bug.id]
            upsert_github_issue_sync_record(db, bug, matched, sync_source="github")
            db.commit()
            already_synced_count += 1
            continue

        if bug.github_issue_number:
            # Refresh local cache from GitHub if present, or push update
            if bug.github_issue_number in remote_by_num:
                upsert_github_issue_sync_record(db, bug, remote_by_num[bug.github_issue_number], sync_source="github")
                db.commit()
                already_synced_count += 1
            else:
                res = sync_bug_to_github_issue(db, bug, integration, user_id=user_id, existing_remote_issues=remote_issues)
                if res.get("synced"):
                    updated_count += 1
                elif res.get("message"):
                    failed_messages.append(f"BUG-{bug.id}: {res['message']}")
        else:
            res = sync_bug_to_github_issue(db, bug, integration, user_id=user_id, existing_remote_issues=remote_issues)
            if res.get("synced"):
                if res.get("action") == "created":
                    created_count += 1
                else:
                    already_synced_count += 1
            elif res.get("message"):
                failed_messages.append(f"BUG-{bug.id}: {res['message']}")
                if res.get("requires_auth"):
                    break

    db.add(
        GitHubActivity(
            activity_type="ISSUE_SYNC",
            developer=triggered_by,
            description=f"Synchronized BugFlow issues with {integration.repo_name} ({created_count} created, {already_synced_count} linked)",
            status="Synchronized",
            ref_url=f"{integration.repo_url}/issues",
            activity_date=datetime.now(timezone.utc),
        )
    )
    db.commit()

    if failed_messages and created_count == 0 and already_synced_count == 0:
        return {
            "status": "error",
            "created_count": created_count,
            "updated_count": updated_count,
            "already_synced_count": already_synced_count,
            "requires_auth": True,
            "error": failed_messages[0],
            "message": failed_messages[0],
        }

    return {
        "status": "success" if not failed_messages else "warning",
        "created_count": created_count,
        "updated_count": updated_count,
        "already_synced_count": already_synced_count,
        "errors": failed_messages,
        "requires_auth": False,
        "message": (
            f"Synchronized BugFlow issues with GitHub: {created_count} created, "
            f"{already_synced_count} already linked, {updated_count} updated."
        ),
    }


def process_github_issue_webhook_event(
    db: Session,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Processes GitHub 'issues' webhook events (opened, edited, closed, reopened, labeled, assigned)
    with infinite-loop prevention via timestamp comparison and idempotent state checks.
    """
    issue_raw = payload.get("issue") or {}
    if not issue_raw or "pull_request" in issue_raw:
        return {"status": "ignored", "reason": "Not an issue event"}

    action = payload.get("action", "updated")
    parsed = _parse_github_issue_payload(issue_raw)
    gh_num = parsed["github_issue_number"]
    incoming_updated_dt = _parse_iso_dt(parsed.get("github_updated_at"))

    existing_sync = (
        db.query(GitHubIssueSync)
        .filter(GitHubIssueSync.github_issue_number == gh_num)
        .first()
    )

    # Loop Prevention 1: Exact same GitHub updated_at timestamp echoed from our own API write
    if (
        existing_sync
        and existing_sync.sync_source == "bugflow"
        and incoming_updated_dt
        and existing_sync.github_updated_at == incoming_updated_dt
    ):
        return {
            "status": "skipped",
            "reason": "Echo event prevented (matching github_updated_at)",
            "github_issue_number": gh_num,
        }

    # Resolve target BugFlow Bug
    bug: Optional[Bug] = None
    if existing_sync and existing_sync.bug_id:
        bug = db.query(Bug).filter(Bug.id == existing_sync.bug_id).first()
    if not bug:
        bug = db.query(Bug).filter(Bug.github_issue_number == gh_num).first()
    if not bug and parsed.get("detected_bug_id"):
        bug = db.query(Bug).filter(Bug.id == parsed["detected_bug_id"]).first()

    # If opened directly on GitHub with no matching BugFlow bug, create one in PostgreSQL
    if not bug and action in ("opened", "reopened", "edited"):
        priority_val = BugPriority.MEDIUM
        severity_val = "Medium"
        issue_type_val = "Bug"
        module_val = "General"
        for lbl in parsed.get("labels", []):
            low = lbl.lower()
            if low.startswith("priority:"):
                cand = lbl.split(":", 1)[1].strip()
                for p in BugPriority:
                    if p.value.lower() == cand.lower():
                        priority_val = p
            elif low.startswith("severity:"):
                severity_val = lbl.split(":", 1)[1].strip() or severity_val
            elif low.startswith("type:"):
                issue_type_val = lbl.split(":", 1)[1].strip() or issue_type_val
            elif low.startswith("module:"):
                module_val = lbl.split(":", 1)[1].strip() or module_val

        bug = Bug(
            title=strip_bugflow_prefix_from_title(parsed["title"])[:200],
            description=parsed["description"] or parsed["title"],
            priority=priority_val,
            status=BugStatus.CLOSED if parsed["state"] == "closed" else BugStatus.OPEN,
            issue_type=issue_type_val[:50],
            severity=severity_val[:20],
            affected_module=module_val[:100],
            github_issue_number=gh_num,
            github_issue_url=parsed["github_issue_url"],
        )
        db.add(bug)
        db.flush()
        upsert_github_issue_sync_record(db, bug, parsed, sync_source="github")
        db.add(
            GitHubActivity(
                activity_type="ISSUE_SYNC",
                developer=parsed.get("assignee") or "GitHub Webhook",
                description=f"Imported GitHub Issue #{gh_num} as BUG-{bug.id}: {bug.title[:70]}",
                status="Created",
                ref_url=parsed["github_issue_url"],
                activity_date=datetime.now(timezone.utc),
            )
        )
        db.commit()
        return {
            "status": "created_in_bugflow",
            "bug_id": bug.id,
            "github_issue_number": gh_num,
        }

    if not bug:
        return {"status": "ignored", "reason": "No matching BugFlow defect found", "github_issue_number": gh_num}

    # Loop Prevention 2: Idempotent state/field comparison
    current_status = _enum_str(bug.status, "Open")
    target_status = map_github_issue_to_bugflow_status(
        gh_state=parsed["state"],
        labels=parsed.get("labels", []),
        current_status=current_status,
    )
    clean_title = strip_bugflow_prefix_from_title(parsed["title"])[:200]
    clean_desc = parsed["description"] or bug.description

    changed = False
    change_notes = []

    if target_status != current_status:
        bug.status = target_status
        changed = True
        change_notes.append(f"status {current_status} -> {target_status}")

    if clean_title and clean_title != bug.title:
        bug.title = clean_title
        changed = True
        change_notes.append("title updated")

    if clean_desc and clean_desc != bug.description:
        bug.description = clean_desc
        changed = True
        change_notes.append("description updated")

    upsert_github_issue_sync_record(db, bug, parsed, sync_source="github")

    if changed:
        db.add(
            BugActivity(
                bug_id=bug.id,
                user_id=None,
                action="GITHUB_ISSUE_SYNC",
                details=f"Synchronized from GitHub Issue #{gh_num} ({action}): {', '.join(change_notes)}",
            )
        )
        db.add(
            GitHubActivity(
                activity_type="ISSUE_SYNC",
                developer=parsed.get("assignee") or "GitHub Webhook",
                description=f"Synced GitHub Issue #{gh_num} ({action}) -> BUG-{bug.id}: {', '.join(change_notes)}",
                status=target_status,
                ref_url=parsed["github_issue_url"],
                activity_date=datetime.now(timezone.utc),
            )
        )

    db.commit()
    return {
        "status": "updated" if changed else "synced_no_change",
        "bug_id": bug.id,
        "github_issue_number": gh_num,
        "changes": change_notes,
    }


def fetch_remote_branches_with_status(
    owner: str,
    repo: str,
    token: Optional[str] = None,
    limit: int = 100,
) -> Dict[str, Any]:
    """
    Fetches branches from the connected GitHub repository via GitHub REST API.
    """
    resolved_token = _resolve_service_token(token)
    url = f"https://api.github.com/repos/{owner}/{repo}/branches?per_page={limit}"
    try:
        with httpx.Client(timeout=8.0, follow_redirects=True) as client:
            resp = client.get(url, headers=get_github_headers(resolved_token))
            if resp.status_code == 200:
                branches = []
                for item in resp.json():
                    name = item.get("name")
                    if not name:
                        continue
                    commit_obj = item.get("commit") or {}
                    branches.append({
                        "name": name,
                        "sha": commit_obj.get("sha"),
                        "protected": bool(item.get("protected", False)),
                        "branch_url": f"https://github.com/{owner}/{repo}/tree/{name}",
                    })
                return {
                    "branches": branches,
                    "error": None,
                    "requires_auth": False,
                    "rate_limited": False,
                }
            err_info = _build_github_api_error(resp, owner, repo, resolved_token, "branches")
            return {"branches": [], **err_info}
    except Exception as exc:
        return {
            "branches": [],
            "error": f"Unable to reach GitHub API: {exc}",
            "requires_auth": False,
            "rate_limited": False,
        }
