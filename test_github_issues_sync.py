"""
End-to-end verification test suite for BugFlow <-> GitHub Issues Two-Way Synchronization.
Tests:
1. Repository configuration sanity (Santhosh739651/Bug-Flow) & Milestone 1-3 preservation.
2. Graceful unauthenticated POST /bugs & GET /github/issues behavior without leaking tokens.
3. Automatic GitHub Issue creation on POST /bugs (with mocked GitHub REST API).
4. Bulk sync of existing BugFlow bugs (POST /github/issues/sync) + duplicate prevention.
5. Two-way status synchronization:
   - BugFlow PUT /bugs/{id}/status -> GitHub PATCH
   - GitHub issues webhook -> BugFlow status update
   - Infinite loop prevention (timestamp echo + idempotent checks)
   - Incoming new GitHub issue via webhook -> creates BugFlow bug
6. Clean restoration of original PostgreSQL state after test completion.
"""

import re
from contextlib import contextmanager
from datetime import datetime, timezone
from fastapi.testclient import TestClient

import app.github_service as gs
from app.database import Base, SessionLocal, engine
from app.main import app, create_access_token, password_hash
from app.models import (
    Bug,
    BugActivity,
    GitHubActivity,
    GitHubIntegration,
    GitHubIssueSync,
    User,
    UserRole,
)


class FakeGitHubStore:
    def __init__(self):
        self.next_num = 9001
        self.issues = {}  # issue_number -> github api issue dict
        self.patch_calls = []
        self.post_calls = []

    def create_issue(self, payload):
        num = self.next_num
        self.next_num += 1
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        item = {
            "number": num,
            "title": payload["title"],
            "body": payload.get("body", ""),
            "state": "open",
            "labels": [{"name": lbl} for lbl in payload.get("labels", [])],
            "assignee": {"login": "Santhosh739651"},
            "html_url": f"https://github.com/Santhosh739651/Bug-Flow/issues/{num}",
            "created_at": now,
            "updated_at": now,
        }
        self.issues[num] = item
        self.post_calls.append(payload)
        return item

    def patch_issue(self, num, payload):
        item = self.issues[num]
        if "title" in payload:
            item["title"] = payload["title"]
        if "body" in payload:
            item["body"] = payload["body"]
        if "state" in payload:
            item["state"] = payload["state"]
        if "labels" in payload:
            item["labels"] = [{"name": lbl} for lbl in payload["labels"]]
        item["updated_at"] = "2026-12-03T13:15:00Z"
        self.patch_calls.append((num, payload))
        return item


class FakeResponse:
    def __init__(self, status_code, data, headers=None):
        self.status_code = status_code
        self._data = data
        self.text = str(data)
        self.headers = headers or {}

    def json(self):
        return self._data


@contextmanager
def mock_github_http(store: FakeGitHubStore):
    orig_client_cls = gs.httpx.Client

    class MockHttpxClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            return False

        def get(self, url, headers=None):
            if getattr(store, "force_rate_limit", False):
                return FakeResponse(
                    429,
                    {"message": "API rate limit exceeded"},
                    headers={"Retry-After": "45", "X-RateLimit-Remaining": "0"},
                )
            m = re.search(r"/issues/(\d+)$", url.split("?")[0])
            if m:
                num = int(m.group(1))
                if num in store.issues:
                    return FakeResponse(200, store.issues[num])
                return FakeResponse(404, {"message": "Not Found"})
            if "/issues" in url:
                return FakeResponse(200, list(store.issues.values()))
            return FakeResponse(404, {"message": "Not Found"})

        def post(self, url, headers=None, json=None):
            if getattr(store, "force_rate_limit", False):
                return FakeResponse(
                    429,
                    {"message": "API rate limit exceeded"},
                    headers={"Retry-After": "45", "X-RateLimit-Remaining": "0"},
                )
            if url.endswith("/issues"):
                created = store.create_issue(json or {})
                return FakeResponse(201, created)
            return FakeResponse(404, {"message": "Not Found"})

        def patch(self, url, headers=None, json=None):
            if getattr(store, "force_rate_limit", False):
                return FakeResponse(
                    429,
                    {"message": "API rate limit exceeded"},
                    headers={"Retry-After": "45", "X-RateLimit-Remaining": "0"},
                )
            m = re.search(r"/issues/(\d+)$", url)
            if m:
                num = int(m.group(1))
                if num in store.issues:
                    updated = store.patch_issue(num, json or {})
                    return FakeResponse(200, updated)
            return FakeResponse(404, {"message": "Not Found"})

    gs.httpx.Client = MockHttpxClient
    try:
        yield
    finally:
        gs.httpx.Client = orig_client_cls


def run_tests():
    # Ensure database schema is initialized before running against a fresh CI database
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    client = TestClient(app)

    created_temp_integration_id = None
    created_temp_user_ids = []

    integration = (
        db.query(GitHubIntegration)
        .filter(GitHubIntegration.is_active == True)
        .first()
        or db.query(GitHubIntegration).first()
    )
    if integration is None:
        integration = GitHubIntegration(
            repo_name="Santhosh739651/Bug-Flow",
            repo_url="https://github.com/Santhosh739651/Bug-Flow",
            owner="Santhosh739651",
            default_branch="main",
            access_token=None,
            webhook_secret=None,
            is_active=True,
        )
        db.add(integration)
        db.commit()
        db.refresh(integration)
        created_temp_integration_id = integration.id

    assert integration is not None and integration.is_active, "Expected active GitHubIntegration record"
    assert integration.repo_name == "Santhosh739651/Bug-Flow", f"Unexpected repo: {integration.repo_name}"

    # Snapshot existing DB state to restore cleanly at end
    orig_token = integration.access_token
    orig_webhook_secret = integration.webhook_secret
    orig_last_synced = integration.last_synced_at
    orig_bugs_snapshot = {
        b.id: (b.github_issue_number, b.github_issue_url, b.status, b.github_sync_status, b.github_sync_message)
        for b in db.query(Bug).all()
    }
    orig_sync_nums = {r.github_issue_number for r in db.query(GitHubIssueSync).all()}
    orig_gh_act_ids = {a.id for a in db.query(GitHubActivity).all()}

    admin = (
        db.query(User)
        .filter(User.role == UserRole.ADMIN)
        .order_by(User.id.asc())
        .first()
    )
    if admin is None:
        admin = User(
            username="ci_sync_admin",
            email="ci_sync_admin@bugflow.com",
            hashed_password=password_hash.hash("CiSyncTestPass123!"),
            role=UserRole.ADMIN,
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)
        created_temp_user_ids.append(admin.id)

    assert admin is not None, "Expected an Admin user in PostgreSQL"
    auth_headers = {"Authorization": f"Bearer {create_access_token({'sub': admin.username})}"}

    created_bug_ids = []
    try:
        # 1. Milestone 1-3 + CI/CD endpoint preservation checks
        for ep in ["/bugs/", "/sprints/", "/analytics/project", "/cicd/repository"]:
            r = client.get(ep, headers=auth_headers)
            assert r.status_code == 200, f"Existing endpoint {ep} failed: {r.status_code} {r.text}"
        print("[PASS] 1. Milestone 1-3 & CI/CD endpoints return HTTP 200")

        # 2. Graceful unauthenticated behavior when PAT is missing
        integration.access_token = None
        db.commit()

        res_no_pat = client.post(
            "/bugs",
            headers=auth_headers,
            json={
                "title": "Temp Test Bug Without PAT",
                "description": "Verify bug creation does not fail if GitHub PAT is absent",
                "priority": "High",
                "issue_type": "Bug",
                "severity": "Major",
                "affected_module": "Authentication",
            },
        )
        assert res_no_pat.status_code == 201, f"Expected 201, got {res_no_pat.status_code}: {res_no_pat.text}"
        no_pat_bug = res_no_pat.json()
        created_bug_ids.append(no_pat_bug["id"])
        assert no_pat_bug["github_sync_status"] in ("auth_required", "rate_limited", "requires_auth", "error", None), no_pat_bug

        res_issues_no_pat = client.get("/github/issues?refresh=true", headers=auth_headers)
        assert res_issues_no_pat.status_code == 200
        assert "access_token" not in res_issues_no_pat.text
        print("[PASS] 2. Missing PAT handled gracefully without exposing secrets")

        # 3. Mock GitHub REST API with valid test PAT (stored strictly server-side)
        db.expire_all()
        store = FakeGitHubStore()
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        for _b in db.query(Bug).all():
            if _b.github_issue_number is not None and _b.github_issue_number not in store.issues:
                st_str = _b.status.value if hasattr(_b.status, "value") else str(_b.status)
                store.issues[_b.github_issue_number] = {
                    "number": _b.github_issue_number,
                    "title": f"BUG-{_b.id}: {_b.title}",
                    "body": "",
                    "state": "closed" if st_str in ("Resolved", "Closed") else "open",
                    "labels": [],
                    "assignee": {"login": "Santhosh739651"},
                    "html_url": _b.github_issue_url or f"https://github.com/Santhosh739651/Bug-Flow/issues/{_b.github_issue_number}",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }
        for _sync in db.query(GitHubIssueSync).all():
            if _sync.github_issue_number not in store.issues:
                store.issues[_sync.github_issue_number] = {
                    "number": _sync.github_issue_number,
                    "title": _sync.title or "Synced GitHub Issue",
                    "body": _sync.body or "",
                    "state": _sync.state or "open",
                    "labels": [],
                    "assignee": {"login": _sync.assignee_login or "Santhosh739651"},
                    "html_url": _sync.github_issue_url or f"https://github.com/Santhosh739651/Bug-Flow/issues/{_sync.github_issue_number}",
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }
        integration.access_token = "ghp_test_sync_secret_987654"
        integration.webhook_secret = None  # allow direct JSON webhook test
        db.commit()

        with mock_github_http(store):
            # 3a. Automatic GitHub Issue creation on POST /bugs
            res_create = client.post(
                "/bugs",
                headers=auth_headers,
                json={
                    "title": "Auto Sync Login Crash Defect",
                    "description": "Submitting empty password crashes session validator",
                    "priority": "Critical",
                    "issue_type": "Bug",
                    "severity": "Critical",
                    "affected_module": "Security",
                },
            )
            assert res_create.status_code == 201, res_create.text
            bug_data = res_create.json()
            new_bug_id = bug_data["id"]
            created_bug_ids.append(new_bug_id)

            assert bug_data["github_issue_number"] == 9001, f"Expected #9001, got {bug_data}"
            assert bug_data["github_issue_url"] == "https://github.com/Santhosh739651/Bug-Flow/issues/9001"
            assert bug_data["github_sync_status"] == "synced"

            last_payload = store.post_calls[-1]
            assert f"BUG-{new_bug_id}" in last_payload["title"]
            assert f"BugFlow ID:** #{new_bug_id} (BUG-{new_bug_id})" in last_payload["body"]
            assert "priority:Critical" in last_payload["labels"]
            assert "severity:Critical" in last_payload["labels"]
            assert "type:Bug" in last_payload["labels"]
            assert "module:Security" in last_payload["labels"]
            print(f"[PASS] 3. Automatic GitHub Issue #{bug_data['github_issue_number']} created for BUG-{new_bug_id}")

            # 3b. Existing BugFlow bugs synchronization & duplicate prevention
            db.expire_all()
            synced_bug_ids = {
                row[0]
                for row in db.query(GitHubIssueSync.bug_id).filter(GitHubIssueSync.bug_id.isnot(None)).all()
            }
            has_unsynced_bug = any(
                b.github_issue_number is None and b.id not in synced_bug_ids
                for b in db.query(Bug).all()
            )
            if not has_unsynced_bug:
                legacy_bug = Bug(
                    title="Pre-existing Unsynced CI Defect",
                    description="Simulates a BugFlow issue created before GitHub PAT was connected.",
                    priority="High",
                    issue_type="Bug",
                    severity="Medium",
                    affected_module="Backend",
                )
                db.add(legacy_bug)
                db.commit()
                db.refresh(legacy_bug)
                created_bug_ids.append(legacy_bug.id)

            res_sync_all_1 = client.post("/github/issues/sync", headers=auth_headers)
            assert res_sync_all_1.status_code == 200, res_sync_all_1.text
            sync_summary_1 = res_sync_all_1.json()
            assert sync_summary_1["status"] == "success", sync_summary_1
            total_bugs_now = db.query(Bug).count()
            assert sync_summary_1["created_count"] >= 1
            assert sync_summary_1["created_count"] + sync_summary_1["already_synced_count"] + sync_summary_1["updated_count"] == total_bugs_now

            post_count_after_first = len(store.post_calls)
            res_sync_all_2 = client.post("/github/issues/sync", headers=auth_headers)
            assert res_sync_all_2.status_code == 200
            sync_summary_2 = res_sync_all_2.json()
            assert sync_summary_2["created_count"] == 0, f"Duplicate issue created on 2nd sync! {sync_summary_2}"
            assert len(store.post_calls) == post_count_after_first
            print(
                f"[PASS] 4. Existing issues synchronized ({sync_summary_1['created_count']} created) "
                f"& 0 duplicates on re-sync"
            )

            # 3c. GET /github/issues & GET /github/bugs/{id}/issue metadata fields
            res_list = client.get("/github/issues", headers=auth_headers)
            assert res_list.status_code == 200
            issues_list = res_list.json()["issues"]
            assert len(issues_list) > 0
            sample = next(i for i in issues_list if i["github_issue_number"] == 9001)
            for req_key in [
                "github_issue_number",
                "title",
                "description",
                "state",
                "labels",
                "assignee",
                "github_created_at",
                "github_updated_at",
                "github_issue_url",
                "bug_id",
            ]:
                assert req_key in sample, f"Missing {req_key} in /github/issues item"

            res_single = client.get(f"/github/bugs/{new_bug_id}/issue", headers=auth_headers)
            assert res_single.status_code == 200
            assert res_single.json()["linked"] is True
            assert res_single.json()["issue"]["github_issue_number"] == 9001
            print("[PASS] 5. GitHub Issue info endpoints return all required metadata fields")

            # 3d. Two-way Sync: BugFlow status update -> GitHub Issue PATCH
            res_status = client.put(
                f"/bugs/{new_bug_id}/status",
                headers=auth_headers,
                params={"new_status": "In Progress"},
            )
            assert res_status.status_code == 200, res_status.text
            assert any(
                num == 9001 and "status:In Progress" in payload.get("labels", [])
                for num, payload in store.patch_calls
            ), f"Expected PATCH for #9001 with status:In Progress, got {store.patch_calls}"
            print("[PASS] 6. BugFlow status update pushed status:In Progress to GitHub Issue #9001")

            # 3e. Loop Prevention: Echo webhook with exact same bugflow updated_at timestamp
            db.expire_all()
            sync_rec = db.query(GitHubIssueSync).filter(GitHubIssueSync.github_issue_number == 9001).first()
            echo_updated_iso = sync_rec.github_updated_at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            res_echo = client.post(
                "/github/webhook",
                headers={"X-GitHub-Event": "issues"},
                json={
                    "action": "edited",
                    "issue": {
                        "number": 9001,
                        "title": store.issues[9001]["title"],
                        "body": store.issues[9001]["body"],
                        "state": "open",
                        "labels": store.issues[9001]["labels"],
                        "assignee": {"login": "Santhosh739651"},
                        "html_url": store.issues[9001]["html_url"],
                        "created_at": store.issues[9001]["created_at"],
                        "updated_at": echo_updated_iso,
                    },
                },
            )
            assert res_echo.status_code == 200, res_echo.text
            assert res_echo.json()["linked_events"][0]["status"] == "skipped", res_echo.json()
            print("[PASS] 7. Webhook echo event skipped cleanly (infinite loop prevented)")

            # 3f. Two-way Sync: GitHub webhook closes issue -> BugFlow status updates to Closed
            res_wh_close = client.post(
                "/github/webhook",
                headers={"X-GitHub-Event": "issues"},
                json={
                    "action": "closed",
                    "issue": {
                        "number": 9001,
                        "title": store.issues[9001]["title"],
                        "body": store.issues[9001]["body"],
                        "state": "closed",
                        "labels": [{"name": "priority:Critical"}, {"name": "status:Closed"}],
                        "assignee": {"login": "Santhosh739651"},
                        "html_url": store.issues[9001]["html_url"],
                        "created_at": store.issues[9001]["created_at"],
                        "updated_at": "2026-12-03T13:30:00Z",
                    },
                },
            )
            assert res_wh_close.status_code == 200, res_wh_close.text
            assert res_wh_close.json()["linked_events"][0]["status"] == "updated"

            res_bug_check = client.get(f"/bugs/{new_bug_id}", headers=auth_headers)
            assert res_bug_check.json()["status"] == "Closed", res_bug_check.json()

            # Re-sending exact same webhook -> synced_no_change
            res_wh_idem = client.post(
                "/github/webhook",
                headers={"X-GitHub-Event": "issues"},
                json={
                    "action": "closed",
                    "issue": {
                        "number": 9001,
                        "title": store.issues[9001]["title"],
                        "body": store.issues[9001]["body"],
                        "state": "closed",
                        "labels": [{"name": "priority:Critical"}, {"name": "status:Closed"}],
                        "assignee": {"login": "Santhosh739651"},
                        "html_url": store.issues[9001]["html_url"],
                        "created_at": store.issues[9001]["created_at"],
                        "updated_at": "2026-12-03T13:35:00Z",
                    },
                },
            )
            assert res_wh_idem.json()["linked_events"][0]["status"] == "synced_no_change"
            print("[PASS] 8. GitHub webhook closed issue synced back to BugFlow & idempotent on replay")

            # 3g. Issue opened directly on GitHub via webhook -> imported into BugFlow PostgreSQL
            res_wh_new = client.post(
                "/github/webhook",
                headers={"X-GitHub-Event": "issues"},
                json={
                    "action": "opened",
                    "issue": {
                        "number": 9999,
                        "title": "External GitHub Issue Webhook Import",
                        "body": "Opened directly on GitHub UI",
                        "state": "open",
                        "labels": [{"name": "priority:High"}, {"name": "severity:Major"}, {"name": "module:UI"}],
                        "assignee": {"login": "Santhosh739651"},
                        "html_url": "https://github.com/Santhosh739651/Bug-Flow/issues/9999",
                        "created_at": "2026-12-03T13:40:00Z",
                        "updated_at": "2026-12-03T13:40:00Z",
                    },
                },
            )
            assert res_wh_new.status_code == 200, res_wh_new.text
            wh_new_ev = res_wh_new.json()["linked_events"][0]
            assert wh_new_ev["status"] == "created_in_bugflow", wh_new_ev
            created_bug_ids.append(wh_new_ev["bug_id"])
            print(f"[PASS] 9. Direct GitHub Issue #9999 imported into BugFlow as BUG-{wh_new_ev['bug_id']}")

            # 3h. Rate-limit error handling, persistent sync status, RBAC & authorized manual retry
            store.force_rate_limit = True
            res_rl = client.post(
                "/bugs",
                headers=auth_headers,
                json={
                    "title": "Rate Limit Retry Bug",
                    "description": "Triggers simulated GitHub 429 rate limit on create",
                    "priority": "High",
                    "issue_type": "Bug",
                    "severity": "High",
                    "affected_module": "API / Backend",
                },
            )
            assert res_rl.status_code == 201, res_rl.text
            rl_bug = res_rl.json()
            rl_bug_id = rl_bug["id"]
            created_bug_ids.append(rl_bug_id)
            assert rl_bug["github_sync_status"] == "rate_limited", rl_bug
            assert "Retry after 45s" in (rl_bug["github_sync_message"] or ""), rl_bug

            # Reload bug via GET to confirm sync status is persisted in PostgreSQL
            res_rl_get = client.get(f"/bugs/{rl_bug_id}", headers=auth_headers)
            assert res_rl_get.json()["github_sync_status"] == "rate_limited"

            # Verify RBAC: Tester & unassigned Developer receive 403 on manual retry
            tester = db.query(User).filter(User.role == UserRole.TESTER).first()
            if tester is None:
                tester = User(
                    username="ci_sync_tester",
                    email="ci_sync_tester@bugflow.com",
                    hashed_password=password_hash.hash("CiSyncTestPass123!"),
                    role=UserRole.TESTER,
                )
                db.add(tester)
                db.commit()
                db.refresh(tester)
                created_temp_user_ids.append(tester.id)

            unassigned_dev = db.query(User).filter(User.role == UserRole.DEVELOPER).first()
            if unassigned_dev is None:
                unassigned_dev = User(
                    username="ci_sync_dev",
                    email="ci_sync_dev@bugflow.com",
                    hashed_password=password_hash.hash("CiSyncTestPass123!"),
                    role=UserRole.DEVELOPER,
                )
                db.add(unassigned_dev)
                db.commit()
                db.refresh(unassigned_dev)
                created_temp_user_ids.append(unassigned_dev.id)

            tester_h = {"Authorization": f"Bearer {create_access_token({'sub': tester.username})}"}
            assert client.post(f"/github/bugs/{rl_bug_id}/issue/retry", headers=tester_h).status_code == 403
            assert client.post("/github/issues/sync", headers=tester_h).status_code == 403
            dev_h = {"Authorization": f"Bearer {create_access_token({'sub': unassigned_dev.username})}"}
            assert client.post(f"/github/bugs/{rl_bug_id}/issue/retry", headers=dev_h).status_code == 403

            # Clear rate limit and retry cleanly as authorized Admin
            store.force_rate_limit = False
            res_retry = client.post(f"/github/bugs/{rl_bug_id}/issue/retry", headers=auth_headers)
            assert res_retry.status_code == 200, res_retry.text
            retry_data = res_retry.json()
            assert retry_data["synced"] is True and retry_data["status"] == "synced", retry_data
            assert retry_data["github_issue_number"] is not None
            assert client.get(f"/bugs/{rl_bug_id}", headers=auth_headers).json()["github_sync_status"] == "synced"
            print("[PASS] 10. Rate limit persisted (rate_limited), RBAC (403), and manual retry -> synced verified")

    finally:
        # Cleanly restore original PostgreSQL data
        db.rollback()
        for bid in created_bug_ids:
            b = db.query(Bug).filter(Bug.id == bid).first()
            if b:
                db.delete(b)

        for sync_row in db.query(GitHubIssueSync).all():
            if sync_row.github_issue_number not in orig_sync_nums:
                db.delete(sync_row)

        for bid, (orig_gh_num, orig_gh_url, orig_status, orig_sync_st, orig_sync_msg) in orig_bugs_snapshot.items():
            b = db.query(Bug).filter(Bug.id == bid).first()
            if b:
                b.github_issue_number = orig_gh_num
                b.github_issue_url = orig_gh_url
                b.status = orig_status
                b.github_sync_status = orig_sync_st
                b.github_sync_message = orig_sync_msg
                db.query(BugActivity).filter(
                    BugActivity.bug_id == bid,
                    BugActivity.action == "GITHUB_ISSUE_SYNC",
                ).delete()

        for act in db.query(GitHubActivity).all():
            if act.id not in orig_gh_act_ids:
                db.delete(act)

        if created_temp_integration_id is not None:
            temp_integ = (
                db.query(GitHubIntegration)
                .filter(GitHubIntegration.id == created_temp_integration_id)
                .first()
            )
            if temp_integ:
                db.delete(temp_integ)
        else:
            integ = db.query(GitHubIntegration).first()
            if integ:
                integ.access_token = orig_token
                integ.webhook_secret = orig_webhook_secret
                integ.last_synced_at = orig_last_synced

        for uid in created_temp_user_ids:
            u = db.query(User).filter(User.id == uid).first()
            if u:
                db.delete(u)

        db.commit()
        db.close()

    print("\nALL GITHUB ISSUES TWO-WAY SYNC TESTS PASSED SUCCESSFULLY!")


if __name__ == "__main__":
    run_tests()
