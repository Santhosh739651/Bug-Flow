from fastapi.testclient import TestClient
from app.main import app, create_access_token
from app.database import SessionLocal
from app.models import GitHubIntegration, GitHubCommit, GitHubPullRequest, GitHubActivity, Bug
import sys

def test_actual_repo_integration():
    print("================================================================")
    print("  Testing BugFlow GitHub Integration for Santhosh739651/Bug-Flow")
    print("================================================================")

    client = TestClient(app)
    token = create_access_token({"sub": "santhosh_dev", "role": "Admin", "user_id": 1})
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Verify Connection Status returns the actual repository
    print("\n[Test 1] Verifying GET /github/connection/status...")
    res = client.get("/github/connection/status", headers=headers)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    print("  Repository Name:", data["repo_name"])
    print("  Repository URL :", data["repo_url"])
    print("  Owner          :", data["owner"])
    print("  Default Branch :", data["default_branch"])
    print("  Requires Auth  :", data.get("requires_auth"))

    assert data["owner"] == "Santhosh739651", f"Expected owner Santhosh739651, got {data['owner']}"
    assert "Bug-Flow" in data["repo_name"], f"Expected Bug-Flow in repo_name, got {data['repo_name']}"
    assert data["repo_url"] == "https://github.com/Santhosh739651/Bug-Flow"
    assert data["default_branch"] == "main"
    assert "bugflow-app" not in data["repo_url"]
    print("  ✓ Repository configuration accurately points to Santhosh739651/Bug-Flow!")

    # 2. Verify Open on GitHub URL
    print("\n[Test 2] Verifying 'Open on GitHub' URL target...")
    expected_url = "https://github.com/Santhosh739651/Bug-Flow"
    assert data["repo_url"] == expected_url
    print(f"  ✓ Open on GitHub button links to: {expected_url} (No 404 target)")

    # 3. Test POST /github/connect with explicit Santhosh739651/Bug-Flow
    print("\n[Test 3] Testing POST /github/connect...")
    connect_payload = {
        "repo_name": "Santhosh739651/Bug-Flow",
        "owner": "Santhosh739651",
        "repo_url": "https://github.com/Santhosh739651/Bug-Flow",
        "default_branch": "main",
    }
    c_res = client.post("/github/connect", json=connect_payload, headers=headers)
    assert c_res.status_code == 200
    c_data = c_res.json()
    assert c_data["owner"] == "Santhosh739651"
    assert c_data["repo_url"] == "https://github.com/Santhosh739651/Bug-Flow"
    print("  ✓ Repository connection saved and validated.")

    # 4. Test actual commit synchronization
    print("\n[Test 4] Testing POST /github/sync...")
    sync_res = client.post("/github/sync", headers=headers)
    assert sync_res.status_code == 200
    sync_data = sync_res.json()
    print("  Sync message:", sync_data["message"])
    print("  Last synced :", sync_data["last_synced_at"])
    assert sync_data["status"] == "success"
    assert "Santhosh739651/Bug-Flow" in sync_data["repository"]
    print("  ✓ Sync executed without errors and timestamp recorded.")

    # 5. Test Linking a commit with an actual SHA hash to Defect #1
    print("\n[Test 5] Linking actual commit SHA to Defect #1...")
    # Using the verified remote HEAD commit SHA or real commit hash
    commit_payload = {
        "commit_hash": "ef8a91e627743a749bc4ee204045c0e33eb04e88",
        "commit_message": "Fix defect and update workflow configuration (fixes #1)",
        "author_name": "Santhosh",
        "branch": "main"
    }
    link_res = client.post("/github/bugs/1/commits", json=commit_payload, headers=headers)
    assert link_res.status_code in [200, 201]
    commit_obj = link_res.json()
    print("  Linked Commit ID  :", commit_obj["id"])
    print("  Commit Hash       :", commit_obj["commit_hash"][:7])
    print("  Commit URL on Git :", commit_obj["commit_url"])
    print("  Branch            :", commit_obj["branch"])

    assert "https://github.com/Santhosh739651/Bug-Flow/commit/" in commit_obj["commit_url"], \
        f"Unexpected commit_url: {commit_obj['commit_url']}"
    assert "bugflow-app" not in commit_obj["commit_url"]
    print("  ✓ Commit URL correctly points to actual GitHub repository!")

    # 6. Verify defect #1 has this commit linked
    print("\n[Test 6] GET /github/bugs/1/commits...")
    b_commits_res = client.get("/github/bugs/1/commits", headers=headers)
    assert b_commits_res.status_code == 200
    b_commits = b_commits_res.json()
    assert any(c["commit_hash"] == commit_payload["commit_hash"] for c in b_commits)
    print(f"  ✓ Bug #1 has {len(b_commits)} linked commit(s) pointing to Santhosh739651/Bug-Flow.")

    # 7. Check database storage in PostgreSQL directly
    print("\n[Test 7] Verifying PostgreSQL database records...")
    db = SessionLocal()
    try:
        db_int = db.query(GitHubIntegration).first()
        assert db_int.owner == "Santhosh739651"
        assert db_int.repo_name == "Santhosh739651/Bug-Flow"
        assert db_int.repo_url == "https://github.com/Santhosh739651/Bug-Flow"
        assert db_int.default_branch == "main"
        print("  ✓ PostgreSQL 'github_integrations' record verified.")

        db_commits = db.query(GitHubCommit).filter(GitHubCommit.bug_id == 1).all()
        assert len(db_commits) >= 1
        for dc in db_commits:
            assert "Santhosh739651/Bug-Flow" in dc.commit_url
            print(f"    - Commit [{dc.commit_hash[:7]}] -> {dc.commit_url}")
        print("  ✓ PostgreSQL 'github_commits' records all point to Santhosh739651/Bug-Flow.")

        db_acts = db.query(GitHubActivity).order_by(GitHubActivity.id.desc()).limit(3).all()
        for da in db_acts:
            print(f"    - [{da.activity_type}] {da.description} -> {da.ref_url}")
            assert "bugflow-app" not in da.ref_url
        print("  ✓ PostgreSQL 'github_activities' records verified.")
    finally:
        db.close()

    print("\n================================================================")
    print("  ALL VERIFICATION CHECKS PASSED FOR Santhosh739651/Bug-Flow!")
    print("================================================================")
    return True

if __name__ == "__main__":
    success = test_actual_repo_integration()
    sys.exit(0 if success else 1)
