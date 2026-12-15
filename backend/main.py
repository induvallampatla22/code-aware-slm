import io
import json
import os
import re
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from database import get_connection, hash_password, init_db, verify_password
from model_service import analyze_code, is_valid_coding_file

SECRET_KEY = os.environ.get("CODE_AWARE_SECRET", "code-aware-slm-qwen-secret-key-2026")
ALGORITHM = "HS256"

app = FastAPI(title="Code-Aware SLM (Qwen) - Error Localization & Feedback")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

security = HTTPBearer()


@app.on_event("startup")
def on_startup():
    init_db()


class SignupRequest(BaseModel):
    full_name: str
    email: str
    password: str
    skill_level: str = "Intermediate"


class LoginRequest(BaseModel):
    email: str
    password: str


class TextAnalyzeRequest(BaseModel):
    filename: str = "snippet.py"
    code: str
    source_type: str = "text"


class FeedbackActionRequest(BaseModel):
    status: str = "useful"  # "useful" | "not_useful"


class ChatRequest(BaseModel):
    message: str


def validate_strong_password(password: str) -> Optional[str]:
    if len(password) < 8:
        return "Password must be at least 8 characters long."
    if not re.search(r"[A-Z]", password):
        return "Password must include at least one uppercase letter."
    if not re.search(r"[a-z]", password):
        return "Password must include at least one lowercase letter."
    if not re.search(r"\d", password):
        return "Password must include at least one digit."
    if not re.search(r"[!@#$%^&*(),.?\":{}|<>_\-+=\[\]\\\/~`]", password):
        return "Password must include at least one special character."
    return None


def create_token(user_id: int, email: str, full_name: str, skill_level: str, role: str = "user") -> str:
    payload = {
        "sub": str(user_id),
        "email": email,
        "full_name": full_name,
        "skill_level": skill_level,
        "role": role,
        "exp": datetime.now(timezone.utc) + timedelta(hours=24),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    token = credentials.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        return {
            "id": int(payload["sub"]),
            "email": payload["email"],
            "full_name": payload["full_name"],
            "skill_level": payload.get("skill_level", "Intermediate"),
            "role": payload.get("role", "user"),
        }
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired. Please login again.")
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.")


def get_current_admin(user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required.")
    return user


def log_audit(actor_email: str, action: str, target_email: str = "", details: str = ""):
    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO admin_audit_logs (actor_email, action, target_email, details, created_at) VALUES (?, ?, ?, ?, ?)",
        (actor_email, action, target_email, details, datetime.now(timezone.utc).isoformat()),
    )
    conn.commit()
    conn.close()


@app.post("/api/auth/signup")
def signup(req: SignupRequest):
    if not req.full_name.strip():
        raise HTTPException(status_code=400, detail="Full name is required.")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", req.email.strip()):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    pw_err = validate_strong_password(req.password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)

    conn = get_connection()
    cur = conn.cursor()
    existing = cur.execute("SELECT id FROM users WHERE email = ?", (req.email.strip().lower(),)).fetchone()
    if existing:
        conn.close()
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    pw_hash = hash_password(req.password)
    now = datetime.now(timezone.utc).isoformat()
    cur.execute(
        "INSERT INTO users (full_name, email, password_hash, skill_level, created_at) VALUES (?, ?, ?, ?, ?)",
        (req.full_name.strip(), req.email.strip().lower(), pw_hash, req.skill_level, now),
    )
    conn.commit()
    user_id = cur.lastrowid
    conn.close()

    token = create_token(user_id, req.email.strip().lower(), req.full_name.strip(), req.skill_level)
    return {
        "message": "Account created successfully!",
        "token": token,
        "user": {
            "id": user_id,
            "full_name": req.full_name.strip(),
            "email": req.email.strip().lower(),
            "skill_level": req.skill_level,
        },
    }


@app.post("/api/auth/login")
def login(req: LoginRequest):
    email = req.email.strip().lower()
    conn = get_connection()
    cur = conn.cursor()
    user = cur.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()

    if not user:
        conn.close()
        log_audit(email, "FAILED_LOGIN", email, "Unknown email attempted login")
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    if user["is_blocked"]:
        conn.close()
        log_audit(email, "BLOCKED_LOGIN_ATTEMPT", email, "Blocked account attempted login")
        raise HTTPException(status_code=403, detail="Your account has been blocked by Admin due to unauthorized/suspicious activity.")

    if not verify_password(req.password, user["password_hash"]):
        attempts = (user["failed_attempts"] or 0) + 1
        auto_block = 1 if attempts >= 5 and user["role"] != "admin" else 0
        cur.execute("UPDATE users SET failed_attempts = ?, is_blocked = ? WHERE id = ?", (attempts, auto_block, user["id"]))
        conn.commit()
        conn.close()
        if auto_block:
            log_audit("system", "AUTO_BLOCKED", email, f"Auto-blocked after {attempts} failed login attempts")
            raise HTTPException(status_code=403, detail="Account auto-blocked after 5 failed login attempts.")
        log_audit(email, "FAILED_LOGIN", email, f"Invalid password (attempt {attempts})")
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    now = datetime.now(timezone.utc).isoformat()
    cur.execute("UPDATE users SET failed_attempts = 0, last_login = ? WHERE id = ?", (now, user["id"]))
    conn.commit()
    conn.close()
    log_audit(email, "LOGIN_SUCCESS", email, f"Role: {user['role']}")

    token = create_token(user["id"], user["email"], user["full_name"], user["skill_level"], user["role"] or "user")
    return {
        "message": f"Welcome {user['full_name']}!",
        "token": token,
        "user": {
            "id": user["id"],
            "full_name": user["full_name"],
            "email": user["email"],
            "skill_level": user["skill_level"],
            "role": user["role"] or "user",
        },
    }


@app.get("/api/auth/me")
def me(user=Depends(get_current_user)):
    return {"user": user}


def _save_and_return_analysis(user: dict, filename: str, source_type: str, content: str):
    valid, reason = is_valid_coding_file(filename, content)
    if not valid:
        raise HTTPException(status_code=400, detail=reason)

    result = analyze_code(filename, content, user.get("skill_level", "Intermediate"))
    now = datetime.now(timezone.utc).isoformat()

    conn = get_connection()
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO analysis_history
        (user_id, filename, source_type, language, code_snippet, errors_json, rectification_json, feedback_summary, error_count, feedback_applied, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        """,
        (
            user["id"],
            filename,
            source_type,
            result["language"],
            content[:8000],
            json.dumps(result["errors"]),
            json.dumps(result["rectifications"]),
            result["personalized_feedback"],
            len(result["errors"]),
            now,
        ),
    )
    conn.commit()
    history_id = cur.lastrowid
    conn.close()

    return {
        "history_id": history_id,
        "filename": filename,
        "validation_message": reason,
        "code": content,
        **result,
    }


@app.post("/api/analyze/text")
def analyze_text(req: TextAnalyzeRequest, user=Depends(get_current_user)):
    return _save_and_return_analysis(user, req.filename, req.source_type, req.code)


def extract_text_from_upload(filename: str, raw_bytes: bytes) -> str:
    ext = os.path.splitext((filename or "").lower())[1]
    if ext == ".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                xml_content = zf.read("word/document.xml")
            root = ET.fromstring(xml_content)
            paragraphs = []
            for p in root.iter():
                if p.tag.endswith("}p"):
                    texts = [t.text for t in p.iter() if t.tag.endswith("}t") and t.text]
                    if texts:
                        paragraphs.append("".join(texts))
            return "\n".join(paragraphs)
        except Exception:
            pass
    try:
        return raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return raw_bytes.decode("latin-1", errors="ignore")


@app.post("/api/analyze/file")
async def analyze_file(
    file: UploadFile = File(...),
    source_type: str = Form("file"),
    user=Depends(get_current_user),
):
    raw_bytes = await file.read()
    content = extract_text_from_upload(file.filename or "uploaded_file.txt", raw_bytes)
    return _save_and_return_analysis(user, file.filename or "uploaded_file.txt", source_type, content)


@app.post("/api/history/{history_id}/feedback")
def mark_feedback_used(history_id: int, req: FeedbackActionRequest, user=Depends(get_current_user)):
    conn = get_connection()
    cur = conn.cursor()
    row = cur.execute(
        "SELECT id FROM analysis_history WHERE id = ? AND user_id = ?",
        (history_id, user["id"]),
    ).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="History record not found.")

    val = 1 if req.status == "useful" else (-1 if req.status == "not_useful" else 0)
    cur.execute(
        "UPDATE analysis_history SET feedback_applied = ? WHERE id = ?",
        (val, history_id),
    )
    conn.commit()
    conn.close()
    return {"message": "Feedback status updated.", "history_id": history_id, "status": req.status}


@app.get("/api/history")
def get_history(user=Depends(get_current_user)):
    conn = get_connection()
    cur = conn.cursor()
    rows = cur.execute(
        "SELECT * FROM analysis_history WHERE user_id = ? ORDER BY id DESC",
        (user["id"],),
    ).fetchall()
    conn.close()

    items = []
    lang_counts = {}
    total_errors = 0
    feedback_used = 0
    feedback_not_useful = 0
    for r in rows:
        lang = r["language"]
        lang_counts[lang] = lang_counts.get(lang, 0) + 1
        total_errors += r["error_count"]
        fb_val = r["feedback_applied"]
        if fb_val == 1:
            feedback_used += 1
        elif fb_val == -1:
            feedback_not_useful += 1
        items.append({
            "id": r["id"],
            "filename": r["filename"],
            "source_type": r["source_type"],
            "language": lang,
            "error_count": r["error_count"],
            "feedback_status": "useful" if fb_val == 1 else ("not_useful" if fb_val == -1 else "pending"),
            "feedback_summary": r["feedback_summary"],
            "errors": json.loads(r["errors_json"]),
            "rectifications": json.loads(r["rectification_json"]),
            "created_at": r["created_at"],
        })

    return {
        "items": items,
        "stats": {
            "total_checks": len(items),
            "total_errors": total_errors,
            "feedback_used": feedback_used,
            "feedback_not_useful": feedback_not_useful,
            "feedback_pending": len(items) - feedback_used - feedback_not_useful,
            "languages": lang_counts,
        },
    }


@app.get("/api/admin/users")
def admin_list_users(admin=Depends(get_current_admin)):
    conn = get_connection()
    rows = conn.execute(
        "SELECT id, full_name, email, skill_level, role, is_blocked, failed_attempts, last_login, created_at FROM users WHERE role != 'admin' ORDER BY id DESC"
    ).fetchall()
    conn.close()
    return {"users": [dict(r) for r in rows]}


class BlockUserRequest(BaseModel):
    blocked: bool


@app.post("/api/admin/users/{user_id}/block")
def admin_toggle_block(user_id: int, req: BlockUserRequest, admin=Depends(get_current_admin)):
    conn = get_connection()
    cur = conn.cursor()
    target = cur.execute("SELECT email, role FROM users WHERE id = ?", (user_id,)).fetchone()
    if not target or target["role"] == "admin":
        conn.close()
        raise HTTPException(status_code=404, detail="User not found.")
    cur.execute("UPDATE users SET is_blocked = ?, failed_attempts = 0 WHERE id = ?", (1 if req.blocked else 0, user_id))
    conn.commit()
    conn.close()
    action = "ADMIN_BLOCK_USER" if req.blocked else "ADMIN_UNBLOCK_USER"
    log_audit(admin["email"], action, target["email"], f"User {'blocked' if req.blocked else 'unblocked'} by admin")
    return {"message": f"User {'blocked' if req.blocked else 'unblocked'} successfully."}


@app.get("/api/admin/usage")
def admin_usage_monitor(admin=Depends(get_current_admin)):
    conn = get_connection()
    rows = conn.execute("""
        SELECT u.id, u.full_name, u.email, u.is_blocked,
               COUNT(h.id) AS total_testcases,
               COALESCE(SUM(h.error_count), 0) AS total_errors,
               COALESCE(SUM(CASE WHEN h.feedback_applied = 1 THEN 1 ELSE 0 END), 0) AS feedback_used
        FROM users u
        LEFT JOIN analysis_history h ON u.id = h.user_id
        WHERE u.role != 'admin'
        GROUP BY u.id
        ORDER BY total_testcases DESC
    """).fetchall()
    conn.close()
    return {"usage": [dict(r) for r in rows]}


@app.get("/api/admin/analytics")
def admin_analytics(admin=Depends(get_current_admin)):
    conn = get_connection()
    rows = conn.execute("SELECT is_blocked, last_login FROM users WHERE role != 'admin'").fetchall()
    conn.close()
    active = sum(1 for r in rows if not r["is_blocked"] and r["last_login"])
    inactive = sum(1 for r in rows if not r["is_blocked"] and not r["last_login"])
    blocked = sum(1 for r in rows if r["is_blocked"])
    return {"active": active, "inactive": inactive, "blocked": blocked, "total": len(rows)}


@app.get("/api/admin/logs")
def admin_audit_logs(admin=Depends(get_current_admin)):
    conn = get_connection()
    rows = conn.execute("SELECT * FROM admin_audit_logs ORDER BY id DESC LIMIT 100").fetchall()
    conn.close()
    return {"logs": [dict(r) for r in rows]}


@app.post("/api/chat")
def chat_with_qwen(req: ChatRequest, user=Depends(get_current_user)):
    msg = req.message.strip()
    if not msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    # Try live Qwen2.5-Coder on Hugging Face if HF_TOKEN is configured
    hf_token = os.environ.get("HF_TOKEN", "").strip()
    if hf_token:
        import urllib.request
        url = "https://api-inference.huggingface.co/models/Qwen/Qwen2.5-Coder-1.5B-Instruct"
        prompt = f"You are a helpful, friendly coding assistant. Answer concisely with emojis.\nUser: {msg}\nAssistant:"
        payload = json.dumps({"inputs": prompt, "parameters": {"max_new_tokens": 250, "temperature": 0.4, "return_full_text": False}}).encode("utf-8")
        hreq = urllib.request.Request(url, data=payload, headers={"Authorization": f"Bearer {hf_token}", "Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(hreq, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if isinstance(data, list) and data and data[0].get("generated_text"):
                    return {"reply": data[0]["generated_text"].strip()}
        except Exception:
            pass

    low = msg.lower()
    if any(k in low for k in ["hi", "hello", "hey"]):
        reply = f"👋 Hey {user['full_name']}! I'm your **CodeAware Qwen Assistant** 🤖. Ask me about any programming error, code suggestion, or language!"
    elif any(k in low for k in ["loop", "for ", "while "]):
        reply = "🔁 **Loops Tip:**\n• Use `for` when you know the iteration count or are looping over items.\n• Use `while` when looping until a condition changes (always update the condition to avoid infinite loops! ⚠️)."
    elif any(k in low for k in ["function", "def ", "method"]):
        reply = "🧩 **Functions Tip:**\nKeep each function focused on one task, give it a clear name, and return values instead of mutating globals. ✨"
    elif any(k in low for k in ["error", "bug", "fix", "syntax", "exception", "null", "undefined"]):
        reply = "🔍 **Debugging Steps:**\n1. Check the exact line highlighted in **Step 1: Error Localization** 🎯.\n2. Look for missing `:`, `;`, or unmatched brackets `() {} []` 🧩.\n3. Paste your code in **My Workspace** and I'll pinpoint the exact fix! 🛠️"
    elif any(k in low for k in ["suggest", "improve", "best practice", "clean", "optimize"]):
        reply = "💡 **Code Improvement Suggestions:**\n• Keep functions small & single-purpose ⚡\n• Use meaningful variable names 📝\n• Add error handling (`try/except` or `try/catch`) 🛡️\n• Write unit tests for edge cases ✅"
    elif "r program" in low or "what is r" in low or re.search(r"\br\b", low):
        reply = "📊 **R Programming Language:**\nR is a popular language for **statistical computing, data analysis, and data visualization** 📈. It uses `<-` for assignment (e.g., `x <- 10`) and libraries like `ggplot2` and `dplyr`! 🚀"
    elif "python" in low:
        reply = "🐍 **Python:**\nPython is a high-level, beginner-friendly language known for **AI/ML, web backends, and automation** ⚡. It uses indentation for code blocks! ✨"
    elif "javascript" in low or "react" in low:
        reply = "🌐 **JavaScript:**\nJavaScript powers **interactive web pages, React/Vue frontends, and Node.js backends** 🚀. Use `const` and `let` instead of `var`! 💡"
    elif "java" in low or "c++" in low or "sql" in low:
        reply = "💻 **Multi-Language Support:** CodeAware SLM supports **Python, JavaScript, TypeScript, Java, C, C++, C#, Go, Rust, R, HTML, CSS, and SQL** 🚀. Upload a file, project folder, or doc in **My Workspace** to analyze it! 📂"
    else:
        reply = f"🤖 Here's a helpful tip for **{msg[:45]}**:\n✨ Break the problem into small steps, test with sample inputs, and use **My Workspace** to run **Qwen2.5-Coder** error localization on your code! 🚀"

    return {"reply": reply}


FRONTEND_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend")
if os.path.isdir(FRONTEND_DIR):
    app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/")
def serve_index():
    index_path = os.path.join(FRONTEND_DIR, "index.html")
    if os.path.isfile(index_path):
        return FileResponse(index_path)
    return {"status": "Backend running. Frontend not found."}
