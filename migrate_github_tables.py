import psycopg

DATABASE_URL = "postgresql://postgres:EMSR@localhost:5432/bugflow_db"

def migrate():
    conn = psycopg.connect(DATABASE_URL)
    conn.autocommit = True
    cur = conn.cursor()

    print("Checking and applying safe GitHub database updates...")

    # 1. Update github_integrations columns
    cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name='github_integrations'")
    existing_cols = {r[0] for r in cur.fetchall()}

    if "owner" not in existing_cols:
        cur.execute("ALTER TABLE github_integrations ADD COLUMN owner VARCHAR(100) DEFAULT 'santhosh'")
        print("Added 'owner' column to github_integrations")

    if "access_token" not in existing_cols:
        cur.execute("ALTER TABLE github_integrations ADD COLUMN access_token VARCHAR(255) NULL")
        print("Added 'access_token' column to github_integrations")

    if "stars_count" not in existing_cols:
        cur.execute("ALTER TABLE github_integrations ADD COLUMN stars_count INTEGER NOT NULL DEFAULT 0")
        print("Added 'stars_count' column to github_integrations")

    if "forks_count" not in existing_cols:
        cur.execute("ALTER TABLE github_integrations ADD COLUMN forks_count INTEGER NOT NULL DEFAULT 0")
        print("Added 'forks_count' column to github_integrations")

    if "open_issues_count" not in existing_cols:
        cur.execute("ALTER TABLE github_integrations ADD COLUMN open_issues_count INTEGER NOT NULL DEFAULT 0")
        print("Added 'open_issues_count' column to github_integrations")

    if "last_synced_at" not in existing_cols:
        cur.execute("ALTER TABLE github_integrations ADD COLUMN last_synced_at TIMESTAMP WITH TIME ZONE NULL")
        print("Added 'last_synced_at' column to github_integrations")

    # 2. Update github_commits: make bug_id nullable and add branch
    cur.execute("SELECT is_nullable FROM information_schema.columns WHERE table_name='github_commits' AND column_name='bug_id'")
    row = cur.fetchone()
    if row and row[0] == 'NO':
        cur.execute("ALTER TABLE github_commits ALTER COLUMN bug_id DROP NOT NULL")
        print("Made 'bug_id' column nullable in github_commits")

    cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name='github_commits'")
    commit_cols = {r[0] for r in cur.fetchall()}
    if "branch" not in commit_cols:
        cur.execute("ALTER TABLE github_commits ADD COLUMN branch VARCHAR(100) DEFAULT 'main'")
        print("Added 'branch' column to github_commits")

    # 3. Create github_pull_requests table if not exists
    cur.execute("""
        CREATE TABLE IF NOT EXISTS github_pull_requests (
            id SERIAL PRIMARY KEY,
            pr_number INTEGER NOT NULL,
            title VARCHAR(300) NOT NULL,
            state VARCHAR(30) NOT NULL DEFAULT 'open',
            author_name VARCHAR(100) NOT NULL,
            author_avatar_url VARCHAR(500) NULL,
            source_branch VARCHAR(100) NULL,
            target_branch VARCHAR(100) NOT NULL DEFAULT 'main',
            pr_url VARCHAR(500) NULL,
            bug_id INTEGER NULL REFERENCES bugs(id) ON DELETE SET NULL,
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            merged_at TIMESTAMP WITH TIME ZONE NULL,
            closed_at TIMESTAMP WITH TIME ZONE NULL
        )
    """)
    cur.execute("CREATE INDEX IF NOT EXISTS ix_github_pull_requests_pr_number ON github_pull_requests(pr_number)")
    cur.execute("CREATE INDEX IF NOT EXISTS ix_github_pull_requests_bug_id ON github_pull_requests(bug_id)")
    print("Table github_pull_requests verified/created.")

    # 4. Create github_activities table if not exists
    cur.execute("""
        CREATE TABLE IF NOT EXISTS github_activities (
            id SERIAL PRIMARY KEY,
            activity_type VARCHAR(50) NOT NULL,
            developer VARCHAR(100) NOT NULL,
            description TEXT NOT NULL,
            status VARCHAR(50) NOT NULL DEFAULT 'Updated',
            ref_url VARCHAR(500) NULL,
            activity_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        )
    """)
    cur.execute("CREATE INDEX IF NOT EXISTS ix_github_activities_activity_type ON github_activities(activity_type)")
    cur.execute("CREATE INDEX IF NOT EXISTS ix_github_activities_activity_date ON github_activities(activity_date DESC)")
    print("Table github_activities verified/created.")

    conn.close()
    print("Migration finished successfully without any data loss!")

if __name__ == "__main__":
    migrate()
