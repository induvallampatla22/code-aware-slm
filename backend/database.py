import sqlite3
import hashlib
import secrets
import os
from datetime import datetime, timezone

DB_PATH = os.path.join(os.path.dirname(__file__), "code_aware.db")


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_connection()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            skill_level TEXT DEFAULT 'Intermediate',
            role TEXT DEFAULT 'user',
            is_blocked INTEGER DEFAULT 0,
            failed_attempts INTEGER DEFAULT 0,
            last_login TEXT,
            created_at TEXT NOT NULL
        )
    """)
    # Ensure new columns exist if DB was already created
    for col_sql in [
        "ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'",
        "ALTER TABLE users ADD COLUMN is_blocked INTEGER DEFAULT 0",
        "ALTER TABLE users ADD COLUMN failed_attempts INTEGER DEFAULT 0",
        "ALTER TABLE users ADD COLUMN last_login TEXT",
    ]:
        try:
            cur.execute(col_sql)
        except sqlite3.OperationalError:
            pass

    cur.execute("""
        CREATE TABLE IF NOT EXISTS admin_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_email TEXT NOT NULL,
            action TEXT NOT NULL,
            target_email TEXT,
            details TEXT,
            created_at TEXT NOT NULL
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS analysis_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            filename TEXT NOT NULL,
            source_type TEXT NOT NULL,
            language TEXT NOT NULL,
            code_snippet TEXT NOT NULL,
            errors_json TEXT NOT NULL,
            rectification_json TEXT NOT NULL,
            feedback_summary TEXT NOT NULL,
            error_count INTEGER NOT NULL,
            feedback_applied INTEGER DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    """)
    conn.commit()
    # Seed default admin if not present
    admin_exists = cur.execute("SELECT id FROM users WHERE email = ?", ("admin@codeaware.ai",)).fetchone()
    if not admin_exists:
        cur.execute(
            "INSERT INTO users (full_name, email, password_hash, skill_level, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            ("System Admin", "admin@codeaware.ai", hash_password("Admin@1234"), "Advanced", "admin", datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
    conn.close()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, hex_hash = stored_hash.split("$", 1)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
        return secrets.compare_digest(dk.hex(), hex_hash)
    except Exception:
        return False
