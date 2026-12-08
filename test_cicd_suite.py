"""
Automated CI/CD Verification Suite for BugFlow.
Executes the 5 core integration test categories:
  1. Login API Test
  2. Issue Creation Test
  3. Analytics API Test
  4. Dashboard Load Test
  5. GitHub Integration Test

Outputs structured JSON results for GitHub Actions and the BugFlow CI/CD Dashboard.
"""
import argparse
import json
import sys
import time
from datetime import datetime, timezone
from fastapi.testclient import TestClient

from app.main import app, create_access_token, password_hash
from app.database import SessionLocal
from app.models import User, UserRole


def run_cicd_test_suite(json_out: str | None = None) -> dict:
    client = TestClient(app)
    results = []
    temp_username = "ci_runner_admin"
    temp_email = "ci_runner_admin@bugflow.local"
    created_temp_user = False

    # Ensure an Admin test user exists (supports fresh CI PostgreSQL databases)
    db = SessionLocal()
    try:
        admin_user = db.query(User).filter(User.role == UserRole.ADMIN).first()
        if not admin_user:
            admin_user = User(
                username=temp_username,
                email=temp_email,
                hashed_password=password_hash.hash("CiRunnerPass123!"),
                role=UserRole.ADMIN,
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
            created_temp_user = True
        test_username = admin_user.username
        test_user_id = admin_user.id
    finally:
        db.close()

    token = None
    auth_headers = {}

    # ---------------------------------------------------------
    # 1. Login API Test
    # ---------------------------------------------------------
    t0 = time.perf_counter()
    try:
        # Test public registration + login flow or token validation
        if created_temp_user:
            login_resp = client.post(
                "/auth/login",
                json={"username": temp_username, "password": "CiRunnerPass123!"},
            )
            assert login_resp.status_code == 200, f"Login failed: {login_resp.status_code} {login_resp.text}"
            token = login_resp.json()["access_token"]
        else:
            # Verify /auth/login rejects bad passwords cleanly and valid JWT authenticates /auth/me
            bad_resp = client.post(
                "/auth/login",
                json={"username": test_username, "password": "__invalid_ci_probe__"},
            )
            assert bad_resp.status_code == 401, f"Expected 401 on invalid password, got {bad_resp.status_code}"
            token = create_access_token({"sub": test_username, "role": "Admin", "user_id": test_user_id})

        auth_headers = {"Authorization": f"Bearer {token}"}
        protected_resp = client.get("/users/developers", headers=auth_headers)
        assert protected_resp.status_code == 200, f"Protected JWT route failed: {protected_resp.status_code}"
        assert isinstance(protected_resp.json(), list)

        results.append({
            "name": "Login API Test",
            "status": "passed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": f"JWT auth & protected route verified for user '{test_username}'.",
        })
    except Exception as exc:
        results.append({
            "name": "Login API Test",
            "status": "failed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": str(exc),
        })
        if not token:
            token = create_access_token({"sub": test_username, "role": "Admin", "user_id": test_user_id})
            auth_headers = {"Authorization": f"Bearer {token}"}

    # ---------------------------------------------------------
    # 2. Issue Creation Test
    # ---------------------------------------------------------
    t0 = time.perf_counter()
    created_bug_id = None
    try:
        payload = {
            "title": "CI/CD Automated Verification Issue",
            "description": "Temporary defect created by automated CI/CD verification suite.",
            "priority": "Medium",
            "issue_type": "Bug",
            "severity": "Minor",
            "affected_module": "CI/CD",
            "business_impact": "Low",
        }
        create_resp = client.post("/bugs", json=payload, headers=auth_headers)
        assert create_resp.status_code == 201, f"POST /bugs failed: {create_resp.status_code} {create_resp.text}"
        created_bug_id = create_resp.json()["id"]

        get_resp = client.get(f"/bugs/{created_bug_id}", headers=auth_headers)
        assert get_resp.status_code == 200, f"GET /bugs/{created_bug_id} failed: {get_resp.status_code}"
        assert get_resp.json()["title"] == payload["title"]

        # Clean up temporary test defect
        del_resp = client.delete(f"/bugs/{created_bug_id}", headers=auth_headers)
        assert del_resp.status_code in (200, 204), f"Cleanup DELETE /bugs/{created_bug_id} failed"

        results.append({
            "name": "Issue Creation Test",
            "status": "passed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": f"Created, retrieved, and cleaned up Defect #{created_bug_id} via PostgreSQL.",
        })
    except Exception as exc:
        results.append({
            "name": "Issue Creation Test",
            "status": "failed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": str(exc),
        })

    # ---------------------------------------------------------
    # 3. Analytics API Test
    # ---------------------------------------------------------
    t0 = time.perf_counter()
    try:
        analytics_resp = client.get("/analytics/project", headers=auth_headers)
        assert analytics_resp.status_code == 200, f"GET /analytics/project failed: {analytics_resp.status_code}"
        a_data = analytics_resp.json()
        assert "total_issues" in a_data and "resolution_rate" in a_data

        reports_resp = client.get("/reports", headers=auth_headers)
        assert reports_resp.status_code == 200, f"GET /reports failed: {reports_resp.status_code}"

        results.append({
            "name": "Analytics API Test",
            "status": "passed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": f"Verified /analytics/project ({a_data['total_issues']} total issues) and /reports.",
        })
    except Exception as exc:
        results.append({
            "name": "Analytics API Test",
            "status": "failed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": str(exc),
        })

    # ---------------------------------------------------------
    # 4. Dashboard Load Test
    # ---------------------------------------------------------
    t0 = time.perf_counter()
    try:
        stats_resp = client.get("/bugs/stats", headers=auth_headers)
        assert stats_resp.status_code == 200, f"GET /bugs/stats failed: {stats_resp.status_code}"
        assert "total_bugs" in stats_resp.json()

        list_resp = client.get("/bugs?limit=100", headers=auth_headers)
        assert list_resp.status_code == 200, f"GET /bugs failed: {list_resp.status_code}"
        assert isinstance(list_resp.json(), list)

        sprints_resp = client.get("/sprints/", headers=auth_headers)
        assert sprints_resp.status_code == 200, f"GET /sprints/ failed: {sprints_resp.status_code}"

        results.append({
            "name": "Dashboard Load Test",
            "status": "passed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": f"Loaded /bugs/stats, /bugs ({len(list_resp.json())} items), and /sprints/.",
        })
    except Exception as exc:
        results.append({
            "name": "Dashboard Load Test",
            "status": "failed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": str(exc),
        })

    # ---------------------------------------------------------
    # 5. GitHub Integration Test
    # ---------------------------------------------------------
    t0 = time.perf_counter()
    try:
        gh_status = client.get("/github/connection/status", headers=auth_headers)
        assert gh_status.status_code == 200, f"GET /github/connection/status failed: {gh_status.status_code}"

        gh_commits = client.get("/github/commits", headers=auth_headers)
        assert gh_commits.status_code == 200, f"GET /github/commits failed: {gh_commits.status_code}"

        gh_prs = client.get("/github/pull-requests", headers=auth_headers)
        assert gh_prs.status_code == 200, f"GET /github/pull-requests failed: {gh_prs.status_code}"

        repo_name = gh_status.json().get("repo_name") or "Santhosh739651/Bug-Flow"
        results.append({
            "name": "GitHub Integration Test",
            "status": "passed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": f"Verified GitHub status ({repo_name}), commits, and pull request endpoints.",
        })
    except Exception as exc:
        results.append({
            "name": "GitHub Integration Test",
            "status": "failed",
            "duration_ms": round((time.perf_counter() - t0) * 1000, 1),
            "details": str(exc),
        })

    # Clean up temporary CI admin user if created
    if created_temp_user:
        db = SessionLocal()
        try:
            u = db.query(User).filter(User.username == temp_username).first()
            if u:
                db.delete(u)
                db.commit()
        finally:
            db.close()

    total = len(results)
    passed = sum(1 for r in results if r["status"] == "passed")
    failed = total - passed
    pass_pct = round((passed / total) * 100) if total else 0

    summary = {
        "total_tests": total,
        "passed_tests": passed,
        "failed_tests": failed,
        "pass_percentage": pass_pct,
        "executed_at": datetime.now(timezone.utc).isoformat(),
        "tests": results,
    }

    if json_out:
        with open(json_out, "w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2)

    print(f"CI/CD Test Suite Completed: {passed}/{total} passed ({pass_pct}%)")
    for r in results:
        print(f"  [{r['status'].upper()}] {r['name']} ({r['duration_ms']}ms) - {r['details']}")

    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run BugFlow CI/CD Verification Test Suite")
    parser.add_argument("--json-out", type=str, default=None, help="Path to write JSON results")
    args = parser.parse_args()

    report = run_cicd_test_suite(json_out=args.json_out)
    sys.exit(0 if report["failed_tests"] == 0 else 1)
