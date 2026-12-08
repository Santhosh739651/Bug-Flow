"""
Comprehensive End-to-End Validation Test Suite for Milestone 2
Tests both Milestone 1 preservation and all Milestone 2 capabilities.
"""
from datetime import datetime, timezone, timedelta
import io
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models import User, Bug

client = TestClient(app)

def test_all():
    print("========================================")
    print("RUNNING MILESTONE 1 & 2 VALIDATION TESTS")
    print("========================================")

    # 1. Health Checks
    res = client.get("/health")
    assert res.status_code == 200, f"Health check failed: {res.text}"
    print("PASS: /health returned 200")

    res = client.get("/db-health")
    assert res.status_code == 200, f"DB Health check failed: {res.text}"
    print("PASS: /db-health returned 200")

    # 2. Login as existing admin or manager
    # Let's inspect password or login using a known account or generate a token
    db = SessionLocal()
    admin_user = db.query(User).filter(User.username == "santhosh_dev").first()
    pm_user = db.query(User).filter(User.username == "bugflow_test").first()
    dev_user = db.query(User).filter(User.role == "Developer").first()
    db.close()

    assert admin_user is not None, "Admin user 'santhosh_dev' must exist"
    assert pm_user is not None, "Project Manager 'bugflow_test' must exist"
    assert dev_user is not None, "At least one Developer must exist"

    from app.main import create_access_token
    admin_token = create_access_token({"sub": admin_user.username, "role": "Admin"})
    pm_token = create_access_token({"sub": pm_user.username, "role": "Project Manager"})
    dev_token = create_access_token({"sub": dev_user.username, "role": "Developer"})

    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    pm_headers = {"Authorization": f"Bearer {pm_token}"}
    dev_headers = {"Authorization": f"Bearer {dev_token}"}

    # 3. Test Milestone 1: Stats & Developer List
    res = client.get("/bugs/stats", headers=admin_headers)
    assert res.status_code == 200, res.text
    stats = res.json()
    assert "total_bugs" in stats and "testing" in stats
    print(f"PASS: /bugs/stats returned valid statistics: {stats}")

    res = client.get("/developers", headers=admin_headers)
    assert res.status_code == 200
    devs = res.json()
    assert len(devs) > 0
    print(f"PASS: /developers returned {len(devs)} developers")

    # 4. Day 1: Issue Classification & Prioritization
    print("\n--- Testing Day 1: Issue Classification & Prioritization ---")
    create_payload = {
        "title": "M2 Test Payment Gateway Timeout",
        "description": "Gateway times out after 30 seconds when processing international cards.",
        "priority": "P1",
        "issue_type": "Bug",
        "severity": "Critical",
        "affected_module": "Payment",
        "business_impact": "Critical",
    }
    res = client.post("/bugs", json=create_payload, headers=admin_headers)
    assert res.status_code == 201, f"Create bug failed: {res.text}"
    created_bug = res.json()
    bug_id = created_bug["id"]
    assert created_bug["priority"] == "P1"
    assert created_bug["issue_type"] == "Bug"
    assert created_bug["severity"] == "Critical"
    assert created_bug["affected_module"] == "Payment"
    assert created_bug["business_impact"] == "Critical"
    print(f"PASS: Created bug #{bug_id} with full Milestone 2 classification fields")

    # Verify query by issue_type, severity, priority
    res = client.get(f"/bugs?issue_type=Bug&severity=Critical&priority=P1", headers=admin_headers)
    assert res.status_code == 200
    filtered = res.json()
    assert any(b["id"] == bug_id for b in filtered)
    print("PASS: /bugs filtered successfully by issue_type, severity, and priority")

    # 5. Day 2: Comments, Attachments & Activity History
    print("\n--- Testing Day 2: Collaboration, Comments & Attachments ---")
    comment_payload = {"content": "Investigating logs in payment processor gateway."}
    res = client.post(f"/bugs/{bug_id}/comments", json=comment_payload, headers=admin_headers)
    assert res.status_code == 201, res.text
    comment_data = res.json()
    assert comment_data["content"] == comment_payload["content"]
    assert comment_data["username"] == admin_user.username
    assert comment_data["created_at"] is not None
    print(f"PASS: Comment created with author '{comment_data['username']}' and timestamp")

    # Upload attachment
    file_content = b"Error log: 2026-11-01 18:00:00 [TIMEOUT] Payment request failed"
    files = {"file": ("payment_error.log", io.BytesIO(file_content), "text/plain")}
    res = client.post(f"/bugs/{bug_id}/attachments", files=files, headers=admin_headers)
    assert res.status_code == 201, res.text
    att_data = res.json()
    att_id = att_data["id"]
    assert att_data["filename"] == "payment_error.log"
    assert att_data["file_size"] == len(file_content)
    assert att_data["uploader_username"] == admin_user.username
    print(f"PASS: Attachment #{att_id} uploaded successfully with author '{att_data['uploader_username']}'")

    # Download attachment
    res = client.get(f"/attachments/{att_id}/download", headers=admin_headers)
    assert res.status_code == 200
    assert res.content == file_content
    print("PASS: Attachment downloaded and verified identical to uploaded content")

    # Activity history
    res = client.get(f"/bugs/{bug_id}/activities", headers=admin_headers)
    assert res.status_code == 200
    activities = res.json()
    actions = [a["action"] for a in activities]
    assert "CREATED" in actions
    assert "COMMENT_ADDED" in actions
    assert "ATTACHMENT_UPLOADED" in actions
    print(f"PASS: Activity timeline verified: {actions}")

    # 6. Day 3: Sprint Planning & Backlog Management
    print("\n--- Testing Day 3: Sprint Planning & Backlog Management ---")
    start_dt = datetime.now(timezone.utc).isoformat()
    end_dt = (datetime.now(timezone.utc) + timedelta(days=14)).isoformat()
    sprint_payload = {
        "name": "Sprint 24 - Payment & Core Stability",
        "goal": "Resolve all P1 defects and stabilize gateway integrations",
        "start_date": start_dt,
        "end_date": end_dt,
        "status": "Active"
    }
    res = client.post("/sprints", json=sprint_payload, headers=pm_headers)
    assert res.status_code == 201, res.text
    sprint = res.json()
    sprint_id = sprint["id"]
    print(f"PASS: Created Sprint #{sprint_id} '{sprint['name']}'")

    # Backlog check
    res = client.get("/backlog", headers=pm_headers)
    assert res.status_code == 200
    backlog = res.json()
    assert any(b["id"] == bug_id for b in backlog), "New bug should initially be in backlog"
    print(f"PASS: /backlog contains bug #{bug_id}")

    # Assign bug to sprint
    res = client.post(f"/sprints/{sprint_id}/issues", json={"issue_ids": [bug_id]}, headers=pm_headers)
    assert res.status_code == 200, res.text
    assigned_bugs = res.json()
    assert any(b["id"] == bug_id for b in assigned_bugs)
    print(f"PASS: Assigned bug #{bug_id} to Sprint #{sprint_id}")

    # Verify bug is now in sprint and not in backlog
    res = client.get(f"/bugs/{bug_id}", headers=pm_headers)
    assert res.status_code == 200
    b_data = res.json()
    assert b_data["sprint_id"] == sprint_id
    assert b_data["sprint_name"] == sprint["name"]
    print(f"PASS: Bug #{bug_id} reflects sprint_id={sprint_id} and sprint_name='{b_data['sprint_name']}'")

    res = client.get("/backlog", headers=pm_headers)
    backlog_after = res.json()
    assert not any(b["id"] == bug_id for b in backlog_after), "Assigned bug must no longer be in backlog"
    print("PASS: Bug successfully moved out of backlog into sprint")

    # 7. Day 4: Workflow Automation & Lifecycle Validation
    print("\n--- Testing Day 4: Workflow Automation & Lifecycle Validation ---")
    # Current status: Open
    # Test INVALID transition: Open -> Resolved (must be rejected!)
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Resolved", headers=admin_headers)
    assert res.status_code == 400, f"Expected 400 for Open -> Resolved transition, got {res.status_code}: {res.text}"
    print("PASS: Open -> Resolved correctly rejected with HTTP 400 Bad Request")

    # Test INVALID transition: Open -> Closed (must be rejected!)
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Closed", headers=admin_headers)
    assert res.status_code == 400, f"Expected 400 for Open -> Closed transition, got {res.status_code}: {res.text}"
    print("PASS: Open -> Closed correctly rejected with HTTP 400 Bad Request")

    # Test VALID sequence: Open -> In Progress -> Testing -> Resolved -> Closed
    # 1. Open -> In Progress
    res = client.patch(f"/bugs/{bug_id}/status?new_status=In Progress", headers=admin_headers)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "In Progress"
    print("PASS: Transitioned Open -> In Progress")

    # 2. In Progress -> Testing
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Testing", headers=admin_headers)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "Testing"
    print("PASS: Transitioned In Progress -> Testing")

    # 3. Testing -> Closed (INVALID without being Resolved first)
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Closed", headers=admin_headers)
    assert res.status_code == 400, "Testing -> Closed without Resolved should fail"
    print("PASS: Testing -> Closed without Resolved rejected with HTTP 400")

    # 4. Testing -> Resolved
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Resolved", headers=admin_headers)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "Resolved"
    print("PASS: Transitioned Testing -> Resolved")

    # 5. Resolved -> Closed
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Closed", headers=admin_headers)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "Closed"
    print("PASS: Transitioned Resolved -> Closed")

    # 6. Reopen: Closed -> Open
    res = client.patch(f"/bugs/{bug_id}/status?new_status=Open", headers=admin_headers)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "Open"
    print("PASS: Reopened Closed -> Open successfully")

    # Verify status transition audit history
    res = client.get(f"/bugs/{bug_id}/activities", headers=admin_headers)
    status_updates = [a for a in res.json() if a["action"] == "STATUS_UPDATED"]
    assert len(status_updates) >= 5
    print(f"PASS: Verified {len(status_updates)} status transition entries in activity history")

    print("\n========================================")
    print("ALL MILESTONE 1 & 2 BACKEND TESTS PASSED!")
    print("========================================")

if __name__ == "__main__":
    test_all()
