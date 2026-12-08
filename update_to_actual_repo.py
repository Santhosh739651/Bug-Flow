from app.database import SessionLocal
from app.models import GitHubIntegration, GitHubCommit, GitHubPullRequest, GitHubActivity
from datetime import datetime, timezone

def update_database():
    db = SessionLocal()
    try:
        print("Updating GitHub integration to actual repository...")
        integration = db.query(GitHubIntegration).first()
        if not integration:
            integration = GitHubIntegration(
                repo_name="Santhosh739651/Bug-Flow",
                repo_url="https://github.com/Santhosh739651/Bug-Flow",
                owner="Santhosh739651",
                default_branch="main",
                is_active=True,
                stars_count=0,
                forks_count=0,
                open_issues_count=0,
            )
            db.add(integration)
        else:
            integration.repo_name = "Santhosh739651/Bug-Flow"
            integration.repo_url = "https://github.com/Santhosh739651/Bug-Flow"
            integration.owner = "Santhosh739651"
            integration.default_branch = "main"
            integration.is_active = True
            integration.updated_at = datetime.now(timezone.utc)

        # Clean up old fake commits that pointed to santhosh/bugflow-app or antigravity/bugflow-app
        old_fake_commits = db.query(GitHubCommit).filter(
            (GitHubCommit.commit_url.like("%bugflow-app%")) |
            (GitHubCommit.commit_url.like("%santhosh/bugflow-python%"))
        ).all()
        print(f"Removing {len(old_fake_commits)} old fake test commit records...")
        for c in old_fake_commits:
            db.delete(c)

        # Clean up old fake PRs that pointed to bugflow-app
        old_fake_prs = db.query(GitHubPullRequest).filter(
            GitHubPullRequest.pr_url.like("%bugflow-app%")
        ).all()
        print(f"Removing {len(old_fake_prs)} old fake test PR records...")
        for p in old_fake_prs:
            db.delete(p)

        # Clean up old fake activities that referenced bugflow-app
        old_fake_acts = db.query(GitHubActivity).filter(
            (GitHubActivity.ref_url.like("%bugflow-app%")) |
            (GitHubActivity.description.like("%bugflow-app%"))
        ).all()
        print(f"Removing {len(old_fake_acts)} old fake test activity records...")
        for a in old_fake_acts:
            db.delete(a)

        # Log clean initial connection activity for the actual repository
        db.add(
            GitHubActivity(
                activity_type="SYNC",
                developer="Santhosh739651",
                description="Configured actual repository Santhosh739651/Bug-Flow (Default branch: main)",
                status="Connected",
                ref_url="https://github.com/Santhosh739651/Bug-Flow",
                activity_date=datetime.now(timezone.utc),
            )
        )

        db.commit()
        print("✓ Database successfully updated with Santhosh739651/Bug-Flow!")
        print("  Repo Name:", integration.repo_name)
        print("  Repo URL:", integration.repo_url)
        print("  Owner:", integration.owner)
        print("  Default Branch:", integration.default_branch)
    except Exception as e:
        db.rollback()
        print("Error updating database:", e)
        raise e
    finally:
        db.close()

if __name__ == "__main__":
    update_database()
