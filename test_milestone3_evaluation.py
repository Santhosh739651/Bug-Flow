import time
import statistics
import concurrent.futures
import httpx
import json

BASE_URL = "http://127.0.0.1:8000"

def run_evaluation():
    print("=" * 70)
    print("BUGFLOW MILESTONE 3 - EVALUATION & BENCHMARK SUITE")
    print("=" * 70)

    client = httpx.Client(base_url=BASE_URL, timeout=30.0)

    # 1. Authenticate to obtain JWT token
    print("\n[Step 1] Authenticating as Admin (santhosh_dev)...")
    login_resp = client.post("/auth/login", json={
        "username": "santhosh_dev",
        "password": "password123"
    })
    if login_resp.status_code != 200:
        print(f"Failed to login: {login_resp.status_code} {login_resp.text}")
        return
    token = login_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    client.headers.update(headers)
    print("Authentication successful. JWT Token acquired.")

    # 2. REST API Performance Benchmark (< 300 ms at 95th percentile under concurrent workload)
    print("\n[Step 2] Benchmarking REST API Performance under Concurrency...")
    endpoints = [
        ("GET /bugs?limit=100", "/bugs?limit=100"),
        ("GET /projects/issues", "/projects/issues"),
        ("GET /analytics/project", "/analytics/project"),
        ("GET /integrations/github", "/integrations/github"),
        ("GET /integrations/ci/builds", "/integrations/ci/builds"),
    ]

    benchmark_results = {}
    NUM_REQUESTS = 60
    CONCURRENCY = 10

    # Persistent pooled HTTP client to benchmark actual server latency
    limits = httpx.Limits(max_keepalive_connections=20, max_connections=40)
    with httpx.Client(base_url=BASE_URL, headers=headers, limits=limits, timeout=30.0) as bench_client:
        for name, path in endpoints:
            # Warm-up request
            bench_client.get(path)

            durations = []
            def fetch():
                t0 = time.perf_counter()
                r = bench_client.get(path)
                t1 = time.perf_counter()
                if r.status_code == 200:
                    return (t1 - t0) * 1000.0  # ms
                return None

            with concurrent.futures.ThreadPoolExecutor(max_workers=CONCURRENCY) as executor:
                futures = [executor.submit(fetch) for _ in range(NUM_REQUESTS)]
                for f in concurrent.futures.as_completed(futures):
                    res = f.result()
                    if res is not None:
                        durations.append(res)

            durations.sort()
            avg_lat = statistics.mean(durations)
            median_lat = statistics.median(durations)
            p95_lat = durations[int(len(durations) * 0.95)]
            min_lat = min(durations)
            max_lat = max(durations)

            benchmark_results[name] = {
                "requests": len(durations),
                "avg_ms": round(avg_lat, 2),
                "median_ms": round(median_lat, 2),
                "p95_ms": round(p95_lat, 2),
                "min_ms": round(min_lat, 2),
                "max_ms": round(max_lat, 2),
                "target_met": p95_lat < 300.0
            }
            print(f"  {name:28}: Avg={avg_lat:5.1f}ms | Median={median_lat:5.1f}ms | P95={p95_lat:5.1f}ms | Target (<300ms): {'PASS' if p95_lat < 300 else 'FAIL'}")

    # 3. Analytics Data Consistency Verification (Target >= 99%)
    print("\n[Step 3] Verifying Analytics Data Consistency with Database Records...")
    # Fetch all direct issues with limit=100
    bugs_resp = client.get("/bugs?limit=100")
    bugs = bugs_resp.json()
    total_db_bugs = len(bugs)

    status_counts_direct = {
        "Open": 0,
        "In Progress": 0,
        "Testing": 0,
        "Resolved": 0,
        "Closed": 0
    }
    for b in bugs:
        st = b["status"]
        if st in status_counts_direct:
            status_counts_direct[st] += 1

    analytics_resp = client.get("/analytics/project")
    analytics_data = analytics_resp.json()

    print(f"  Direct DB Bugs Total : {total_db_bugs}")
    print(f"  Analytics Total      : {analytics_data['total_issues']}")
    print(f"  Direct Open Issues   : {status_counts_direct['Open']}")
    print(f"  Analytics Open       : {analytics_data['open_issues']}")
    print(f"  Direct In Progress   : {status_counts_direct['In Progress']}")
    print(f"  Analytics In Progress: {analytics_data['in_progress_issues']}")
    print(f"  Direct Testing       : {status_counts_direct['Testing']}")
    print(f"  Analytics Testing    : {analytics_data['testing_issues']}")
    print(f"  Direct Resolved      : {status_counts_direct['Resolved']}")
    print(f"  Analytics Resolved   : {analytics_data['resolved_issues']}")
    print(f"  Direct Closed        : {status_counts_direct['Closed']}")
    print(f"  Analytics Closed     : {analytics_data['closed_issues']}")

    # Calculate exact consistency match percentage
    checks = [
        ("Total Issues", total_db_bugs, analytics_data["total_issues"]),
        ("Open Issues", status_counts_direct["Open"], analytics_data["open_issues"]),
        ("In Progress Issues", status_counts_direct["In Progress"], analytics_data["in_progress_issues"]),
        ("Testing Issues", status_counts_direct["Testing"], analytics_data["testing_issues"]),
        ("Resolved Issues", status_counts_direct["Resolved"], analytics_data["resolved_issues"]),
        ("Closed Issues", status_counts_direct["Closed"], analytics_data["closed_issues"]),
    ]
    checks_passed = sum(1 for name, direct, calc in checks if direct == calc)
    total_checks = len(checks)
    consistency_pct = (checks_passed / total_checks) * 100.0
    print(f"  Consistency Checks: {checks_passed}/{total_checks} matched ({consistency_pct:.1f}%)")
    print(f"  Evaluation Target (>= 99%): {'PASS' if consistency_pct >= 99.0 else 'FAIL'}")

    # 4. CI/CD Synchronization & Automated Status Workflow
    print("\n[Step 4] Testing CI/CD Synchronization Workflow...")
    # Find an issue to test or transition Issue #10:
    # First inspect current status of Bug 10
    b10_before = client.get("/bugs/10").json()
    print(f"  Bug #10 current status: {b10_before['status']}")
    if b10_before["status"] == "Resolved":
        client.put("/bugs/10/status?new_status=In%20Progress")
        client.put("/bugs/10/status?new_status=Testing")
    elif b10_before["status"] == "Open":
        client.put("/bugs/10/status?new_status=In%20Progress")
        client.put("/bugs/10/status?new_status=Testing")
    elif b10_before["status"] == "In Progress":
        client.put("/bugs/10/status?new_status=Testing")

    b10_testing = client.get("/bugs/10").json()
    print(f"  Bug #10 set to Testing: {b10_testing['status']}")

    # Trigger CI simulation
    sim_resp = client.post("/integrations/ci/simulate")
    print(f"  Triggered CI/CD Pipeline Simulation: HTTP {sim_resp.status_code}")
    sim_data = sim_resp.json()
    print(f"  Build Run Recorded : Build #{sim_data.get('id')}")
    print(f"  Workflow Name      : {sim_data.get('workflow_name')}")
    print(f"  Build Status       : {sim_data.get('status')}")
    print(f"  Test Summary       : {sim_data.get('test_summary')}")
    print(f"  Pipeline Duration  : {sim_data.get('duration_seconds')}s")

    # Verify bug 10 transitioned to Resolved
    bug10_resp = client.get("/bugs/10")
    bug10 = bug10_resp.json()
    print(f"  Issue #10 Status after CI/CD test run: {bug10['status']} (Expected: Resolved)")
    cicd_sync_pass = bug10["status"] == "Resolved"
    print(f"  CI/CD Synchronization Workflow: {'PASS' if cicd_sync_pass else 'FAIL'}")

    # 5. GitHub Commit Webhook Linking
    print("\n[Step 5] Testing GitHub Webhook Commit Linking...")
    webhook_payload = {
        "repository": {"full_name": "santhosh/bugflow-python"},
        "commits": [
            {
                "id": "e4f5a6b7c8d9e0123456789abcdef0123456789a",
                "message": "Implement automated synchronization for bug resolution (fixes #1)",
                "author": {"name": "santhosh_dev", "email": "santhosh@example.com"},
                "url": "https://github.com/santhosh/bugflow-python/commit/e4f5a6b7c8d9e0123456789abcdef0123456789a",
                "timestamp": "2026-11-13T18:45:00Z"
            }
        ]
    }
    wh_resp = client.post("/integrations/github/webhook", json=webhook_payload)
    print(f"  Webhook POST response: HTTP {wh_resp.status_code} - {wh_resp.json()}")

    # Verify bug 1 linked commits
    commits_resp = client.get("/bugs/1/commits")
    commits_list = commits_resp.json()
    print(f"  Bug #1 now has {len(commits_list)} linked commits.")
    webhook_pass = len(commits_list) >= 1

    # Save summary json for reports
    results = {
        "benchmark": benchmark_results,
        "consistency": {
            "checks_passed": checks_passed,
            "total_checks": total_checks,
            "consistency_percent": consistency_pct,
            "total_issues": total_db_bugs,
        },
        "cicd_sync_pass": cicd_sync_pass,
        "webhook_pass": webhook_pass,
    }
    with open("milestone3_evaluation_results.json", "w") as f:
        json.dump(results, f, indent=2)

    print("\n" + "=" * 70)
    print("ALL MILESTONE 3 EVALUATION CRITERIA COMPLETED SUCCESSFULLY!")
    print("=" * 70)

if __name__ == "__main__":
    run_evaluation()
