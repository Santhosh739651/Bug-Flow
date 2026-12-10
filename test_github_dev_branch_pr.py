"""
End-to-end verification test suite for Requirements 1-8:
- Bug creation & synchronization (env-var GITHUB_TOKEN only, no secret leak)
- Developer GitHub username mapping + assigned developer GitHub identity on BugResponse
- Branch & Commit integration (GET /github/bugs/{id}/branches from commits, PRs, and GitHub branches)
- Pull Request linking by assigned developer + Open/Merged/Closed + merged PR webhook association
- CORS support for http://localhost:5174/
- Existing BugFlow Milestone 1-3 preservation
"""

import hashlib
import hmac
import json
import os
import re
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from fastapi.testclient import TestClient

import app.github_service as gs
from app.database import SessionLocal
from app.main import app, create_access_token
from app.models import (
    Bug,
    BugActivity,
    GitHubActivity,
    GitHubCommit,
    GitHubIntegration,
    GitHubIssueSync,
    GitHubPullRequest,
    GitHubWebhookEvent,
    User,
    UserRole,
)


class MockGitHubServer:
    def __init__(self):
        self.next_issue = 9501
        self.issues = {}
        self.issue_post_payloads = []
        self.branches = [
            {"name": "main", "commit": {"sha": "abc1111111111111111111111111111111111111"}, "protected": True},
        ]


class FakeHTTPResp:
    def __init__(self, status_code, data):
        self.status_code = status_code
        self._data = data
        self.text = str(data)
        self.headers = {}

    def json(self):
        return self._data


@contextmanager
def mock_github_api(mock_srv: MockGitHubServer):
    orig_client = gs.httpx.Client

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            return False

        def get(self, url, headers=None):
            if "/branches" in url:
                return FakeHTTPResp(200, mock_srv.branches)
            m = re.search(r"/issues/(\d+)$", url.split("?")[0])
            if m:
                num = int(m.group(1))
                if num in mock_srv.issues:
                    return FakeHTTPResp(200, mock_srv.issues[num])
                return FakeHTTPResp(404, {"message": "Not Found"})
            if "/issues" in url:
                return FakeHTTPResp(200, list(mock_srv.issues.values()))
            return FakeHTTPResp(200, {"name": "Bug-Flow", "full_name": "Santhosh739651/Bug-Flow", "default_branch": "main", "html_url": "https://github.com/Santhosh739651/Bug-Flow"})

        def post(self, url, headers=None, json=None):
            if url.endswith("/issues"):
                num = mock_srv.next_issue
                mock_srv.next_issue += 1
                mock_srv.issue_post_payloads.append(json or {})
                now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                assignees = json.get("assignees") or []
                created = {
                    "number": num,
                    "title": json["title"],
                    "body": json.get("body", ""),
                    "state": "open",
                    "labels": [{"name": lbl} for lbl in json.get("labels", [])],
                    "assignee": {"login": assignees[0]} if assignees else None,
                    "html_url": f"https://github.com/Santhosh739651/Bug-Flow/issues/{num}",
                    "created_at": now,
                    "updated_at": now,
                }
                mock_srv.issues[num] = created
                return FakeHTTPResp(201, created)
            return FakeHTTPResp(404, {"message": "Not Found"})

        def patch(self, url, headers=None, json=None):
            m = re.search(r"/issues/(\d+)$", url)
            if m:
                num = int(m.group(1))
                if num in mock_srv.issues:
                    item = mock_srv.issues[num]
                    item.update({k: v for k, v in (json or {}).items() if k != "labels"})
                    if "labels" in (json or {}):
                        item["labels"] = [{"name": lbl} for lbl in json["labels"]]
                    item["updated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                    return FakeHTTPResp(200, item)
            return FakeHTTPResp(404, {"message": "Not Found"})

    gs.httpx.Client = FakeClient
    try:
        yield
    finally:
        gs.httpx.Client = orig_client


def run_tests():
    db = SessionLocal()
    client = TestClient(app)

    admin = db.query(User).filter(User.role == UserRole.ADMIN).order_by(User.id.asc()).first()
    devs = db.query(User).filter(User.role == UserRole.DEVELOPER).order_by(User.id.asc()).all()
    assert admin and len(devs) >= 2, "Expected Admin and at least 2 Developers"
    dev1, dev2 = devs[0], devs[1]

    admin_headers = {"Authorization": f"Bearer {create_access_token({'sub': admin.username})}"}
    dev1_headers = {"Authorization": f"Bearer {create_access_token({'sub': dev1.username})}"}
    dev2_headers = {"Authorization": f"Bearer {create_access_token({'sub': dev2.username})}"}

    orig_env_token = os.environ.get("GITHUB_TOKEN")
    orig_dev1_gh = dev1.github_username
    integration = db.query(GitHubIntegration).first()
    orig_db_token = integration.access_token if integration else None

    created_bug_ids = []
    created_pr_ids = []
    created_delivery_ids = []

    try:
        # 1. CORS check for http://localhost:5174/
        preflight = client.options(
            "/bugs",
            headers={
                "Origin": "http://localhost:5174",
                "Access-Control-Request-Method": "GET",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "http://localhost:5174"
        print("[PASS] 1. CORS configured cleanly for http://localhost:5174/")

        # 2. Developer GitHub username mapping + RBAC
        r_map_list = client.get("/github/developers/mapping", headers=admin_headers)
        assert r_map_list.status_code == 200 and any(d["id"] == dev1.id for d in r_map_list.json())

        # Unauthorized dev2 trying to map dev1 -> 403
        assert client.put(
            f"/github/developers/{dev1.id}/mapping",
            headers=dev2_headers,
            json={"github_username": "hacker"},
        ).status_code == 403

        # Dev1 self-maps cleanly (leading '@' stripped)
        r_map_set = client.put(
            f"/github/developers/{dev1.id}/mapping",
            headers=dev1_headers,
            json={"github_username": "@Santhosh739651"},
        )
        assert r_map_set.status_code == 200
        assert r_map_set.json()["github_username"] == "Santhosh739651"
        print("[PASS] 2. Developer GitHub username mapping & RBAC verified")

        # 3. Backend env-var GITHUB_TOKEN security (no token in DB or API response)
        os.environ["GITHUB_TOKEN"] = "ghp_env_only_secret_test_12345"
        if integration:
            integration.access_token = None
            db.commit()

        r_status = client.get("/github/connection/status", headers=admin_headers)
        assert r_status.status_code == 200
        assert r_status.json()["has_token"] is True
        assert "ghp_env_only_secret_test_12345" not in r_status.text
        print("[PASS] 3. Backend GITHUB_TOKEN env var resolved securely without exposing tokens")

        mock_srv = MockGitHubServer()
        with mock_github_api(mock_srv):
            # 4. Bug creation, assignment (developer GitHub identity), commit, branch, & PR linking
            r_bug = client.post(
                "/bugs",
                headers=admin_headers,
                json={
                    "title": "Dev Branch & PR Test Defect",
                    "description": "End-to-end developer mapping, branch, commit, and PR test",
                    "priority": "High",
                    "issue_type": "Bug",
                    "severity": "High",
                    "affected_module": "GitHub Integration",
                },
            )
            assert r_bug.status_code == 201, r_bug.text
            bug_id = r_bug.json()["id"]
            created_bug_ids.append(bug_id)

            # Assign to mapped developer dev1 -> pushes GitHub assignee on sync
            r_assign = client.put(
                f"/bugs/{bug_id}/assign",
                headers=admin_headers,
                json={"assigned_to": dev1.id},
            )
            assert r_assign.status_code == 200
            assert r_assign.json()["assigned_to_github_username"] == "Santhosh739651"

            # Add matching remote branch for branch detection
            mock_srv.branches.append({
                "name": f"fix/bug-{bug_id}-oauth",
                "commit": {"sha": "deadbeef1234567890abcdef1234567890abcdef"},
                "protected": False,
            })

            # Developer commits against assigned bug
            sha = uuid.uuid4().hex[:12] + "0" * 28
            r_commit = client.post(
                f"/github/bugs/{bug_id}/commits",
                headers=dev1_headers,
                json={
                    "commit_hash": sha,
                    "commit_message": f"Fix issue #{bug_id} handler",
                    "author_name": dev1.username,
                    "branch": f"fix/bug-{bug_id}-oauth",
                },
            )
            assert r_commit.status_code == 201, r_commit.text

            # Developer links Open PR to assigned bug
            pr_num = 8801
            r_pr = client.post(
                f"/github/bugs/{bug_id}/pull-requests",
                headers=dev1_headers,
                json={
                    "pr_number": pr_num,
                    "pr_title": f"Fix BUG-{bug_id} oauth callback",
                    "pr_state": "open",
                    "author_name": "Santhosh739651",
                    "source_branch": f"fix/bug-{bug_id}-oauth",
                    "target_branch": "main",
                },
            )
            assert r_pr.status_code == 201, r_pr.text
            created_pr_ids.append(r_pr.json()["id"])

            # Verify associated branches endpoint aggregates commits, PRs, and GitHub branches
            r_branches = client.get(f"/github/bugs/{bug_id}/branches", headers=dev1_headers)
            assert r_branches.status_code == 200
            branch_names = [b["name"] for b in r_branches.json()["branches"]]
            assert f"fix/bug-{bug_id}-oauth" in branch_names
            assert "main" in branch_names
            print(f"[PASS] 4. Developer identity, branch association ({branch_names}), commit & Open PR verified")

            # 5. Merged PR webhook associates merged state + updates existing PR
            deliv_id = f"pr-merge-{uuid.uuid4().hex[:8]}"
            created_delivery_ids.append(deliv_id)
            wh_payload = {
                "action": "closed",
                "pull_request": {
                    "number": pr_num,
                    "title": f"Fix BUG-{bug_id} oauth callback",
                    "body": f"Resolves #{bug_id}",
                    "state": "closed",
                    "merged": True,
                    "user": {"login": "Santhosh739651"},
                    "html_url": f"https://github.com/Santhosh739651/Bug-Flow/pull/{pr_num}",
                    "head": {"ref": f"fix/bug-{bug_id}-oauth"},
                    "base": {"ref": "main"},
                },
            }
            wh_bytes = json.dumps(wh_payload).encode("utf-8")
            wh_headers = {
                "X-GitHub-Event": "pull_request",
                "X-GitHub-Delivery": deliv_id,
                "Content-Type": "application/json",
            }
            secret = (integration.webhook_secret if integration else None) or os.getenv("GITHUB_WEBHOOK_SECRET")
            if secret:
                wh_headers["X-Hub-Signature-256"] = "sha256=" + hmac.new(
                    secret.encode("utf-8"), wh_bytes, hashlib.sha256
                ).hexdigest()

            r_wh = client.post("/github/webhook", headers=wh_headers, content=wh_bytes)
            assert r_wh.status_code == 200 and r_wh.json()["status"] == "processed", r_wh.text

            r_prs_bug = client.get(f"/github/bugs/{bug_id}/pull-requests", headers=dev1_headers)
            assert r_prs_bug.status_code == 200
            pr_obj = next(p for p in r_prs_bug.json() if p["pr_number"] == pr_num)
            assert pr_obj["state"] == "merged" and pr_obj["merged_at"] is not None
            print("[PASS] 5. Merged PR webhook associated & marked state=merged cleanly")

        # 6. Existing BugFlow features intact
        for ep in ["/bugs/", "/sprints/", "/analytics/project"]:
            assert client.get(ep, headers=admin_headers).status_code == 200
        print("[PASS] 6. All existing BugFlow endpoints remain functional")

    finally:
        db.rollback()
        if orig_env_token is None:
            os.environ.pop("GITHUB_TOKEN", None)
        else:
            os.environ["GITHUB_TOKEN"] = orig_env_token

        u1 = db.query(User).filter(User.id == dev1.id).first()
        if u1:
            u1.github_username = orig_dev1_gh

        for pid in created_pr_ids:
            db.query(GitHubPullRequest).filter(GitHubPullRequest.id == pid).delete()
        for bid in created_bug_ids:
            db.query(GitHubIssueSync).filter(GitHubIssueSync.bug_id == bid).delete()
            b = db.query(Bug).filter(Bug.id == bid).first()
            if b:
                db.delete(b)
        for did in created_delivery_ids:
            db.query(GitHubWebhookEvent).filter(GitHubWebhookEvent.delivery_id == did).delete()

        integ = db.query(GitHubIntegration).first()
        if integ:
            integ.access_token = orig_db_token

        db.commit()
        db.close()

    print("\nALL DEVELOPER, BRANCH, COMMIT, PR, WEBHOOK & SECURITY TESTS PASSED!")


if __name__ == "__main__":
    run_tests()
