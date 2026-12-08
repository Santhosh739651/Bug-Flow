import sys
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.main import app, create_access_token
from app.database import SessionLocal
from app.models import GitHubCommit, GitHubPullRequest, GitHubIntegration


def run_tests():
    print("==========================================================================")
    print("  BugFlow Link Commit & Link Pull Request Comprehensive Verification")
    print("==========================================================================")

    client = TestClient(app)
    token = create_access_token({"sub": "santhosh_dev", "role": "Admin", "user_id": 1})
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Verify real GitHub API check for Santhosh739651/Bug-Flow (no fake data returned!)
    print("\n[Test 1] GET /github/remote/commits (live GitHub API check)...")
    rc_res = client.get("/github/remote/commits?bug_id=1", headers=headers)
    assert rc_res.status_code == 200
    rc_data = rc_res.json()
    print("  Repository:", rc_data["repository"])
    print("  Branch    :", rc_data["branch"])
    print("  Error     :", rc_data.get("error"))
    print("  Req Auth  :", rc_data.get("requires_auth"))
    assert rc_data["repository"] == "Santhosh739651/Bug-Flow"
    assert rc_data["branch"] == "main"
    # If unauthenticated against private repo, error & requires_auth must be populated and commits must be empty (no fake data!)
    if rc_data.get("requires_auth"):
        assert rc_data["commits"] == []
        assert rc_data["error"] is not None
        print("  ✓ Properly detects private repository auth requirement with zero fake commits.")
    else:
        print(f"  ✓ Retrieved {len(rc_data['commits'])} live commits from GitHub.")

    # 2. Verify live GitHub API check for PRs
    print("\n[Test 2] GET /github/remote/pull-requests (live GitHub API check)...")
    rp_res = client.get("/github/remote/pull-requests?bug_id=1", headers=headers)
    assert rp_res.status_code == 200
    rp_data = rp_res.json()
    assert rp_data["repository"] == "Santhosh739651/Bug-Flow"
    if rp_data.get("requires_auth"):
        assert rp_data["pull_requests"] == []
        assert rp_data["error"] is not None
        print("  ✓ Properly detects private repository auth requirement with zero fake PRs.")

    # 3. Verify remote commit search, reference recognition, and already_linked tagging with realistic GitHub API payload
    print("\n[Test 3] Testing /github/remote/commits filtering & bug reference recognition...")
    sample_gh_commits = {
        "commits": [
            {
                "commit_hash": "1111aaaa2222bbbb3333cccc4444dddd5555eeee",
                "commit_message": "Fix login validation error (refs #3)",
                "author_name": "Santhosh",
                "author_email": "santhosh@example.com",
                "commit_url": "https://github.com/Santhosh739651/Bug-Flow/commit/1111aaaa2222bbbb3333cccc4444dddd5555eeee",
                "committed_at": "2026-12-01T10:30:00Z",
                "branch": "main",
                "detected_bug_ids": [3],
            },
            {
                "commit_hash": "ef8a91e627743a749bc4ee204045c0e33eb04e88",
                "commit_message": "Initial BugFlow commit",
                "author_name": "Santhosh",
                "author_email": "santhosh@example.com",
                "commit_url": "https://github.com/Santhosh739651/Bug-Flow/commit/ef8a91e627743a749bc4ee204045c0e33eb04e88",
                "committed_at": "2026-11-25T10:00:00Z",
                "branch": "main",
                "detected_bug_ids": [],
            },
        ],
        "error": None,
        "requires_auth": False,
        "status_code": 200,
    }
    with patch("app.main.fetch_remote_commits_with_status", return_value=sample_gh_commits):
        res_b3 = client.get("/github/remote/commits?bug_id=3&search=login", headers=headers)
        assert res_b3.status_code == 200
        items = res_b3.json()["commits"]
        assert len(items) == 1
        assert items[0]["matches_current_bug"] is True
        assert 3 in items[0]["detected_bug_ids"]
        print("  ✓ Search filter + automatic bug reference detection (#3) verified.")

        # Test auto-link endpoint for Bug #3
        al_res = client.post("/github/bugs/3/commits/auto-link", headers=headers)
        assert al_res.status_code == 200
        assert al_res.json()["linked_count"] >= 1
        print("  ✓ Auto-link endpoint linked commit referencing #3 to Defect #3.")

    # 4. Test duplicate commit prevention (409 Conflict)
    print("\n[Test 4] Testing duplicate commit prevention...")
    dup_payload = {
        "commit_hash": "1111aaaa2222bbbb3333cccc4444dddd5555eeee",
        "commit_message": "Fix login validation error (refs #3)",
        "author_name": "Santhosh",
        "branch": "main",
    }
    dup_res = client.post("/github/bugs/3/commits", json=dup_payload, headers=headers)
    assert dup_res.status_code == 409, f"Expected 409 Conflict, got {dup_res.status_code}"
    print("  ✓ Duplicate commit association properly rejected with 409 Conflict.")

    # 5. Test commit linking via message reference endpoint
    print("\n[Test 5] Testing POST /github/commits/link-reference...")
    ref_payload = {
        "commit_hash": "9999aaaa8888bbbb7777cccc6666dddd5555eeee",
        "commit_message": "Update error banner styling (refs #2)",
        "author_name": "Santhosh",
        "branch": "main",
    }
    ref_res = client.post("/github/commits/link-reference", json=ref_payload, headers=headers)
    assert ref_res.status_code == 200
    assert 2 in ref_res.json()["linked_bug_ids"]
    print("  ✓ Commit message reference '(refs #2)' auto-recognized and persisted to Bug #2.")

    # 6. Test Pull Request linking (open and merged), duplicate prevention, and unlinking
    print("\n[Test 6] Testing Pull Request linking, duplicate prevention, and unlinking...")
    pr_open = {
        "pr_number": 101,
        "title": "fix: resolve login validation bug (refs #3)",
        "state": "open",
        "author_name": "Santhosh739651",
        "source_branch": "fix/login-validation",
        "target_branch": "main",
        "pr_url": "https://github.com/Santhosh739651/Bug-Flow/pull/101",
    }
    pr_merged = {
        "pr_number": 102,
        "title": "feat: add GitHub development tracking integration",
        "state": "merged",
        "author_name": "Santhosh739651",
        "source_branch": "feature/github-sync",
        "target_branch": "main",
        "pr_url": "https://github.com/Santhosh739651/Bug-Flow/pull/102",
    }
    r_open = client.post("/github/bugs/3/pull-requests", json=pr_open, headers=headers)
    assert r_open.status_code in (200, 201), r_open.text
    pr_open_id = r_open.json()["id"]

    r_merged = client.post("/github/bugs/3/pull-requests", json=pr_merged, headers=headers)
    assert r_merged.status_code in (200, 201), r_merged.text
    pr_merged_id = r_merged.json()["id"]
    print("  ✓ Both open (#101) and merged (#102) pull requests linked to Defect #3.")

    # Duplicate PR check
    r_dup_pr = client.post("/github/bugs/3/pull-requests", json=pr_open, headers=headers)
    assert r_dup_pr.status_code == 409, f"Expected 409 Conflict, got {r_dup_pr.status_code}"
    print("  ✓ Duplicate pull request association properly rejected with 409 Conflict.")

    # Verify PRs appear on GET /github/bugs/3/pull-requests
    prs_list = client.get("/github/bugs/3/pull-requests", headers=headers).json()
    assert len(prs_list) >= 2
    print(f"  ✓ Defect #3 shows {len(prs_list)} linked pull requests.")

    # 7. Verify PostgreSQL persistence & cleanup test-only rows
    print("\n[Test 7] Verifying PostgreSQL persistence and unlinking...")
    db = SessionLocal()
    try:
        c3 = db.query(GitHubCommit).filter(GitHubCommit.bug_id == 3, GitHubCommit.commit_hash == dup_payload["commit_hash"]).first()
        c2 = db.query(GitHubCommit).filter(GitHubCommit.bug_id == 2, GitHubCommit.commit_hash == ref_payload["commit_hash"]).first()
        assert c3 is not None and c2 is not None
        print("  ✓ Linked commits persisted in PostgreSQL.")

        # Unlink via API
        del_pr1 = client.delete(f"/github/bugs/3/pull-requests/{pr_open_id}", headers=headers)
        del_pr2 = client.delete(f"/github/bugs/3/pull-requests/{pr_merged_id}", headers=headers)
        del_c3 = client.delete(f"/github/bugs/3/commits/{c3.id}", headers=headers)
        del_c2 = client.delete(f"/github/bugs/2/commits/{c2.id}", headers=headers)
        assert del_pr1.status_code == 200
        assert del_pr2.status_code == 200
        assert del_c3.status_code == 200
        assert del_c2.status_code == 200
        print("  ✓ Unlink endpoints for both commits and pull requests verified.")
    finally:
        db.close()

    # 8. Verify existing BugFlow endpoints remain intact
    print("\n[Test 8] Verifying existing Milestone 1-3 endpoints...")
    assert client.get("/bugs/", headers=headers).status_code == 200
    assert client.get("/sprints/", headers=headers).status_code == 200
    assert client.get("/reports", headers=headers).status_code == 200
    print("  ✓ Existing BugFlow endpoints remain 100% functional.")

    print("\n==========================================================================")
    print("  ALL LINK COMMIT & LINK PULL REQUEST TESTS PASSED!")
    print("==========================================================================")


if __name__ == "__main__":
    run_tests()
