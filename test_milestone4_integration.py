import json
import os
import time
import httpx
from app.database import SessionLocal
from app.models import Bug, Sprint, User, BugActivity, Comment, Attachment

BASE_URL = "http://127.0.0.1:8000"


def run_integration_suite():
    print("=" * 78)
    print("BUGFLOW MILESTONE 4 - DAY 1 INTEGRATION TESTING (FRONTEND-API-POSTGRESQL)")
    print("=" * 78)

    db = SessionLocal()
    initial_bugs_count = db.query(Bug).count()
    initial_sprints_count = db.query(Sprint).count()
    initial_users_count = db.query(User).count()
    db.close()

    ts = int(time.time())
    temp_username = f"m4_integ_dev_{ts}"
    temp_email = f"m4_integ_{ts}@bugflow.com"
    temp_password = "StrongPass!2026"

    results = []
    created_bug_id = None
    created_sprint_id = None
    created_user_id = None

    def record(name, passed, detail):
        results.append({"test": name, "passed": passed, "detail": detail})
        status_tag = "PASS" if passed else "FAIL"
        print(f"  [{status_tag}] {name}: {detail}")

    with httpx.Client(base_url=BASE_URL, timeout=30.0) as client:
        try:
            # 1. User Registration & Login
            reg_resp = client.post(
                "/auth/register",
                json={"username": temp_username, "email": temp_email, "password": temp_password},
            )
            assert reg_resp.status_code == 201, f"Register failed: {reg_resp.status_code} {reg_resp.text}"
            created_user_id = reg_resp.json()["id"]

            dev_login = client.post("/auth/login", json={"username": temp_username, "password": temp_password})
            assert dev_login.status_code == 200, f"Dev login failed: {dev_login.text}"

            admin_login = client.post("/auth/login", json={"username": "santhosh_dev", "password": "password123"})
            assert admin_login.status_code == 200, f"Admin login failed: {admin_login.text}"
            admin_token = admin_login.json()["access_token"]
            admin_headers = {"Authorization": f"Bearer {admin_token}"}
            dev_headers = {"Authorization": f"Bearer {dev_login.json()['access_token']}"}
            record("1. User Registration & Login", True, f"Registered id={created_user_id} & authenticated Admin/Dev JWTs")

            # 2. Bug/Issue Creation (and PostgreSQL verification)
            stats_before = client.get("/bugs/stats", headers=admin_headers).json()
            bug_payload = {
                "title": f"M4 Integration Test Defect {ts}",
                "description": "End-to-end verification of Frontend -> FastAPI -> PostgreSQL synchronization.",
                "issue_type": "Bug",
                "priority": "High",
                "severity": "Major",
                "affected_module": "Authentication",
            }
            create_bug_resp = client.post("/bugs", json=bug_payload, headers=admin_headers)
            assert create_bug_resp.status_code == 201, f"Create bug failed: {create_bug_resp.text}"
            bug_obj = create_bug_resp.json()
            created_bug_id = bug_obj["id"]

            db_check = SessionLocal()
            db_bug = db_check.query(Bug).filter(Bug.id == created_bug_id).first()
            assert db_bug is not None and db_bug.title == bug_payload["title"]
            db_check.close()
            record(
                "2. Bug/Issue Creation",
                True,
                f"Created Bug #{created_bug_id} persisted in PostgreSQL (gh_issue={bug_obj.get('github_issue_number')})",
            )

            # 3. Bug Assignment to Developer
            assign_resp = client.put(
                f"/bugs/{created_bug_id}/assign",
                json={"assigned_to": created_user_id},
                headers=admin_headers,
            )
            assert assign_resp.status_code == 200, f"Assign failed: {assign_resp.text}"
            assert assign_resp.json()["assigned_to"] == created_user_id
            record("3. Bug Assignment to Developer", True, f"Bug #{created_bug_id} assigned to {temp_username}")

            # 4. Comments Functionality
            comment_resp = client.post(
                f"/bugs/{created_bug_id}/comments",
                json={"content": f"Verified automated integration comment {ts}"},
                headers=dev_headers,
            )
            assert comment_resp.status_code == 201, f"Comment failed: {comment_resp.text}"
            comments_list = client.get(f"/bugs/{created_bug_id}/comments", headers=admin_headers).json()
            assert any(c["content"].endswith(str(ts)) for c in comments_list)
            record("4. Comments Functionality", True, f"Added and retrieved {len(comments_list)} comment(s) on Bug #{created_bug_id}")

            # 5. File Attachments (upload -> list -> download -> delete)
            file_bytes = f"BugFlow Milestone 4 Integration Evidence {ts}\n".encode("utf-8")
            up_resp = client.post(
                f"/bugs/{created_bug_id}/attachments",
                files={"file": (f"m4_evidence_{ts}.txt", file_bytes, "text/plain")},
                headers=dev_headers,
            )
            assert up_resp.status_code == 201, f"Upload failed: {up_resp.status_code} {up_resp.text}"
            att_id = up_resp.json()["id"]

            att_list = client.get(f"/bugs/{created_bug_id}/attachments", headers=admin_headers).json()
            assert any(a["id"] == att_id for a in att_list)

            dl_resp = client.get(f"/attachments/{att_id}/download", headers=admin_headers)
            assert dl_resp.status_code == 200 and dl_resp.content == file_bytes

            del_att_resp = client.delete(f"/attachments/{att_id}", headers=admin_headers)
            assert del_att_resp.status_code == 200
            record("5. File Attachments", True, f"Uploaded, downloaded ({len(file_bytes)}B), and cleaned attachment #{att_id}")

            # 6. Sprint Creation & Issue Assignment
            sprint_resp = client.post(
                "/sprints",
                json={
                    "name": f"M4 Test Sprint {ts}",
                    "goal": "Integration Verification",
                    "start_date": "2026-12-01",
                    "end_date": "2026-12-15",
                },
                headers=admin_headers,
            )
            assert sprint_resp.status_code == 201, f"Sprint create failed: {sprint_resp.text}"
            created_sprint_id = sprint_resp.json()["id"]

            sp_assign = client.post(
                f"/sprints/{created_sprint_id}/issues",
                json={"issue_ids": [created_bug_id]},
                headers=admin_headers,
            )
            assert sp_assign.status_code == 200 and sp_assign.json()[0]["sprint_id"] == created_sprint_id

            sp_remove = client.delete(
                f"/sprints/{created_sprint_id}/issues/{created_bug_id}",
                headers=admin_headers,
            )
            assert sp_remove.status_code == 200
            record("6. Sprint Creation & Management", True, f"Created Sprint #{created_sprint_id}, assigned & removed Bug #{created_bug_id}")

            # 7. Bug Status Updates (workflow transitions + invalid transition check)
            for target_status in ["In Progress", "Testing", "Resolved", "Closed"]:
                st_resp = client.patch(
                    f"/bugs/{created_bug_id}/status",
                    params={"new_status": target_status},
                    headers=admin_headers,
                )
                assert st_resp.status_code == 200, f"Transition to {target_status} failed: {st_resp.text}"
                assert st_resp.json()["status"] == target_status

            bad_st = client.patch(
                f"/bugs/{created_bug_id}/status",
                params={"new_status": "Resolved"},
                headers=admin_headers,
            )
            assert bad_st.status_code == 400, f"Invalid Closed->Resolved transition should return 400, got {bad_st.status_code}"
            record("7. Bug Status Updates", True, "Verified Open->In Progress->Testing->Resolved->Closed & invalid-transition 400")

            # 8. Dashboard Data Synchronization
            stats_after = client.get("/bugs/stats", headers=admin_headers).json()
            analytics_after = client.get("/analytics/project", headers=admin_headers).json()
            assert stats_after["total_bugs"] == stats_before["total_bugs"] + 1
            assert analytics_after["total_issues"] == stats_after["total_bugs"]
            record(
                "8. Dashboard Data Synchronization",
                True,
                f"Stats synced to total_bugs={stats_after['total_bugs']} and matched analytics total_issues={analytics_after['total_issues']}",
            )

            # 9. GitHub Integration
            gh_status = client.get("/github/connection/status", headers=admin_headers)
            gh_integ = client.get("/integrations/github", headers=admin_headers)
            gh_commits = client.get("/github/commits", headers=admin_headers)
            ci_latest = client.get("/cicd/workflows/latest", headers=admin_headers)
            assert gh_status.status_code == 200 and gh_integ.status_code == 200
            assert gh_commits.status_code == 200 and ci_latest.status_code == 200
            gh_repo = (
                gh_integ.json().get("repository")
                or gh_integ.json().get("repo_name")
                or gh_status.json().get("repository")
                or f"{gh_integ.json().get('repo_owner', '')}/{gh_integ.json().get('repo_name', '')}".strip("/")
            )
            record("9. GitHub Integration", True, f"Connected repo={gh_repo}, commits={len(gh_commits.json())}, CI status={ci_latest.status_code}")

            # 10. Activity History
            acts = client.get(f"/bugs/{created_bug_id}/activities", headers=admin_headers).json()
            act_types = {a["action"] for a in acts}
            for expected_action in ["CREATED", "ASSIGNED", "COMMENT_ADDED", "ATTACHMENT_UPLOADED", "SPRINT_ASSIGNED", "STATUS_UPDATED"]:
                assert expected_action in act_types, f"Missing activity {expected_action} in {act_types}"
            record("10. Activity History", True, f"Verified {len(acts)} timeline entries covering all lifecycle events")

        finally:
            # Clean up all temporary test entities so original PostgreSQL data remains untouched
            with httpx.Client(base_url=BASE_URL, timeout=20.0) as clean_client:
                adm = clean_client.post("/auth/login", json={"username": "santhosh_dev", "password": "password123"})
                if adm.status_code == 200:
                    ah = {"Authorization": f"Bearer {adm.json()['access_token']}"}
                    if created_bug_id is not None:
                        clean_client.delete(f"/bugs/{created_bug_id}", headers=ah)
                    if created_sprint_id is not None:
                        clean_client.delete(f"/sprints/{created_sprint_id}", headers=ah)

            cleanup_db = SessionLocal()
            try:
                if created_bug_id is not None:
                    cleanup_db.query(BugActivity).filter(BugActivity.bug_id == created_bug_id).delete()
                    cleanup_db.query(Comment).filter(Comment.bug_id == created_bug_id).delete()
                    cleanup_db.query(Attachment).filter(Attachment.bug_id == created_bug_id).delete()
                if created_user_id is not None:
                    cleanup_db.query(User).filter(User.id == created_user_id).delete()
                cleanup_db.commit()
                final_bugs = cleanup_db.query(Bug).count()
                final_sprints = cleanup_db.query(Sprint).count()
                final_users = cleanup_db.query(User).count()
            finally:
                cleanup_db.close()

    assert final_bugs == initial_bugs_count, f"Bug count changed: {initial_bugs_count} -> {final_bugs}"
    assert final_sprints == initial_sprints_count, f"Sprint count changed: {initial_sprints_count} -> {final_sprints}"
    assert final_users == initial_users_count, f"User count changed: {initial_users_count} -> {final_users}"
    print(f"\nDatabase state verified intact: bugs={final_bugs}, sprints={final_sprints}, users={final_users}")
    print("INTEGRATION_JSON_SUMMARY=" + json.dumps({"results": results, "passed": sum(1 for r in results if r["passed"]), "total": len(results)}))


if __name__ == "__main__":
    run_integration_suite()
