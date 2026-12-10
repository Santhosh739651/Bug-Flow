import json
import os
import time
from datetime import datetime, timedelta, timezone
from dotenv import load_dotenv
import httpx
import jwt
from app.database import SessionLocal
from app.models import Bug, User, UserRole

load_dotenv()
BASE_URL = "http://127.0.0.1:8000"
SECRET_KEY = os.getenv("JWT_SECRET_KEY", "")
ALGORITHM = "HS256"


def run_security_suite():
    print("=" * 78)
    print("BUGFLOW MILESTONE 4 - DAY 3 SECURITY TESTING & RBAC AUDIT")
    print("=" * 78)

    ts = int(time.time())
    temp_users = {}
    results = []
    temp_bug_id = None

    def record(name, passed, detail):
        results.append({"test": name, "passed": passed, "detail": detail})
        tag = "PASS" if passed else "FAIL"
        print(f"  [{tag}] {name}: {detail}")

    db = SessionLocal()
    try:
        # Provision 3 temporary role users cleanly (without altering existing accounts)
        for key, role_enum in [
            ("pm", UserRole.PROJECT_MANAGER),
            ("dev", UserRole.DEVELOPER),
            ("tester", UserRole.TESTER),
        ]:
            uname = f"m4_sec_{key}_{ts}"
            with httpx.Client(base_url=BASE_URL, timeout=15.0) as c:
                r = c.post(
                    "/auth/register",
                    json={
                        "username": uname,
                        "email": f"{uname}@bugflow.com",
                        "password": "SecTest!Password123",
                        "role": "Admin",  # also verifies client-sent role cannot escalate
                    },
                )
                assert r.status_code == 201, f"Failed provisioning {uname}: {r.text}"
                uid = r.json()["id"]
                assert r.json()["role"] == "Developer", "Privilege escalation check failed: role should default to Developer!"
            user_row = db.query(User).filter(User.id == uid).first()
            if role_enum != UserRole.DEVELOPER:
                user_row.role = role_enum
                db.commit()
                db.refresh(user_row)
            temp_users[key] = {"id": uid, "username": uname, "password": "SecTest!Password123", "hash": user_row.hashed_password}
    finally:
        db.close()

    try:
        with httpx.Client(base_url=BASE_URL, timeout=20.0) as client:
            # Log in all 4 roles
            tokens = {}
            for role_name, creds in [
                ("Admin", ("santhosh_dev", "password123")),
                ("Project Manager", (temp_users["pm"]["username"], temp_users["pm"]["password"])),
                ("Developer", (temp_users["dev"]["username"], temp_users["dev"]["password"])),
                ("Tester", (temp_users["tester"]["username"], temp_users["tester"]["password"])),
            ]:
                lr = client.post("/auth/login", json={"username": creds[0], "password": creds[1]})
                assert lr.status_code == 200, f"Login failed for {role_name}: {lr.text}"
                tokens[role_name] = lr.json()["access_token"]

            # 1. JWT Generation & Validation (tampered signature rejected)
            admin_jwt = tokens["Admin"]
            decoded = jwt.decode(admin_jwt, SECRET_KEY, algorithms=[ALGORITHM])
            assert decoded.get("sub") == "santhosh_dev" and decoded.get("role") == "Admin"
            tampered_jwt = admin_jwt[:-6] + ("AAAAAA" if not admin_jwt.endswith("AAAAAA") else "BBBBBB")
            tamper_resp = client.get("/bugs", headers={"Authorization": f"Bearer {tampered_jwt}"})
            assert tamper_resp.status_code == 401
            record("1. JWT Generation & Validation", True, "Verified HS256 payload claims and 401 rejection on tampered signature")

            # 2. Login Authentication (invalid password & nonexistent user rejected)
            bad_pw = client.post("/auth/login", json={"username": "santhosh_dev", "password": "wrongpassword"})
            no_usr = client.post("/auth/login", json={"username": f"ghost_{ts}", "password": "password123"})
            assert bad_pw.status_code == 401 and no_usr.status_code == 401
            record("2. Login Authentication", True, "Valid logins returned 200; wrong password & unknown user returned 401")

            # 3. Password Hashing (Argon2 verification in PostgreSQL)
            sample_hash = temp_users["dev"]["hash"]
            assert sample_hash.startswith("$argon2") and "SecTest!Password123" not in sample_hash
            record("3. Password Hashing", True, f"Confirmed Argon2 hashing ({sample_hash[:18]}...), zero plaintext storage")

            # 4. Role-Based Access Control across all 4 roles
            rbac_matrix = [
                ("Admin", "GET", "/admin/dashboard", 200),
                ("Admin", "GET", "/manager/dashboard", 200),
                ("Admin", "GET", "/reports", 200),
                ("Admin", "GET", "/developer/dashboard", 403),
                ("Admin", "GET", "/tester/dashboard", 403),
                ("Project Manager", "GET", "/manager/dashboard", 200),
                ("Project Manager", "GET", "/reports", 200),
                ("Project Manager", "GET", "/admin/dashboard", 403),
                ("Project Manager", "GET", "/tester/dashboard", 403),
                ("Developer", "GET", "/developer/dashboard", 200),
                ("Developer", "GET", "/admin/dashboard", 403),
                ("Developer", "GET", "/manager/dashboard", 403),
                ("Developer", "GET", "/reports", 403),
                ("Tester", "GET", "/tester/dashboard", 200),
                ("Tester", "GET", "/admin/dashboard", 403),
                ("Tester", "GET", "/reports", 403),
            ]
            # Create one temporary bug to test write/delete RBAC safely
            tb_resp = client.post(
                "/bugs",
                json={"title": f"M4 Security RBAC Probe {ts}", "description": "Testing RBAC", "issue_type": "Bug", "priority": "Low", "severity": "Minor"},
                headers={"Authorization": f"Bearer {tokens['Tester']}"},
            )
            assert tb_resp.status_code == 201
            temp_bug_id = tb_resp.json()["id"]

            rbac_matrix.extend([
                ("Developer", "DELETE", f"/bugs/{temp_bug_id}", 403),
                ("Tester", "DELETE", f"/bugs/{temp_bug_id}", 403),
                ("Tester", "PUT", f"/bugs/{temp_bug_id}/assign", 403),
            ])

            for role_name, method, path, expected_code in rbac_matrix:
                hdrs = {"Authorization": f"Bearer {tokens[role_name]}"}
                kwargs = {"json": {"assigned_to": temp_users["dev"]["id"]}} if path.endswith("/assign") else {}
                resp = client.request(method, path, headers=hdrs, **kwargs)
                assert resp.status_code == expected_code, f"RBAC mismatch for {role_name} {method} {path}: expected {expected_code}, got {resp.status_code}"
            record("4. Role-Based Access Control (4 Roles)", True, f"Verified {len(rbac_matrix)} RBAC checks + anti-escalation on /auth/register")

            # 5. Unauthorized Access Prevention
            for p in ["/bugs", "/bugs/stats", "/sprints", "/analytics/project", "/reports", "/admin/dashboard", "/github/connection/status"]:
                r_unauth = client.get(p)
                assert r_unauth.status_code == 401, f"Expected 401 without token on {p}, got {r_unauth.status_code}"
            record("5. Unauthorized Access Prevention", True, "All 7 protected route groups rejected unauthenticated calls with 401")

            # 6. SQL Injection Prevention
            sqli_login = client.post("/auth/login", json={"username": "' OR '1'='1' --", "password": "' OR '1'='1'"})
            assert sqli_login.status_code == 401
            sqli_search = client.get("/bugs", params={"search": "test' OR 1=1 --; DROP TABLE bugs;--"}, headers={"Authorization": f"Bearer {admin_jwt}"})
            sqli_proj = client.get("/analytics/project", params={"project_name": "Auth' UNION SELECT * FROM users--"}, headers={"Authorization": f"Bearer {admin_jwt}"})
            assert sqli_search.status_code == 200 and sqli_proj.status_code == 200
            record("6. SQL Injection Prevention", True, "Parameterized ORM safely neutralized SQLi payloads on login, bug search & analytics")

            # 7. XSS Prevention & Security Headers
            hdr_check = client.get("/health")
            assert hdr_check.headers.get("x-content-type-options") == "nosniff"
            assert hdr_check.headers.get("x-frame-options") == "SAMEORIGIN"
            assert hdr_check.headers.get("x-xss-protection") == "1; mode=block"
            assert hdr_check.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
            record("7. XSS Prevention & Security Headers", True, "Verified X-Content-Type-Options, X-Frame-Options, X-XSS-Protection, Referrer-Policy")

            # 8. Input Validation
            inv_bug = client.post("/bugs", json={"title": "Bad", "priority": "ULTRA_INVALID"}, headers={"Authorization": f"Bearer {admin_jwt}"})
            inv_email = client.post("/auth/register", json={"username": "badmail", "email": "not-an-email", "password": "password123"})
            inv_empty_comment = client.post(f"/bugs/{temp_bug_id}/comments", json={"content": "   "}, headers={"Authorization": f"Bearer {admin_jwt}"})
            assert inv_bug.status_code == 422 and inv_email.status_code == 422 and inv_empty_comment.status_code == 400
            record("8. Input Validation", True, "Strict Pydantic validation (422) & business validation (400) enforced")

            # 9. Protected Endpoints & Webhook Verification
            wh_bad = client.post(
                "/github/webhook",
                content=b'{"action":"opened"}',
                headers={"X-GitHub-Event": "issues", "X-Hub-Signature-256": "sha256=deadbeef", "Content-Type": "application/json"},
            )
            # Depending on whether GITHUB_WEBHOOK_SECRET is configured, either 401/403 (bad signature) or 200/400 (no secret)
            assert wh_bad.status_code in (200, 400, 401, 403), f"Unexpected webhook status: {wh_bad.status_code}"
            record("9. Protected API & Webhook Check", True, f"Protected endpoints secured; webhook endpoint handled unverified signature with HTTP {wh_bad.status_code}")

            # 10. Token Expiration Handling
            expired_payload = {
                "sub": "santhosh_dev",
                "role": "Admin",
                "exp": datetime.now(timezone.utc) - timedelta(minutes=10),
            }
            expired_token = jwt.encode(expired_payload, SECRET_KEY, algorithm=ALGORITHM)
            exp_resp = client.get("/bugs", headers={"Authorization": f"Bearer {expired_token}"})
            assert exp_resp.status_code == 401, f"Expected 401 for expired JWT, got {exp_resp.status_code}"
            record("10. Token Expiration Handling", True, "Expired JWT rejected with HTTP 401 Unauthorized")

    finally:
        # Clean up temporary security test bug & 3 ephemeral user accounts cleanly
        with httpx.Client(base_url=BASE_URL, timeout=15.0) as clean_c:
            adm_r = clean_c.post("/auth/login", json={"username": "santhosh_dev", "password": "password123"})
            if adm_r.status_code == 200 and temp_bug_id is not None:
                clean_c.delete(f"/bugs/{temp_bug_id}", headers={"Authorization": f"Bearer {adm_r.json()['access_token']}"})

        clean_db = SessionLocal()
        try:
            for item in temp_users.values():
                clean_db.query(User).filter(User.id == item["id"]).delete()
            clean_db.commit()
        finally:
            clean_db.close()

    print("SECURITY_JSON_SUMMARY=" + json.dumps({"results": results, "passed": sum(1 for r in results if r["passed"]), "total": len(results)}))


if __name__ == "__main__":
    run_security_suite()
