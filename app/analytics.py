"""
BugFlow Milestone 3 - Project Analytics & Software Quality Monitoring Service
Calculates real-time project defect metrics, resolution times (MTTR),
defect density, reopening statistics, project/developer breakdowns,
and daily/weekly/monthly defect trends directly from PostgreSQL.
"""

import os
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session, noload

from app.models import Bug, BugActivity, Project, User, UserRole


def _safe_str(val: Any, default: str = "") -> str:
    if val is None:
        return default
    return val.value if hasattr(val, "value") else str(val)


def _parse_filter_dt(val: Optional[str], end_of_day: bool = False) -> Optional[datetime]:
    if not val or not str(val).strip():
        return None
    raw = str(val).strip()
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        try:
            dt = datetime.strptime(raw[:10], "%Y-%m-%d")
        except ValueError:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    if end_of_day and len(raw) <= 10:
        dt = dt.replace(hour=23, minute=59, second=59, microsecond=999999)
    return dt


def _get_configured_kloc(
    db: Session,
    project_name: Optional[str] = None,
    projects: Optional[List[Project]] = None,
) -> Optional[float]:
    """
    Returns real code size in KLOC only when explicitly configured on a Project record
    or via BUGFLOW_CODE_SIZE_KLOC environment variable. Returns None otherwise (displayed as N/A).
    """
    project_rows = projects if projects is not None else db.query(Project).all()
    if project_name and project_name != "ALL":
        target = project_name.lower()
        proj = next((p for p in project_rows if (p.name or "").lower() == target), None)
        if proj and proj.code_size_kloc:
            try:
                val = float(proj.code_size_kloc)
                if val > 0:
                    return val
            except (TypeError, ValueError):
                pass
    else:
        total_proj_kloc = 0.0
        has_proj_kloc = False
        for proj in project_rows:
            if proj.code_size_kloc:
                try:
                    val = float(proj.code_size_kloc)
                    if val > 0:
                        total_proj_kloc += val
                        has_proj_kloc = True
                except (TypeError, ValueError):
                    pass
        if has_proj_kloc and total_proj_kloc > 0:
            return total_proj_kloc

    env_kloc = os.getenv("BUGFLOW_CODE_SIZE_KLOC")
    if env_kloc:
        try:
            val = float(env_kloc)
            if val > 0:
                return val
        except ValueError:
            pass
    return None


def calculate_project_analytics(
    db: Session,
    project_name: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    severity: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Computes comprehensive software quality analytics directly from actual database records.
    Supports optional filters for project/module, status, priority, severity, and date range.
    """
    query = db.query(Bug)

    if project_name and project_name != "ALL":
        query = query.filter(Bug.affected_module.ilike(project_name))
    if status and status != "ALL":
        query = query.filter(Bug.status == status)
    if priority and priority != "ALL":
        query = query.filter(Bug.priority == priority)
    if severity and severity != "ALL":
        query = query.filter(Bug.severity == severity)

    start_dt = _parse_filter_dt(start_date, end_of_day=False)
    end_dt = _parse_filter_dt(end_date, end_of_day=True)

    all_projects = db.query(Project).all()
    bugs = query.options(noload(Bug.github_commits), noload(Bug.sprint), noload(Bug.assigned_user)).all()
    if start_dt is not None or end_dt is not None:
        date_filtered = []
        for b in bugs:
            b_dt = getattr(b, "created_at", None)
            if not b_dt:
                continue
            if getattr(b_dt, "tzinfo", None) is None:
                b_dt = b_dt.replace(tzinfo=timezone.utc)
            if start_dt is not None and b_dt < start_dt:
                continue
            if end_dt is not None and b_dt > end_dt:
                continue
            date_filtered.append(b)
        bugs = date_filtered

    total_issues = len(bugs)
    filtered_bug_ids = {b.id for b in bugs}

    # 1. Status Breakdown
    status_counts = {
        "Open": 0,
        "In Progress": 0,
        "Testing": 0,
        "Resolved": 0,
        "Closed": 0,
    }
    for b in bugs:
        s_val = _safe_str(b.status, "Open")
        status_counts[s_val] = status_counts.get(s_val, 0) + 1

    open_issues = status_counts.get("Open", 0)
    in_progress_issues = status_counts.get("In Progress", 0)
    testing_issues = status_counts.get("Testing", 0)
    resolved_issues = status_counts.get("Resolved", 0)
    closed_issues = status_counts.get("Closed", 0)

    pending_issues = open_issues + in_progress_issues + testing_issues
    resolved_and_closed = resolved_issues + closed_issues
    resolution_rate = round((resolved_and_closed / total_issues) * 100, 1) if total_issues > 0 else 0.0

    # 2. Severity & Priority Breakdown
    severity_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    priority_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0, "P1": 0, "P2": 0, "P3": 0, "P4": 0}

    for b in bugs:
        sev = getattr(b, "severity", None)
        if sev in severity_counts:
            severity_counts[sev] += 1
        elif sev:
            severity_counts[sev] = severity_counts.get(sev, 0) + 1
        else:
            severity_counts["Medium"] += 1

        pval = _safe_str(b.priority, "Medium")
        priority_counts[pval] = priority_counts.get(pval, 0) + 1

    # 3. Module & Project Breakdown
    module_groups = defaultdict(
        lambda: {"total": 0, "open": 0, "in_progress": 0, "testing": 0, "resolved": 0, "closed": 0}
    )
    for b in bugs:
        mod = getattr(b, "affected_module", None) or "General"
        module_groups[mod]["total"] += 1
        s_val = _safe_str(b.status, "Open")
        if s_val == "Open":
            module_groups[mod]["open"] += 1
        elif s_val == "In Progress":
            module_groups[mod]["in_progress"] += 1
        elif s_val == "Testing":
            module_groups[mod]["testing"] += 1
        elif s_val == "Resolved":
            module_groups[mod]["resolved"] += 1
        elif s_val == "Closed":
            module_groups[mod]["closed"] += 1

    # Include registered projects without matching defects when unfiltered
    if not (project_name and project_name != "ALL"):
        for proj in all_projects:
            if proj.name not in module_groups:
                _ = module_groups[proj.name]

    module_breakdown: List[Dict[str, Any]] = []
    project_breakdown: List[Dict[str, Any]] = []
    for mod_name, counts in sorted(module_groups.items(), key=lambda x: (-x[1]["total"], x[0])):
        mod_total = counts["total"]
        mod_resolved_total = counts["resolved"] + counts["closed"]
        mod_pending = counts["open"] + counts["in_progress"] + counts["testing"]
        pct = round((mod_total / total_issues) * 100, 1) if total_issues > 0 else 0.0
        mod_res_rate = round((mod_resolved_total / mod_total) * 100, 1) if mod_total > 0 else 0.0

        module_breakdown.append({
            "module_name": mod_name,
            "total_issues": mod_total,
            "open_issues": mod_pending,
            "resolved_issues": mod_resolved_total,
            "defect_percentage": pct,
        })
        project_breakdown.append({
            "project_name": mod_name,
            "total_issues": mod_total,
            "open_issues": counts["open"],
            "in_progress_issues": counts["in_progress"],
            "testing_issues": counts["testing"],
            "resolved_issues": counts["resolved"],
            "closed_issues": counts["closed"],
            "pending_issues": mod_pending,
            "resolution_rate": mod_res_rate,
        })

    active_modules_with_bugs = [m for m, c in module_groups.items() if c["total"] > 0]
    distinct_modules_count = len(active_modules_with_bugs)
    defect_density: Optional[float] = (
        round(total_issues / distinct_modules_count, 2)
        if total_issues > 0 and distinct_modules_count > 0
        else None
    )

    configured_kloc = _get_configured_kloc(db, project_name, projects=all_projects)
    defect_density_per_kloc: Optional[float] = (
        round(total_issues / configured_kloc, 2)
        if total_issues > 0 and configured_kloc
        else None
    )

    # 4. Developer-wise Breakdown
    all_users = db.query(User).all()
    dev_stats_map: Dict[str, Dict[str, Any]] = {}
    for u in all_users:
        r_val = _safe_str(u.role, "")
        if r_val == UserRole.DEVELOPER.value:
            dev_stats_map[u.username] = {
                "developer_id": u.id,
                "username": u.username,
                "assigned_issues": 0,
                "open_issues": 0,
                "in_progress_issues": 0,
                "testing_issues": 0,
                "resolved_issues": 0,
                "closed_issues": 0,
                "resolution_rate": 0.0,
            }

    for b in bugs:
        if not b.assigned_to:
            continue
        uname = b.assigned_to_username or f"Dev #{b.assigned_to}"
        if uname not in dev_stats_map:
            dev_stats_map[uname] = {
                "developer_id": b.assigned_to,
                "username": uname,
                "assigned_issues": 0,
                "open_issues": 0,
                "in_progress_issues": 0,
                "testing_issues": 0,
                "resolved_issues": 0,
                "closed_issues": 0,
                "resolution_rate": 0.0,
            }
        entry = dev_stats_map[uname]
        entry["assigned_issues"] += 1
        s_val = _safe_str(b.status, "Open")
        if s_val == "Open":
            entry["open_issues"] += 1
        elif s_val == "In Progress":
            entry["in_progress_issues"] += 1
        elif s_val == "Testing":
            entry["testing_issues"] += 1
        elif s_val == "Resolved":
            entry["resolved_issues"] += 1
        elif s_val == "Closed":
            entry["closed_issues"] += 1

    developer_breakdown: List[Dict[str, Any]] = []
    for entry in dev_stats_map.values():
        assigned = entry["assigned_issues"]
        done = entry["resolved_issues"] + entry["closed_issues"]
        entry["resolution_rate"] = round((done / assigned) * 100, 1) if assigned > 0 else 0.0
        developer_breakdown.append(entry)
    developer_breakdown.sort(key=lambda d: (-d["assigned_issues"], d["username"]))

    # 5. Resolution Time (MTTR) & Issue Reopening Statistics from BugActivity
    activities = (
        db.query(BugActivity)
        .filter(BugActivity.bug_id.in_(filtered_bug_ids))
        .order_by(BugActivity.created_at.asc())
        .all()
        if filtered_bug_ids
        else []
    )
    bug_created_times: Dict[int, datetime] = {
        b.id: b.created_at for b in bugs if getattr(b, "created_at", None) is not None
    }
    bug_resolved_times: Dict[int, datetime] = {}
    reopened_bug_ids = set()

    for act in activities:
        details_upper = (act.details or "").upper()
        if act.action == "CREATED" and act.created_at:
            if act.bug_id not in bug_created_times or act.created_at < bug_created_times[act.bug_id]:
                bug_created_times[act.bug_id] = act.created_at
        elif act.action in ("STATUS_CHANGED", "STATUS_UPDATED", "GITHUB_COMMIT", "GITHUB_ISSUE_SYNC"):
            if ("RESOLVED" in details_upper or "CLOSED" in details_upper) and act.created_at:
                if act.bug_id not in bug_resolved_times or act.created_at < bug_resolved_times[act.bug_id]:
                    bug_resolved_times[act.bug_id] = act.created_at
            if (
                "-> OPEN" in details_upper
                or "TO OPEN" in details_upper
                or "TO 'OPEN'" in details_upper
                or "REOPEN" in details_upper
            ):
                if (
                    "RESOLVED" in details_upper
                    or "CLOSED" in details_upper
                    or "TESTING" in details_upper
                    or "REOPEN" in details_upper
                ):
                    reopened_bug_ids.add(act.bug_id)

    duration_hours_list = []
    for bug_id, resolved_dt in bug_resolved_times.items():
        c_dt = bug_created_times.get(bug_id)
        if c_dt is not None:
            diff = (resolved_dt - c_dt).total_seconds() / 3600.0
            if diff >= 0:
                duration_hours_list.append(diff)

    avg_res_hours: Optional[float] = (
        round(sum(duration_hours_list) / len(duration_hours_list), 1)
        if duration_hours_list
        else None
    )
    avg_res_days: Optional[float] = (
        round(avg_res_hours / 24.0, 2)
        if avg_res_hours is not None
        else None
    )

    reopened_issues_count = len(reopened_bug_ids)
    reopen_rate = round((reopened_issues_count / total_issues) * 100, 1) if total_issues > 0 else 0.0

    # 6. Defect Trend Analysis (Daily 14d, Weekly 8w, Monthly 6m) — real counts from DB
    now = datetime.now(timezone.utc)

    # Monthly (last 6 calendar months)
    month_buckets = []
    cur_year, cur_month = now.year, now.month
    for offset in range(5, -1, -1):
        y = cur_year
        m = cur_month - offset
        while m <= 0:
            m += 12
            y -= 1
        dt_m = datetime(y, m, 1, tzinfo=timezone.utc)
        month_buckets.append({
            "key": dt_m.strftime("%Y-%m"),
            "label": dt_m.strftime("%b %Y"),
            "reported": 0,
            "resolved": 0,
            "pending": 0,
        })

    month_map = {mb["key"]: mb for mb in month_buckets}
    for b in bugs:
        b_dt = getattr(b, "created_at", None) or now
        if getattr(b_dt, "tzinfo", None) is None:
            b_dt = b_dt.replace(tzinfo=timezone.utc)
        b_key = b_dt.strftime("%Y-%m")
        if b_key in month_map:
            month_map[b_key]["reported"] += 1
            s_val = _safe_str(b.status, "Open")
            if s_val in ("Resolved", "Closed"):
                month_map[b_key]["resolved"] += 1
            else:
                month_map[b_key]["pending"] += 1

    monthly_trends = [
        {
            "month": mb["label"],
            "reported": mb["reported"],
            "resolved": mb["resolved"],
            "pending": mb["pending"],
        }
        for mb in month_buckets
    ]

    # Daily (last 14 days)
    day_buckets = []
    day_map = {}
    for i in range(13, -1, -1):
        d_dt = (now - timedelta(days=i)).date()
        d_key = d_dt.isoformat()
        bucket = {"key": d_key, "label": d_dt.strftime("%d %b"), "reported": 0, "resolved": 0, "pending": 0}
        day_buckets.append(bucket)
        day_map[d_key] = bucket

    for b in bugs:
        b_dt = getattr(b, "created_at", None)
        if not b_dt:
            continue
        if getattr(b_dt, "tzinfo", None) is None:
            b_dt = b_dt.replace(tzinfo=timezone.utc)
        d_key = b_dt.astimezone(timezone.utc).date().isoformat()
        if d_key in day_map:
            day_map[d_key]["reported"] += 1
            s_val = _safe_str(b.status, "Open")
            if s_val in ("Resolved", "Closed"):
                day_map[d_key]["resolved"] += 1
            else:
                day_map[d_key]["pending"] += 1

    daily_trends = [
        {
            "label": dbk["label"],
            "reported": dbk["reported"],
            "resolved": dbk["resolved"],
            "pending": dbk["pending"],
        }
        for dbk in day_buckets
    ]

    # Weekly (last 8 weeks)
    today_date = now.astimezone(timezone.utc).date()
    current_week_start = today_date - timedelta(days=today_date.weekday())
    week_buckets = []
    week_map = {}
    for i in range(7, -1, -1):
        w_start = current_week_start - timedelta(weeks=i)
        w_key = w_start.isoformat()
        bucket = {"key": w_key, "label": w_start.strftime("Wk %d %b"), "reported": 0, "resolved": 0, "pending": 0}
        week_buckets.append(bucket)
        week_map[w_key] = bucket

    for b in bugs:
        b_dt = getattr(b, "created_at", None)
        if not b_dt:
            continue
        if getattr(b_dt, "tzinfo", None) is None:
            b_dt = b_dt.replace(tzinfo=timezone.utc)
        b_date = b_dt.astimezone(timezone.utc).date()
        w_start = b_date - timedelta(days=b_date.weekday())
        w_key = w_start.isoformat()
        if w_key in week_map:
            week_map[w_key]["reported"] += 1
            s_val = _safe_str(b.status, "Open")
            if s_val in ("Resolved", "Closed"):
                week_map[w_key]["resolved"] += 1
            else:
                week_map[w_key]["pending"] += 1

    weekly_trends = [
        {
            "label": wk["label"],
            "reported": wk["reported"],
            "resolved": wk["resolved"],
            "pending": wk["pending"],
        }
        for wk in week_buckets
    ]

    # 7. Software Quality Index (only when defects exist)
    software_quality_index: Optional[float] = None
    if total_issues > 0:
        crit_count = severity_counts.get("Critical", 0)
        high_count = severity_counts.get("High", 0)
        penalty = (crit_count * 4.0) + (high_count * 1.5)
        base_score = 85.0 + (resolution_rate * 0.15) - penalty
        software_quality_index = round(max(0.0, min(100.0, base_score)), 1)

    # 8. Role & Project counts
    total_developers = sum(1 for u in all_users if _safe_str(u.role) == UserRole.DEVELOPER.value)
    total_testers = sum(1 for u in all_users if _safe_str(u.role) == UserRole.TESTER.value)
    total_projects_db = len(all_projects)
    all_distinct_modules = {row[0] or "General" for row in db.query(Bug.affected_module).distinct().all()}
    total_projects = max(total_projects_db, len(all_distinct_modules))

    return {
        "total_issues": total_issues,
        "open_issues": open_issues,
        "in_progress_issues": in_progress_issues,
        "testing_issues": testing_issues,
        "resolved_issues": resolved_issues,
        "closed_issues": closed_issues,
        "pending_issues": pending_issues,
        "resolved_and_closed": resolved_and_closed,
        "resolution_rate": resolution_rate,
        "defect_density": defect_density,
        "defect_density_per_kloc": defect_density_per_kloc,
        "avg_resolution_time_hours": avg_res_hours,
        "avg_resolution_time_days": avg_res_days,
        "software_quality_index": software_quality_index,
        "reopened_issues_count": reopened_issues_count,
        "reopen_rate": reopen_rate,
        "total_projects": total_projects,
        "total_developers": total_developers,
        "total_testers": total_testers,
        "module_breakdown": module_breakdown,
        "monthly_trends": monthly_trends,
        "daily_trends": daily_trends,
        "weekly_trends": weekly_trends,
        "project_breakdown": project_breakdown,
        "developer_breakdown": developer_breakdown,
        "priority_breakdown": priority_counts,
        "severity_breakdown": severity_counts,
        "filters_applied": {
            "project_name": project_name or "ALL",
            "status": status or "ALL",
            "priority": priority or "ALL",
            "severity": severity or "ALL",
            "start_date": start_date,
            "end_date": end_date,
        },
    }
