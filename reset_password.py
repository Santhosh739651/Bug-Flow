from getpass import getpass

from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import User


password_hash = PasswordHash.recommended()


def reset_password():
    username = input("Enter username: ").strip()

    new_password = getpass("Enter new password: ")
    confirm_password = getpass("Confirm new password: ")

    if len(new_password) < 8:
        print("Password must contain at least 8 characters.")
        return

    if new_password != confirm_password:
        print("Passwords do not match.")
        return

    db: Session = SessionLocal()

    try:
        user = (
            db.query(User)
            .filter(User.username == username)
            .first()
        )

        if user is None:
            print("User not found.")
            return

        user.hashed_password = password_hash.hash(new_password)

        db.commit()

        print("\nPassword reset successful!")
        print("Username:", user.username)
        print("Role:", user.role)

    except Exception:
        db.rollback()
        print("Password reset failed.")
        raise

    finally:
        db.close()


if __name__ == "__main__":
    reset_password()