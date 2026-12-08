"""
Database migration script for BugFlow Milestone 2.
Non-destructive: alters tables and creates new tables without touching existing data.
"""
from sqlalchemy import text
from app.database import engine

def migrate():
    print("Starting database migration for Milestone 2...")
    with engine.begin() as conn:
        # 1. Add 'Testing' to bugstatus enum if not already present
        print("Checking bugstatus enum...")
        try:
            conn.execute(text("ALTER TYPE bugstatus ADD VALUE IF NOT EXISTS 'Testing';"))
            print("Added 'Testing' to bugstatus enum.")
        except Exception as e:
            print(f"Note on bugstatus: {e}")

        # 2. Add P1, P2, P3, P4 to bugpriority enum if not already present
        print("Checking bugpriority enum...")
        for p in ['P1', 'P2', 'P3', 'P4']:
            try:
                conn.execute(text(f"ALTER TYPE bugpriority ADD VALUE IF NOT EXISTS '{p}';"))
                print(f"Added '{p}' to bugpriority enum.")
            except Exception as e:
                print(f"Note on bugpriority {p}: {e}")

        # 3. Create sprints table
        print("Creating sprints table if not exists...")
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS sprints (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                goal TEXT,
                start_date TIMESTAMPTZ NOT NULL,
                end_date TIMESTAMPTZ NOT NULL,
                status VARCHAR(30) DEFAULT 'Active' NOT NULL,
                created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
            );
        """))

        # 4. Add new columns to bugs table
        print("Adding Milestone 2 columns to bugs table...")
        columns_to_add = [
            ("issue_type", "VARCHAR(50) DEFAULT 'Bug' NOT NULL"),
            ("severity", "VARCHAR(20) DEFAULT 'Medium' NOT NULL"),
            ("affected_module", "VARCHAR(100) DEFAULT 'General' NOT NULL"),
            ("business_impact", "VARCHAR(50) DEFAULT 'Moderate' NOT NULL"),
            ("sprint_id", "INTEGER REFERENCES sprints(id) ON DELETE SET NULL")
        ]

        for col_name, col_def in columns_to_add:
            try:
                conn.execute(text(f"""
                    DO $$ 
                    BEGIN 
                        IF NOT EXISTS (
                            SELECT 1 FROM information_schema.columns 
                            WHERE table_name='bugs' AND column_name='{col_name}'
                        ) THEN 
                            ALTER TABLE bugs ADD COLUMN {col_name} {col_def};
                        END IF; 
                    END $$;
                """))
                print(f"Column '{col_name}' verified/added in bugs.")
            except Exception as e:
                print(f"Error adding {col_name}: {e}")

        # 5. Create attachments table
        print("Creating attachments table if not exists...")
        conn.execute(text("""
            CREATE TABLE IF NOT EXISTS attachments (
                id SERIAL PRIMARY KEY,
                bug_id INTEGER NOT NULL REFERENCES bugs(id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                filename VARCHAR(255) NOT NULL,
                file_path VARCHAR(500) NOT NULL,
                file_size INTEGER NOT NULL,
                content_type VARCHAR(100),
                uploaded_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
            );
        """))

        # 6. Verify existing data count
        user_cnt = conn.execute(text("SELECT COUNT(*) FROM users;")).scalar()
        bug_cnt = conn.execute(text("SELECT COUNT(*) FROM bugs;")).scalar()
        print(f"Migration completed successfully. Preserved {user_cnt} users and {bug_cnt} bugs.")

if __name__ == "__main__":
    migrate()
