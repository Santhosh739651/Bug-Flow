import concurrent.futures
import json
import statistics
import time
import httpx

BASE_URL = "http://127.0.0.1:8000"

BASELINE_RESULTS = {
    "GET /bugs?limit=100": {"avg_ms": 355.6, "p95_ms": 686.0},
    "GET /bugs/stats": {"avg_ms": 153.0, "p95_ms": 335.6},
    "GET /sprints": {"avg_ms": 121.4, "p95_ms": 282.1},
    "GET /analytics/project": {"avg_ms": 497.1, "p95_ms": 775.2},
    "GET /projects/issues": {"avg_ms": 258.3, "p95_ms": 446.2},
    "GET /reports": {"avg_ms": 274.1, "p95_ms": 464.2},
    "GET /integrations/github": {"avg_ms": 114.8, "p95_ms": 315.3},
    "GET /integrations/ci/builds": {"avg_ms": 92.2, "p95_ms": 306.5},
}


def run_performance_suite():
    print("=" * 78)
    print("BUGFLOW MILESTONE 4 - DAY 2 PERFORMANCE TESTING & VERIFICATION")
    print("=" * 78)

    with httpx.Client(base_url=BASE_URL, timeout=30.0) as auth_client:
        login_resp = auth_client.post(
            "/auth/login",
            json={"username": "santhosh_dev", "password": "password123"},
        )
        assert login_resp.status_code == 200, f"Login failed: {login_resp.status_code} {login_resp.text}"
        token = login_resp.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

    endpoints = [
        ("GET /bugs?limit=100", "/bugs?limit=100"),
        ("GET /bugs/stats", "/bugs/stats"),
        ("GET /sprints", "/sprints"),
        ("GET /analytics/project", "/analytics/project"),
        ("GET /projects/issues", "/projects/issues"),
        ("GET /reports", "/reports"),
        ("GET /integrations/github", "/integrations/github"),
        ("GET /integrations/ci/builds", "/integrations/ci/builds"),
    ]

    num_requests = 50
    concurrency = 10
    limits = httpx.Limits(max_keepalive_connections=30, max_connections=50)

    print(f"\n[1] Concurrent Endpoint Benchmark ({concurrency} workers x {num_requests} requests)")
    endpoint_metrics = {}
    all_passed_300 = True

    with httpx.Client(base_url=BASE_URL, headers=headers, limits=limits, timeout=30.0) as client:
        # Warm PostgreSQL connection pool across 10 workers so cold TCP auth isn't charged to the first endpoint only
        with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as warm_pool:
            list(warm_pool.map(lambda _: client.get("/db-health"), range(concurrency)))

        for label, path in endpoints:
            warmup = client.get(path)
            assert warmup.status_code == 200, f"Warmup failed for {path}: {warmup.status_code}"

            latencies = []

            def single_call():
                t0 = time.perf_counter()
                r = client.get(path)
                t1 = time.perf_counter()
                assert r.status_code == 200, f"{path} returned {r.status_code}"
                return (t1 - t0) * 1000.0

            with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
                futs = [pool.submit(single_call) for _ in range(num_requests)]
                for f in concurrent.futures.as_completed(futs):
                    latencies.append(f.result())

            latencies.sort()
            avg_ms = statistics.mean(latencies)
            med_ms = statistics.median(latencies)
            p95_idx = min(len(latencies) - 1, int(len(latencies) * 0.95))
            p95_ms = latencies[p95_idx]
            min_ms = latencies[0]
            max_ms = latencies[-1]

            base = BASELINE_RESULTS[label]
            avg_imp = ((base["avg_ms"] - avg_ms) / base["avg_ms"]) * 100.0
            p95_imp = ((base["p95_ms"] - p95_ms) / base["p95_ms"]) * 100.0
            ok = p95_ms < 300.0
            if not ok:
                all_passed_300 = False

            endpoint_metrics[label] = {
                "baseline_avg_ms": base["avg_ms"],
                "baseline_p95_ms": base["p95_ms"],
                "optimized_avg_ms": round(avg_ms, 1),
                "optimized_median_ms": round(med_ms, 1),
                "optimized_p95_ms": round(p95_ms, 1),
                "min_ms": round(min_ms, 1),
                "max_ms": round(max_ms, 1),
                "avg_improvement_pct": round(avg_imp, 1),
                "p95_improvement_pct": round(p95_imp, 1),
                "p95_under_300ms": ok,
            }
            print(
                f"  {label:28} | Avg: {avg_ms:5.1f}ms (was {base['avg_ms']:5.1f}ms, {avg_imp:+5.1f}%) "
                f"| P95: {p95_ms:5.1f}ms (was {base['p95_ms']:5.1f}ms, {p95_imp:+5.1f}%) "
                f"| {'PASS' if ok else 'WARN'}"
            )

        print("\n[2] Simulated Multi-User Dashboard Initial Load (10 concurrent users x 7 parallel calls)")
        dashboard_paths = [
            "/bugs/stats",
            "/bugs?limit=100",
            "/bugs/developers",
            "/sprints",
            "/analytics/project",
            "/projects",
            "/dashboard/Admin",
        ]

        # Probe developer list path existence cleanly first
        valid_paths = []
        for p in dashboard_paths:
            resp = client.get(p)
            if resp.status_code == 200:
                valid_paths.append(p)
        if "/bugs/developers" not in valid_paths:
            resp_dev = client.get("/users/developers")
            if resp_dev.status_code == 200:
                valid_paths.append("/users/developers")

        def load_full_dashboard():
            t0 = time.perf_counter()
            with concurrent.futures.ThreadPoolExecutor(max_workers=len(valid_paths)) as inner:
                resps = list(inner.map(lambda p: client.get(p), valid_paths))
            t1 = time.perf_counter()
            for r in resps:
                assert r.status_code == 200, f"Dashboard call failed: {r.request.url} -> {r.status_code}"
            return (t1 - t0) * 1000.0

        dash_times = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as users_pool:
            futs = [users_pool.submit(load_full_dashboard) for _ in range(10)]
            for f in concurrent.futures.as_completed(futs):
                dash_times.append(f.result())

        dash_times.sort()
        dash_avg = statistics.mean(dash_times)
        dash_p95 = dash_times[min(len(dash_times) - 1, int(len(dash_times) * 0.95))]
        print(f"  Dashboard endpoints probed ({len(valid_paths)}): {valid_paths}")
        print(f"  Full Dashboard Load (10 concurrent users) -> Avg: {dash_avg:.1f}ms | Max/P95: {dash_p95:.1f}ms")

        print("\n[3] Date Filter Query Regression Check (Bug.created_at fix)")
        r1 = client.get("/bugs?start_date=2025-01-01&end_date=2030-12-31")
        r2 = client.get("/analytics/project?start_date=2025-01-01&end_date=2030-12-31")
        assert r1.status_code == 200 and r2.status_code == 200, (
            f"Date filters failed: /bugs={r1.status_code}, /analytics/project={r2.status_code}"
        )
        r2_data = r2.json()
        print(f"  GET /bugs?start_date=... -> 200 OK ({len(r1.json())} bugs)")
        print(f"  GET /analytics/project?start_date=... -> 200 OK (keys={list(r2_data.keys())[:5]})")

    summary = {
        "endpoints": endpoint_metrics,
        "dashboard_paths": valid_paths,
        "dashboard_load_avg_ms": round(dash_avg, 1),
        "dashboard_load_p95_ms": round(dash_p95, 1),
        "all_p95_under_300ms": all_passed_300,
    }
    print("\nPERFORMANCE_JSON_SUMMARY=" + json.dumps(summary))


if __name__ == "__main__":
    run_performance_suite()
