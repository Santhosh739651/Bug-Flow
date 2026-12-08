"""
Safe PostgreSQL migration for Two-Way GitHub Issues Synchronization.
Adds nullable github_issue_number and github_issue_url columns to bugs table
and creates github_issues table without modifying or deleting any existing records.
"""
from sqlalchemy import text
from app.database import engine, Base
from app.models import GitHubIssueSync


def apply_migration():
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE bugs ADD COLUMN IF NOT EXISTS github_issue_number INTEGER;"))
        conn.execute(text("ALTER TABLE bugs ADD COLUMN IF NOT EXISTS github_issue_url VARCHAR(500);"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_bugs_github_issue_number ON bugs (github_issue_number);"))
    Base.metadata.create_all(bind=engine, tables=[GitHubIssueSync.__table__])
    print("✓ Safe PostgreSQL migration completed: bugs columns & github_issues table ready.")


if __name__ == "__main__":
    apply_migration()
