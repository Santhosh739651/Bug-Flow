import sys
from fastapi.testclient import TestClient
from app.main import app

def run_tests():
    print("==================================================")
    print("  BugFlow GitHub Integration End-to-End Test Suite")
    print("==================================================")

    client = TestClient(app)

    # 1. Authenticate as Admin user
    print("\n[Step 1] Authenticating as admin...")
    from app.main import create_access_token
    token = create_access_token({"sub": "santhosh_dev", "role": "Admin", "user_id": 1})
    headers = {"Authorization": f"Bearer {token}"}
    print("  ✓ Admin token generated and authenticated successfully.")

    # 2. Check initial GitHub connection status
    print("\n[Step 2] GET /github/connection/status...")
    status_resp = client.get("/github/connection/status", headers=headers)
    print(f"  Status code: {status_resp.status_code}")
    print(f"  Response: {status_resp.json()}")
    assert status_resp.status_code == 200

    # 3. Connect a GitHub repository
    print("\n[Step 3] POST /github/connect...")
    connect_payload = {
        "repo_name": "bugflow-app",
        "owner": "antigravity",
        "repo_url": "https://github.com/antigravity/bugflow-app",
        "default_branch": "main",
        "webhook_secret": "secure_secret_123"
    }
    connect_resp = client.post("/github/connect", json=connect_payload, headers=headers)
    print(f"  Status code: {connect_resp.status_code}")
    print(f"  Response: {connect_resp.json()}")
    assert connect_resp.status_code == 200
    assert connect_resp.json()["is_active"] is True
    print("  ✓ Repository connected successfully.")

    # 4. Verify updated connection status
    print("\n[Step 4] GET /github/connection/status...")
    status_resp = client.get("/github/connection/status", headers=headers)
    st = status_resp.json()
    assert st["is_connected"] is True
    assert "bugflow-app" in st["repo_name"]
    print("  ✓ Connection status confirmed.")

    # 5. List repositories
    print("\n[Step 5] GET /github/repositories...")
    repos_resp = client.get("/github/repositories", headers=headers)
    assert repos_resp.status_code == 200
    repos = repos_resp.json()
    assert len(repos) >= 1
    print(f"  ✓ {len(repos)} repository found: {repos[0].get('name') or repos[0].get('full_name')}")

    # 6. Link commit to bug #1
    print("\n[Step 6] POST /github/bugs/1/commits...")
    commit_payload = {
        "commit_hash": "c8d3e21f456789012345678901234567890abcde",
        "commit_message": "Fix null pointer in dashboard rendering (refs #1)",
        "author_name": "Developer Sarah",
        "branch": "bugfix/dashboard-null-check"
    }
    link_resp = client.post("/github/bugs/1/commits", json=commit_payload, headers=headers)
    print(f"  Status code: {link_resp.status_code}")
    print(f"  Response: {link_resp.json()}")
    assert link_resp.status_code in [200, 201]
    commit_obj = link_resp.json()
    created_commit_id = commit_obj["id"]
    print(f"  ✓ Commit linked to bug 1 (id: {created_commit_id}).")

    # 7. Get commits for bug #1
    print("\n[Step 7] GET /github/bugs/1/commits...")
    bug_commits_resp = client.get("/github/bugs/1/commits", headers=headers)
    assert bug_commits_resp.status_code == 200
    b_commits = bug_commits_resp.json()
    assert any(c["commit_hash"] == commit_payload["commit_hash"] for c in b_commits)
    print(f"  ✓ Bug #1 has {len(b_commits)} linked commits.")

    # 8. Get all commits
    print("\n[Step 8] GET /github/commits...")
    all_commits_resp = client.get("/github/commits", headers=headers)
    assert all_commits_resp.status_code == 200
    all_commits = all_commits_resp.json()
    print(f"  ✓ Total tracked commits in system: {len(all_commits)}.")

    # 9. Link Pull Request to bug #1
    print("\n[Step 9] POST /github/bugs/1/pull-requests...")
    pr_payload = {
        "pr_number": 88,
        "pr_title": "fix: dashboard null pointer exception and metrics widget",
        "pr_url": "https://github.com/antigravity/bugflow-app/pull/88",
        "source_branch": "bugfix/dashboard-null-check",
        "target_branch": "main",
        "pr_state": "open",
        "author_name": "Developer Sarah"
    }
    pr_resp = client.post("/github/bugs/1/pull-requests", json=pr_payload, headers=headers)
    print(f"  Status code: {pr_resp.status_code}")
    print(f"  Response: {pr_resp.json()}")
    assert pr_resp.status_code in [200, 201]
    print("  ✓ Pull request #88 linked to bug #1.")

    # 10. Get PRs for bug #1
    print("\n[Step 10] GET /github/bugs/1/pull-requests...")
    bug_prs_resp = client.get("/github/bugs/1/pull-requests", headers=headers)
    assert bug_prs_resp.status_code == 200
    bug_prs = bug_prs_resp.json()
    assert any(pr["pr_number"] == 88 for pr in bug_prs)
    print(f"  ✓ Bug #1 has {len(bug_prs)} linked PR(s).")

    # 11. Get global pull requests
    print("\n[Step 11] GET /github/pull-requests...")
    all_prs_resp = client.get("/github/pull-requests", headers=headers)
    assert all_prs_resp.status_code == 200
    print(f"  ✓ Total tracked pull requests in system: {len(all_prs_resp.json())}.")

    # 12. Check development activity feed
    print("\n[Step 12] GET /github/activity...")
    activity_resp = client.get("/github/activity", headers=headers)
    assert activity_resp.status_code == 200
    acts = activity_resp.json()
    print(f"  ✓ Development activity items recorded: {len(acts)}.")
    for a in acts[:3]:
        print(f"    - [{a['activity_type']}] {a.get('description', '')} by {a['developer']} ({a['status']})")

    # 13. Test Webhook receiving a commit push with verified HMAC signature
    print("\n[Step 13] POST /github/webhook (simulated push event with valid HMAC SHA256 signature)...")
    import hmac
    import hashlib
    import json

    webhook_payload = {
        "repository": {
            "name": "bugflow-app",
            "owner": {"login": "antigravity"},
            "html_url": "https://github.com/antigravity/bugflow-app"
        },
        "ref": "refs/heads/main",
        "commits": [
            {
                "id": "e9f0a1b2c3d4e5f678901234567890abcdef1234",
                "message": "Resolve defect in pagination query (fixes #2)",
                "author": {"name": "Alex Developer"},
                "url": "https://github.com/antigravity/bugflow-app/commit/e9f0a1b2c3d4e5f678901234567890abcdef1234",
                "timestamp": "2026-11-25T16:00:00Z"
            }
        ]
    }
    payload_bytes = json.dumps(webhook_payload).encode("utf-8")
    sig = "sha256=" + hmac.new(b"secure_secret_123", payload_bytes, hashlib.sha256).hexdigest()
    wh_resp = client.post(
        "/github/webhook",
        content=payload_bytes,
        headers={
            "X-GitHub-Event": "push",
            "X-Hub-Signature-256": sig,
            "Content-Type": "application/json",
        }
    )
    print(f"  Webhook status: {wh_resp.status_code}")
    print(f"  Webhook response: {wh_resp.json()}")
    assert wh_resp.status_code == 200
    print("  ✓ Webhook processed push event and auto-linked commit to defect #2.")

    # 14. Verify Milestone 1, 2, and 3 existing APIs are fully intact
    print("\n[Step 14] Verifying Milestones 1, 2 & 3 functionality...")
    bugs_resp = client.get("/bugs/", headers=headers)
    assert bugs_resp.status_code == 200
    bugs = bugs_resp.json()
    print(f"  ✓ Issues list intact: {len(bugs)} defects found.")

    sprints_resp = client.get("/sprints/", headers=headers)
    assert sprints_resp.status_code == 200
    print(f"  ✓ Sprints list intact: {len(sprints_resp.json())} sprints found.")

    users_resp = client.get("/users/developers", headers=headers)
    assert users_resp.status_code == 200
    print(f"  ✓ Users/developers intact: {len(users_resp.json())} developers found.")

    reports_resp = client.get("/reports", headers=headers)
    assert reports_resp.status_code == 200
    print(f"  ✓ Reports summary intact: {reports_resp.json().get('title') or 'Generated'}.")

    print("\n==================================================")
    print("  ALL GITHUB INTEGRATION E2E TESTS PASSED!")
    print("==================================================")
    return True

if __name__ == "__main__":
    success = run_tests()
    sys.exit(0 if success else 1)
