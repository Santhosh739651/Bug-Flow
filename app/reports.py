"""
BugFlow Reports Service
Generates structured report metrics and downloadable PDF reports using ReportLab.
"""

from datetime import datetime, timezone
import io
from typing import Dict, Any, List

from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from sqlalchemy.orm import Session, noload

from app.models import Bug


def build_report_data(db: Session, report_type: str = "Issue Summary Report") -> Dict[str, Any]:
    """
    Computes real-time reporting metrics directly from PostgreSQL database.
    """
    bugs = db.query(Bug).options(noload(Bug.github_commits), noload(Bug.sprint)).all()
    total_count = len(bugs)

    # Status counts
    status_counts = {
        "Open": 0,
        "In Progress": 0,
        "Testing": 0,
        "Resolved": 0,
        "Closed": 0,
    }
    for b in bugs:
        val = b.status.value if hasattr(b.status, "value") else str(b.status)
        if val in status_counts:
            status_counts[val] += 1
        else:
            status_counts[val] = 1

    # Priority counts
    priority_counts = {
        "Critical": 0,
        "High": 0,
        "Medium": 0,
        "Low": 0,
        "P1": 0,
        "P2": 0,
        "P3": 0,
        "P4": 0,
    }
    for b in bugs:
        pval = b.priority.value if hasattr(b.priority, "value") else str(b.priority)
        if pval in priority_counts:
            priority_counts[pval] += 1
        else:
            priority_counts[pval] = 1

    # Issue Type counts (computed from real records)
    type_counts = {
        "Bug": 0,
        "Feature Request": 0,
        "Enhancement": 0,
        "Technical Debt": 0,
    }
    severity_counts = {
        "Critical": 0,
        "High": 0,
        "Medium": 0,
        "Low": 0,
    }
    project_map: Dict[str, Dict[str, Any]] = {}

    for b in bugs:
        itype = getattr(b, "issue_type", "Bug")
        if itype in type_counts:
            type_counts[itype] += 1
        else:
            type_counts[itype] = 1

        sev = getattr(b, "severity", "Medium") or "Medium"
        severity_counts[sev] = severity_counts.get(sev, 0) + 1

        mod = getattr(b, "affected_module", None) or "General"
        if mod not in project_map:
            project_map[mod] = {
                "project_name": mod,
                "total": 0,
                "open": 0,
                "in_progress": 0,
                "testing": 0,
                "resolved": 0,
                "closed": 0,
            }
        project_map[mod]["total"] += 1
        st = b.status.value if hasattr(b.status, "value") else str(b.status)
        if st == "Open":
            project_map[mod]["open"] += 1
        elif st == "In Progress":
            project_map[mod]["in_progress"] += 1
        elif st == "Testing":
            project_map[mod]["testing"] += 1
        elif st == "Resolved":
            project_map[mod]["resolved"] += 1
        elif st == "Closed":
            project_map[mod]["closed"] += 1

    # Developer assignments
    assigned_count = 0
    unassigned_count = 0
    dev_map = {}

    for b in bugs:
        if b.assigned_to:
            assigned_count += 1
            username = b.assigned_to_username or f"Dev #{b.assigned_to}"
            dev_map[username] = dev_map.get(username, 0) + 1
        else:
            unassigned_count += 1

    dev_assignment_list = [
        {"username": k, "count": v} for k, v in dev_map.items()
    ]
    dev_assignment_list.append({"username": "Unassigned", "count": unassigned_count})

    # Prepare detailed issue list
    detailed_issues: List[Dict[str, Any]] = []
    for b in bugs:
        # Check creation date from activities if available
        created_str = "—"
        if getattr(b, "created_at", None):
            created_str = b.created_at.strftime("%Y-%m-%d %H:%M")

        status_val = b.status.value if hasattr(b.status, "value") else str(b.status)
        priority_val = b.priority.value if hasattr(b.priority, "value") else str(b.priority)
        type_val = getattr(b, "issue_type", "Bug")
        assignee_val = b.assigned_to_username or "Unassigned"

        detailed_issues.append({
            "id": b.id,
            "title": b.title,
            "description": b.description or "",
            "type": type_val,
            "priority": priority_val,
            "severity": getattr(b, "severity", "Medium") or "Medium",
            "affected_module": getattr(b, "affected_module", None) or "General",
            "status": status_val,
            "assigned_to": b.assigned_to,
            "assigned_to_username": assignee_val,
            "created_date": created_str,
        })

    # Sort detailed issues based on report_type
    priority_order = {"Critical": 0, "P1": 0, "High": 1, "P2": 1, "Medium": 2, "P3": 2, "Low": 3, "P4": 3}
    status_order = {"Open": 0, "In Progress": 1, "Testing": 2, "Resolved": 3, "Closed": 4}
    type_order = {"Bug": 0, "Feature Request": 1, "Enhancement": 2, "Technical Debt": 3}

    if report_type == "Issues by Priority":
        detailed_issues.sort(key=lambda x: (priority_order.get(x["priority"], 99), -x["id"]))
    elif report_type == "Issues by Status":
        detailed_issues.sort(key=lambda x: (status_order.get(x["status"], 99), -x["id"]))
    elif report_type == "Issues by Type":
        detailed_issues.sort(key=lambda x: (type_order.get(x["type"], 99), -x["id"]))
    elif report_type == "Developer Assignment Report":
        # Assigned first, then unassigned, grouped by assignee
        detailed_issues.sort(key=lambda x: (1 if x["assigned_to_username"] == "Unassigned" else 0, x["assigned_to_username"], -x["id"]))
    else:  # "Issue Summary Report" or default
        detailed_issues.sort(key=lambda x: -x["id"])

    return {
        "report_type": report_type,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
        "summary": {
            "total_issues": total_count,
            "open_issues": status_counts.get("Open", 0),
            "in_progress_issues": status_counts.get("In Progress", 0),
            "resolved_issues": status_counts.get("Resolved", 0),
            "closed_issues": status_counts.get("Closed", 0),
            "assigned_issues": assigned_count,
            "unassigned_issues": unassigned_count,
        },
        "issues_by_status": status_counts,
        "issues_by_type": type_counts,
        "issues_by_priority": priority_counts,
        "issues_by_severity": severity_counts,
        "issues_by_developer": dev_assignment_list,
        "project_reports": sorted(project_map.values(), key=lambda x: (-x["total"], x["project_name"])),
        "issues": detailed_issues,
    }


def generate_pdf_report(report_data: Dict[str, Any], generated_by: str = "Admin") -> bytes:
    """
    Renders an enterprise-grade PDF report using ReportLab with BugFlow branding.
    """
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()

    # Custom typography styles
    title_style = ParagraphStyle(
        'BugFlowTitle',
        parent=styles['Heading1'],
        fontName='Helvetica-Bold',
        fontSize=20,
        leading=24,
        textColor=colors.HexColor('#0f172a'),
    )

    subtitle_style = ParagraphStyle(
        'BugFlowSubtitle',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        leading=14,
        textColor=colors.HexColor('#2563eb'),
    )

    meta_style = ParagraphStyle(
        'BugFlowMeta',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor('#64748b'),
    )

    section_heading = ParagraphStyle(
        'SectionHeading',
        parent=styles['Heading2'],
        fontName='Helvetica-Bold',
        fontSize=12,
        leading=16,
        textColor=colors.HexColor('#1e293b'),
        spaceBefore=10,
        spaceAfter=6,
    )

    table_header_style = ParagraphStyle(
        'TableHeader',
        fontName='Helvetica-Bold',
        fontSize=8.5,
        leading=10,
        textColor=colors.white,
    )

    cell_style = ParagraphStyle(
        'TableCell',
        fontName='Helvetica',
        fontSize=8,
        leading=10,
        textColor=colors.HexColor('#1e293b'),
    )

    cell_bold_style = ParagraphStyle(
        'TableCellBold',
        fontName='Helvetica-Bold',
        fontSize=8,
        leading=10,
        textColor=colors.HexColor('#0f172a'),
    )

    story = []

    # 1. Header Banner
    header_data = [
        [
            Paragraph("<b>BugFlow</b> Defect Tracking System", title_style),
            Paragraph(f"<b>Report Type:</b> {report_data['report_type']}<br/><b>Generated By:</b> {generated_by}<br/><b>Date:</b> {report_data['generated_at']}", meta_style),
        ]
    ]
    header_table = Table(header_data, colWidths=[320, 220])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
    ]))
    story.append(header_table)

    story.append(Paragraph("Enterprise Quality Assurance & Defect Analytics Report", subtitle_style))
    story.append(Spacer(1, 12))

    # 2. Executive KPI Summary Cards / Table
    summary = report_data["summary"]
    kpi_data = [
        ["Total Issues", "Open", "In Progress", "Resolved", "Closed", "Assigned", "Unassigned"],
        [
            str(summary["total_issues"]),
            str(summary["open_issues"]),
            str(summary["in_progress_issues"]),
            str(summary["resolved_issues"]),
            str(summary["closed_issues"]),
            str(summary["assigned_issues"]),
            str(summary["unassigned_issues"]),
        ],
    ]
    kpi_table = Table(kpi_data, colWidths=[77] * 7)
    kpi_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#0f172a')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 8),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('BACKGROUND', (0, 1), (-1, 1), colors.HexColor('#f8fafc')),
        ('FONTNAME', (0, 1), (-1, 1), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 1), (-1, 1), 12),
        ('TEXTCOLOR', (0, 1), (-1, 1), colors.HexColor('#1e40af')),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(kpi_table)
    story.append(Spacer(1, 14))

    # 3. Two-Column Breakdown (Issues by Status & Issues by Type)
    story.append(Paragraph("Category & Status Distribution", section_heading))
    status_dict = report_data["issues_by_status"]
    type_dict = report_data["issues_by_type"]
    priority_dict = report_data["issues_by_priority"]

    col1_data = [
        [Paragraph("<b>Status</b>", cell_bold_style), Paragraph("<b>Count</b>", cell_bold_style)],
        ["Open", str(status_dict.get("Open", 0))],
        ["In Progress", str(status_dict.get("In Progress", 0))],
        ["Resolved", str(status_dict.get("Resolved", 0))],
        ["Closed", str(status_dict.get("Closed", 0))],
    ]
    col2_data = [
        [Paragraph("<b>Issue Type</b>", cell_bold_style), Paragraph("<b>Count</b>", cell_bold_style)],
        ["Bug / Defect", str(type_dict.get("Bug", 0))],
        ["Feature Request", str(type_dict.get("Feature", 0))],
        ["Task", str(type_dict.get("Task", 0))],
        ["Support", str(type_dict.get("Support", 0))],
    ]

    t_status = Table(col1_data, colWidths=[170, 85])
    t_status.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e2e8f0')),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('PADDING', (0, 0), (-1, -1), 4),
    ]))

    t_type = Table(col2_data, colWidths=[170, 85])
    t_type.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e2e8f0')),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('PADDING', (0, 0), (-1, -1), 4),
    ]))

    two_col_table = Table([[t_status, t_type]], colWidths=[270, 270])
    two_col_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
    ]))
    story.append(two_col_table)
    story.append(Spacer(1, 14))

    # 4. Report Details Table
    story.append(Paragraph(f"Report Details ({len(report_data['issues'])} records)", section_heading))

    # Table columns: ID, Title, Type, Priority, Status, Assigned To, Created Date
    table_rows = [
        [
            Paragraph("<b>ID</b>", table_header_style),
            Paragraph("<b>Title</b>", table_header_style),
            Paragraph("<b>Type</b>", table_header_style),
            Paragraph("<b>Priority</b>", table_header_style),
            Paragraph("<b>Status</b>", table_header_style),
            Paragraph("<b>Assigned To</b>", table_header_style),
            Paragraph("<b>Created Date</b>", table_header_style),
        ]
    ]

    for item in report_data["issues"]:
        table_rows.append([
            Paragraph(f"#{item['id']}", cell_bold_style),
            Paragraph(item["title"][:45] + ("..." if len(item["title"]) > 45 else ""), cell_style),
            Paragraph(item["type"], cell_style),
            Paragraph(item["priority"], cell_style),
            Paragraph(item["status"], cell_style),
            Paragraph(item["assigned_to_username"], cell_style),
            Paragraph(item["created_date"], cell_style),
        ])

    detail_table = Table(table_rows, colWidths=[36, 170, 54, 60, 68, 86, 66])
    detail_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#2563eb')),
        ('ALIGN', (0, 0), (0, -1), 'CENTER'),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#e2e8f0')),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.HexColor('#ffffff'), colors.HexColor('#f8fafc')]),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))
    story.append(detail_table)

    # Footer spacer & note
    story.append(Spacer(1, 16))
    story.append(Paragraph("Generated by BugFlow Intelligent Software Defect Tracking System • Confidential", meta_style))

    doc.build(story)
    return buffer.getvalue()
