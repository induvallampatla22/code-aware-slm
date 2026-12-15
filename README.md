# ⚡ CodeAware SLM

**Code-Aware Small Language Model for Error Localization & Personalized Feedback** powered by **Qwen2.5-Coder-1.5B-Instruct** (Hugging Face), **FastAPI**, **SQLite**, and **Chart.js**.

## ✨ Features
- **Multi-Language Auto-Detection**: Python, JavaScript, TypeScript, Java, C, C++, C#, Go, Rust, R, HTML, CSS, and SQL.
- **Flexible Input Modes**: Upload single code files, paste snippets, scan entire **Project Folders**, or upload **Documents** (`.docx`, `.txt`, `.md`, `.pdf`).
- **Two-Stage Analysis**:
  1. **Error Localization**: Pinpoints exact line numbers, error types, and severity.
  2. **Rectification & Personalized Feedback**: Actionable fixes tailored to `Beginner`, `Intermediate`, or `Advanced` developers, with 👍 Useful / 👎 Not Useful tracking.
- **Interactive Qwen AI Chatbot**: Floating assistant for debugging help, code suggestions, and language questions.
- **History & Visual Analytics**: Bar chart of checks by programming language and progress summary.
- **Strong Authentication & Admin Panel**:
  - PBKDF2-HMAC-SHA256 password hashing + JWT sessions.
  - 4-page Admin Panel: **Users & Block**, **Usage Monitor**, **User Visuals**, and **Admin History (Security Audit Log)** with auto-blocking after 5 failed login attempts.

## ⚙️ How It Works
1. **Authentication**: Users register/login with strong password validation (`PBKDF2-HMAC-SHA256` + `JWT`).
2. **Input & Validation**: Upload a code file, paste code, select a project folder, or upload a `.docx`/`.txt` document. The backend extracts text and validates that it contains valid programming code.
3. **Error Localization**: Auto-detects the programming language and pinpoints exact error lines, types, and severities using **Qwen2.5-Coder-1.5B-Instruct** (Hugging Face) + multi-language AST/static analysis.
4. **Rectification & Feedback**: Generates fix suggestions tailored to your skill level (`Beginner`, `Intermediate`, `Advanced`) and tracks 👍 Useful / 👎 Not Useful ratings in your **History & Charts** dashboard.
5. **Admin Governance**: Admins monitor user login status, block/unblock unauthorized accounts, track testcase usage, and review security audit logs.

## 💻 Software & Hardware Requirements
### Software Requirements
- **OS**: Windows 10/11, macOS, or Linux
- **Python**: 3.10 or higher
- **Browser**: Chrome, Edge, or Firefox (modern browser with ES6+ support)
- **Python Packages**: `fastapi`, `uvicorn`, `python-multipart`, `PyJWT` (listed in `requirements.txt`)

### Hardware Requirements
- **Processor**: Dual-core CPU (Intel i3 / Ryzen 3 or higher)
- **RAM**: 4 GB minimum (8 GB recommended)
- **Storage**: 200 MB free disk space
- **Network**: Internet connection (optional, only required for live Hugging Face `HF_TOKEN` inference and Chart.js CDN)

## 🚀 Installation & Quick Start
```powershell
# 1. Install dependencies
pip install -r requirements.txt

# 2. Start the server
cd backend
# Optional: set Hugging Face token for live Qwen2.5-Coder inference
# $env:HF_TOKEN="your_huggingface_token"
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```
Open **http://127.0.0.1:8000** in your browser.
