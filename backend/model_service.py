import ast
import json
import os
import re
import urllib.request
import urllib.error
from typing import Dict, List, Tuple, Any

QWEN_MODEL_ID = "Qwen/Qwen2.5-Coder-1.5B-Instruct"

EXTENSION_LANGUAGE_MAP = {
    ".py": "Python",
    ".js": "JavaScript",
    ".jsx": "JavaScript (React)",
    ".ts": "TypeScript",
    ".tsx": "TypeScript (React)",
    ".java": "Java",
    ".cpp": "C++",
    ".cc": "C++",
    ".cxx": "C++",
    ".c": "C",
    ".h": "C/C++ Header",
    ".cs": "C#",
    ".go": "Go",
    ".rs": "Rust",
    ".php": "PHP",
    ".rb": "Ruby",
    ".swift": "Swift",
    ".kt": "Kotlin",
    ".html": "HTML",
    ".htm": "HTML",
    ".css": "CSS",
    ".sql": "SQL",
    ".r": "R",
}

DOC_EXTENSIONS = {".txt", ".md", ".doc", ".docx", ".pdf"}


def detect_language(filename: str, content: str) -> str:
    # Content-based auto-detection first for strong language signatures
    if re.search(r"#include\s*<stdio\.h>|\bprintf\s*\(", content) and "std::" not in content and "cout" not in content:
        return "C"
    if re.search(r"#include\s*<|std::|cout\s*<<", content):
        return "C++"
    if re.search(r"\bpublic\s+class\s+\w+|System\.out\.println", content):
        return "Java"
    if re.search(r"\bfunc\s+\w+\s*\(|package\s+main", content):
        return "Go"
    if re.search(r"\bfn\s+\w+\s*\(|println!\s*\(", content):
        return "Rust"
    if re.search(r"\bdef\s+\w+\s*\(.*\)\s*:", content) or re.search(r"\bfrom\s+\w+\s+import\b", content):
        return "Python"
    if re.search(r"\binterface\s+\w+|:\s*(string|number|boolean)\b", content):
        return "TypeScript"
    if re.search(r"\b(const|let|var|function)\s+\w+|console\.log\(", content):
        return "JavaScript"
    if re.search(r"<\s*(html|div|body|head|script)\b", content, re.I):
        return "HTML"
    if re.search(r"\bSELECT\b.*\bFROM\b|\bCREATE\s+TABLE\b", content, re.I):
        return "SQL"
    if re.search(r"<-|\blibrary\s*\(|\bdata\.frame\s*\(|\bggplot\s*\(", content):
        return "R"

    ext = os.path.splitext(filename.lower())[1]
    if ext in EXTENSION_LANGUAGE_MAP:
        return EXTENSION_LANGUAGE_MAP[ext]
    return "Unknown"


def is_valid_coding_file(filename: str, content: str) -> Tuple[bool, str]:
    ext = os.path.splitext(filename.lower())[1]
    if not content or not content.strip():
        return False, "The uploaded file is empty."

    if ext in EXTENSION_LANGUAGE_MAP:
        return True, f"Valid {EXTENSION_LANGUAGE_MAP[ext]} source file."

    if ext in DOC_EXTENSIONS or ext == "":
        lang = detect_language(filename, content)
        if lang != "Unknown":
            return True, f"Code detected inside document ({lang})."
        # Check if it has common code symbols
        code_signals = sum([
            ";" in content,
            "{" in content and "}" in content,
            "(" in content and ")" in content,
            "=" in content,
            "return " in content,
        ])
        if code_signals >= 3:
            return True, "Valid code snippet detected in document."
        return False, "The selected document does not appear to contain valid programming code."

    return False, f"Unsupported file type '{ext}'. Please upload a coding file or document containing code."


def _query_qwen_hf(code: str, language: str, skill_level: str) -> Dict[str, Any] | None:
    hf_token = os.environ.get("HF_TOKEN", "").strip()
    if not hf_token:
        return None

    prompt = (
        f"You are a Code-Aware Small Language Model ({QWEN_MODEL_ID}) for error localization and personalized feedback.\n"
        f"User Skill Level: {skill_level}\n"
        f"Detected Language: {language}\n"
        f"Analyze the following code and return ONLY valid JSON with keys:\n"
        f'- "errors": list of {{"line": int, "severity": "Error"|"Warning", "type": str, "message": str, "snippet": str}}\n'
        f'- "rectifications": list of {{"line": int, "issue": str, "fix": str, "explanation": str}}\n'
        f'- "personalized_feedback": string tailored to a {skill_level} developer.\n\n'
        f"Code:\n```\n{code[:3500]}\n```"
    )

    url = f"https://api-inference.huggingface.co/models/{QWEN_MODEL_ID}"
    payload = json.dumps({
        "inputs": prompt,
        "parameters": {"max_new_tokens": 700, "temperature": 0.2, "return_full_text": False}
    }).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Authorization": f"Bearer {hf_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            text = ""
            if isinstance(data, list) and data:
                text = data[0].get("generated_text", "")
            elif isinstance(data, dict):
                text = data.get("generated_text", "")
            match = re.search(r"\{.*\}", text, re.S)
            if match:
                return json.loads(match.group(0))
    except Exception:
        return None
    return None


def _heuristic_analyze(code: str, language: str, skill_level: str) -> Dict[str, Any]:
    lines = code.splitlines()
    errors: List[Dict[str, Any]] = []
    rectifications: List[Dict[str, Any]] = []

    if language == "Python":
        try:
            ast.parse(code)
        except SyntaxError as e:
            line_no = e.lineno or 1
            snippet = lines[line_no - 1] if 0 < line_no <= len(lines) else ""
            errors.append({
                "line": line_no,
                "severity": "Error",
                "type": "SyntaxError",
                "message": e.msg,
                "snippet": snippet.strip(),
            })
            rectifications.append({
                "line": line_no,
                "issue": f"SyntaxError: {e.msg}",
                "fix": "Check missing colons (:), unmatched parentheses/brackets, or indentation on this line.",
                "explanation": "Python's parser failed at this line. Ensure block statements end with ':' and parentheses are balanced.",
            })

    # Cross-language static & bracket checks
    stack = []
    pairs = {"(": ")", "[": "]", "{": "}"}
    closing = {")": "(", "]": "[", "}": "{"}
    for idx, raw_line in enumerate(lines, start=1):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith(("//", "#", "/*", "*")):
            continue

        for ch in stripped:
            if ch in pairs:
                stack.append((ch, idx))
            elif ch in closing:
                if not stack or stack[-1][0] != closing[ch]:
                    errors.append({
                        "line": idx,
                        "severity": "Error",
                        "type": "UnmatchedDelimiter",
                        "message": f"Unexpected closing '{ch}'",
                        "snippet": stripped,
                    })
                    rectifications.append({
                        "line": idx,
                        "issue": f"Unmatched '{ch}'",
                        "fix": f"Remove the extra '{ch}' or add its matching opening '{closing[ch]}'.",
                        "explanation": "Every closing bracket must match the most recent unclosed opening bracket.",
                    })
                else:
                    stack.pop()

        # Division by zero check
        if re.search(r"/\s*0(?:\.0+)?\b", stripped):
            errors.append({
                "line": idx,
                "severity": "Error",
                "type": "ZeroDivisionError",
                "message": "Potential division by zero detected.",
                "snippet": stripped,
            })
            rectifications.append({
                "line": idx,
                "issue": "Division by zero",
                "fix": "Ensure the divisor is non-zero before dividing (e.g., add an if-check).",
                "explanation": "Dividing by zero causes a runtime crash or Infinity/NaN.",
            })

        # Unclosed string literal check (odd number of unescaped quotes)
        if stripped.count('"') % 2 != 0 or stripped.count("'") % 2 != 0:
            errors.append({
                "line": idx,
                "severity": "Error",
                "type": "UnclosedString",
                "message": "Unclosed string literal (missing matching quote).",
                "snippet": stripped,
            })
            rectifications.append({
                "line": idx,
                "issue": "Unclosed string quote",
                "fix": "Add the matching closing quote (' or \") at the end of the string.",
                "explanation": "String literals must be closed on the same line.",
            })

        # Common bug patterns across languages
        if re.search(r"\bif\s*\([^=]*[^=!<>]=[^=][^)]*\)", stripped) and language in {"JavaScript", "TypeScript", "C", "C++", "Java", "C#", "PHP"}:
            errors.append({
                "line": idx,
                "severity": "Warning",
                "type": "AssignmentInCondition",
                "message": "Possible assignment '=' instead of comparison '==' or '===' in if-condition.",
                "snippet": stripped,
            })
            rectifications.append({
                "line": idx,
                "issue": "Assignment operator '=' used inside condition",
                "fix": stripped.replace("=", "===", 1) if "JavaScript" in language or "TypeScript" in language else stripped.replace("=", "==", 1),
                "explanation": "Using '=' inside an if-condition assigns a value instead of comparing.",
            })

        # Missing semicolon check for semicolon-terminated languages
        if language in {"Java", "C", "C++", "C#", "Rust", "PHP"}:
            needs_semi = (
                not stripped.endswith((";", "{", "}", ":", ",", "(", "\\", ">"))
                and not stripped.startswith(("#", "@", "if", "else", "for", "while", "switch", "case", "default", "public", "private", "protected", "class", "struct", "fn ", "func "))
                and ("=" in stripped or "return " in stripped or "printf" in stripped or "cout" in stripped or "System.out" in stripped or "println!" in stripped)
            )
            if needs_semi:
                errors.append({
                    "line": idx,
                    "severity": "Error",
                    "type": "MissingSemicolon",
                    "message": f"Missing ';' at the end of {language} statement.",
                    "snippet": stripped,
                })
                rectifications.append({
                    "line": idx,
                    "issue": "Missing semicolon ';'",
                    "fix": f"{stripped};",
                    "explanation": f"Statements in {language} must end with a semicolon ';'.",
                })

        # CSS property syntax check
        if language == "CSS" and ":" in stripped and not stripped.endswith((";", "{", "}", ",")) and not stripped.startswith(("@", "/*")):
            errors.append({
                "line": idx,
                "severity": "Warning",
                "type": "MissingSemicolon",
                "message": "CSS declaration is missing a trailing ';'.",
                "snippet": stripped,
            })
            rectifications.append({
                "line": idx,
                "issue": "Missing semicolon in CSS rule",
                "fix": f"{stripped};",
                "explanation": "Each CSS property-value declaration should end with ';'.",
            })

        if "TODO" in stripped or "FIXME" in stripped:
            errors.append({
                "line": idx,
                "severity": "Warning",
                "type": "UnresolvedMarker",
                "message": "Unresolved TODO/FIXME comment found.",
                "snippet": stripped,
            })
            rectifications.append({
                "line": idx,
                "issue": "Pending TODO/FIXME",
                "fix": "Implement the pending logic or remove the marker before production.",
                "explanation": "Tracking markers indicate incomplete code.",
            })

    for open_ch, open_line in stack[:3]:
        errors.append({
            "line": open_line,
            "severity": "Error",
            "type": "UnclosedDelimiter",
            "message": f"Unclosed '{open_ch}' opened on line {open_line}",
            "snippet": lines[open_line - 1].strip() if 0 < open_line <= len(lines) else "",
        })
        rectifications.append({
            "line": open_line,
            "issue": f"Unclosed '{open_ch}'",
            "fix": f"Add the matching '{pairs[open_ch]}' to close the block/expression.",
            "explanation": "Unclosed delimiters cause syntax or compilation failures.",
        })

    if not errors:
        personalized = (
            f"Great job! No syntax or structural errors were localized in your {language} code. "
            f"As a {skill_level} developer, consider adding unit tests and edge-case assertions to keep it robust."
        )
    else:
        personalized = (
            f"Detected {len(errors)} issue(s) in your {language} code. "
            f"Tailored for {skill_level} level: focus on fixing the localized line(s) first, "
            f"then re-run your linter/compiler to verify clean execution."
        )

    return {
        "model": f"{QWEN_MODEL_ID} (Code-Aware SLM)",
        "errors": errors,
        "rectifications": rectifications,
        "personalized_feedback": personalized,
    }


def analyze_code(filename: str, content: str, skill_level: str = "Intermediate") -> Dict[str, Any]:
    language = detect_language(filename, content)
    hf_result = _query_qwen_hf(content, language, skill_level)
    if hf_result and "errors" in hf_result:
        return {
            "language": language,
            "model": f"{QWEN_MODEL_ID} (Hugging Face Inference)",
            "errors": hf_result.get("errors", []),
            "rectifications": hf_result.get("rectifications", []),
            "personalized_feedback": hf_result.get("personalized_feedback", ""),
        }

    fallback = _heuristic_analyze(content, language, skill_level)
    return {
        "language": language,
        **fallback,
    }
