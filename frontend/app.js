const API_BASE = "";
let currentAnalysis = null;
let feedbackChartInstance = null;
let languageChartInstance = null;

function getToken() {
  return localStorage.getItem("ca_token");
}

function getUser() {
  const raw = localStorage.getItem("ca_user");
  return raw ? JSON.parse(raw) : null;
}

function updateNav() {
  const user = getUser();
  const loggedIn = Boolean(getToken() && user);
  const isAdmin = loggedIn && user.role === "admin";
  document.getElementById("navHomeBtn").classList.toggle("hidden", loggedIn);
  document.getElementById("navAboutBtn").classList.toggle("hidden", loggedIn);
  document.getElementById("navContactBtn").classList.toggle("hidden", loggedIn);
  document.getElementById("navAuthBtn").classList.toggle("hidden", loggedIn);
  document.getElementById("navAdminLoginBtn").classList.toggle("hidden", loggedIn);
  document.getElementById("navBrowseBtn").classList.toggle("hidden", !loggedIn || isAdmin);
  document.getElementById("navHistoryBtn").classList.toggle("hidden", !loggedIn || isAdmin);
  document.getElementById("navAdminUsersBtn").classList.toggle("hidden", !isAdmin);
  document.getElementById("navAdminUsageBtn").classList.toggle("hidden", !isAdmin);
  document.getElementById("navAdminChartsBtn").classList.toggle("hidden", !isAdmin);
  document.getElementById("navAdminLogsBtn").classList.toggle("hidden", !isAdmin);
  document.getElementById("navLogoutBtn").classList.toggle("hidden", !loggedIn);
  const chatWidget = document.getElementById("chatbotWidget");
  if (chatWidget) chatWidget.classList.toggle("hidden", !loggedIn || isAdmin);
  if (loggedIn) {
    document.getElementById("welcomeUserTitle").textContent = `Welcome, ${user.full_name}!`;
    document.getElementById("userSkillBadge").textContent = user.skill_level || "Intermediate";
  }
}

function navigate(viewName) {
  const protectedViews = ["welcome", "browse", "localize", "rectify", "history", "admin-users", "admin-usage", "admin-charts", "admin-logs"];
  if (protectedViews.includes(viewName) && !getToken()) {
    viewName = "auth";
  }
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add("active");
  if (viewName === "history") loadHistory();
  if (viewName === "admin-users") loadAdminUsers();
  if (viewName === "admin-usage") loadAdminUsage();
  if (viewName === "admin-charts") loadAdminCharts();
  if (viewName === "admin-logs") loadAdminLogs();
}

let currentAuthMode = "user";

function openAuth(mode) {
  currentAuthMode = mode;
  navigate("auth");
  switchAuthTab("login");
  document.getElementById("loginTitle").textContent = mode === "admin" ? "🛡️ Admin Login" : "User Login";
  document.getElementById("signupSwitchRow").classList.toggle("hidden", mode === "admin");
}

function handleGetStarted() {
  if (getToken()) {
    const user = getUser();
    navigate(user && user.role === "admin" ? "admin-users" : "welcome");
  } else {
    openAuth("user");
  }
}

function switchAuthTab(tab) {
  document.getElementById("loginForm").classList.toggle("hidden", tab !== "login");
  document.getElementById("signupForm").classList.toggle("hidden", tab !== "signup");
}

function checkPasswordStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[!@#$%^&*(),.?":{}|<>_\-+=\[\]\\\/~`]/.test(pw)) score++;

  const fill = document.getElementById("strengthFill");
  const text = document.getElementById("strengthText");
  const pct = (score / 5) * 100;
  fill.style.width = `${pct}%`;
  if (score <= 2) {
    fill.style.background = "#ef4444";
    text.textContent = "Weak: Add uppercase, lowercase, numbers & symbols.";
  } else if (score <= 4) {
    fill.style.background = "#f59e0b";
    text.textContent = "Medium: Almost strong enough.";
  } else {
    fill.style.background = "#10b981";
    text.textContent = "Strong password!";
  }
}

async function handleSignup(e) {
  e.preventDefault();
  const errEl = document.getElementById("signupError");
  errEl.textContent = "";
  const payload = {
    full_name: document.getElementById("signupName").value,
    email: document.getElementById("signupEmail").value,
    skill_level: document.getElementById("signupSkill").value,
    password: document.getElementById("signupPassword").value,
  };
  try {
    const res = await fetch(`${API_BASE}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Signup failed");
    localStorage.setItem("ca_token", data.token);
    localStorage.setItem("ca_user", JSON.stringify(data.user));
    let adminStatusChartInstance = null;
let adminBarChartInstance = null;

async function loadAdminUsers() {
  const res = await fetch(`${API_BASE}/api/admin/users`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { users } = await res.json();
  document.getElementById("adminUsersBody").innerHTML = users
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.is_blocked ? "🔴 Blocked" : "🟢 Active"}</td>
      <td>${u.failed_attempts || 0}</td>
      <td>${u.last_login ? new Date(u.last_login).toLocaleString() : "Never"}</td>
      <td>
        <button class="${u.is_blocked ? "btn-success" : "btn-outline"}" style="padding:6px 12px;" onclick="toggleBlockUser(${u.id}, ${!u.is_blocked})">
          ${u.is_blocked ? "Unblock" : "Block"}
        </button>
      </td>
    </tr>`
    )
    .join("");
}

async function toggleBlockUser(userId, blocked) {
  await fetch(`${API_BASE}/api/admin/users/${userId}/block`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ blocked }),
  });
  loadAdminUsers();
}

async function loadAdminUsage() {
  const res = await fetch(`${API_BASE}/api/admin/usage`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { usage } = await res.json();
  document.getElementById("adminUsageBody").innerHTML = usage
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.total_testcases}</td>
      <td>${u.total_errors}</td>
      <td>${u.feedback_used}</td>
    </tr>`
    )
    .join("");
}

async function loadAdminCharts() {
  const res = await fetch(`${API_BASE}/api/admin/analytics`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const data = await res.json();
  document.getElementById("admTotalUsers").textContent = data.total;
  document.getElementById("admActiveUsers").textContent = data.active;
  document.getElementById("admInactiveUsers").textContent = data.inactive;
  document.getElementById("admBlockedUsers").textContent = data.blocked;

  const barCtx = document.getElementById("adminBarChart").getContext("2d");
  if (adminBarChartInstance) adminBarChartInstance.destroy();
  adminBarChartInstance = new Chart(barCtx, {
    type: "bar",
    data: {
      labels: ["🟢 Active", "🟡 Inactive", "🔴 Blocked"],
      datasets: [{
        label: "Users",
        data: [data.active, data.inactive, data.blocked],
        backgroundColor: ["#10b981", "#f59e0b", "#ef4444"],
        borderRadius: 8,
      }],
    },
    options: {
      scales: {
        x: { ticks: { color: "#94a3b8" } },
        y: { ticks: { color: "#94a3b8", stepSize: 1 }, beginAtZero: true },
      },
      plugins: { legend: { labels: { color: "#eef2ff" } } },
    },
  });
}

async function loadAdminLogs() {
  const res = await fetch(`${API_BASE}/api/admin/logs`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { logs } = await res.json();
  document.getElementById("adminLogsBody").innerHTML = logs
    .map(
      (l) => `
    <tr>
      <td>${escapeHtml(l.actor_email)}</td>
      <td><strong>${escapeHtml(l.action)}</strong></td>
      <td>${escapeHtml(l.target_email || "-")}</td>
      <td>${escapeHtml(l.details || "")}</td>
      <td>${new Date(l.created_at).toLocaleString()}</td>
    </tr>`
    )
    .join("");
}

function toggleChatbot() {
  document.getElementById("chatbotWindow").classList.toggle("hidden");
}

async function sendChatMessage(e) {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;
  const box = document.getElementById("chatbotMessages");
  box.innerHTML += `<div class="chat-msg user">${escapeHtml(msg)}</div>`;
  input.value = "";
  box.scrollTop = box.scrollHeight;

  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message: msg }),
  });
  if (res.ok) {
    const data = await res.json();
    const formatted = escapeHtml(data.reply).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    box.innerHTML += `<div class="chat-msg bot">${formatted}</div>`;
    box.scrollTop = box.scrollHeight;
  }
}

updateNav();
if (getToken() && getUser()) {
  const u = getUser();
  navigate(u.role === "admin" ? "admin-users" : "welcome");
}
    navigate(data.user.role === "admin" ? "admin-users" : "welcome");
  } catch (err) {
    errEl.textContent = err.message;
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const errEl = document.getElementById("loginError");
  errEl.textContent = "";
  const payload = {
    email: document.getElementById("loginEmail").value,
    password: document.getElementById("loginPassword").value,
  };
  try {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Login failed");
    if (currentAuthMode === "admin" && data.user.role !== "admin") {
      throw new Error("Invalid admin credentials. Admin access required.");
    }
    localStorage.setItem("ca_token", data.token);
    localStorage.setItem("ca_user", JSON.stringify(data.user));
    let adminStatusChartInstance = null;
let adminBarChartInstance = null;

async function loadAdminUsers() {
  const res = await fetch(`${API_BASE}/api/admin/users`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { users } = await res.json();
  document.getElementById("adminUsersBody").innerHTML = users
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.is_blocked ? "🔴 Blocked" : "🟢 Active"}</td>
      <td>${u.failed_attempts || 0}</td>
      <td>${u.last_login ? new Date(u.last_login).toLocaleString() : "Never"}</td>
      <td>
        <button class="${u.is_blocked ? "btn-success" : "btn-outline"}" style="padding:6px 12px;" onclick="toggleBlockUser(${u.id}, ${!u.is_blocked})">
          ${u.is_blocked ? "Unblock" : "Block"}
        </button>
      </td>
    </tr>`
    )
    .join("");
}

async function toggleBlockUser(userId, blocked) {
  await fetch(`${API_BASE}/api/admin/users/${userId}/block`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ blocked }),
  });
  loadAdminUsers();
}

async function loadAdminUsage() {
  const res = await fetch(`${API_BASE}/api/admin/usage`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { usage } = await res.json();
  document.getElementById("adminUsageBody").innerHTML = usage
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.total_testcases}</td>
      <td>${u.total_errors}</td>
      <td>${u.feedback_used}</td>
    </tr>`
    )
    .join("");
}

async function loadAdminCharts() {
  const res = await fetch(`${API_BASE}/api/admin/analytics`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const data = await res.json();
  document.getElementById("admTotalUsers").textContent = data.total;
  document.getElementById("admActiveUsers").textContent = data.active;
  document.getElementById("admInactiveUsers").textContent = data.inactive;
  document.getElementById("admBlockedUsers").textContent = data.blocked;

  const barCtx = document.getElementById("adminBarChart").getContext("2d");
  if (adminBarChartInstance) adminBarChartInstance.destroy();
  adminBarChartInstance = new Chart(barCtx, {
    type: "bar",
    data: {
      labels: ["🟢 Active", "🟡 Inactive", "🔴 Blocked"],
      datasets: [{
        label: "Users",
        data: [data.active, data.inactive, data.blocked],
        backgroundColor: ["#10b981", "#f59e0b", "#ef4444"],
        borderRadius: 8,
      }],
    },
    options: {
      scales: {
        x: { ticks: { color: "#94a3b8" } },
        y: { ticks: { color: "#94a3b8", stepSize: 1 }, beginAtZero: true },
      },
      plugins: { legend: { labels: { color: "#eef2ff" } } },
    },
  });
}

async function loadAdminLogs() {
  const res = await fetch(`${API_BASE}/api/admin/logs`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { logs } = await res.json();
  document.getElementById("adminLogsBody").innerHTML = logs
    .map(
      (l) => `
    <tr>
      <td>${escapeHtml(l.actor_email)}</td>
      <td><strong>${escapeHtml(l.action)}</strong></td>
      <td>${escapeHtml(l.target_email || "-")}</td>
      <td>${escapeHtml(l.details || "")}</td>
      <td>${new Date(l.created_at).toLocaleString()}</td>
    </tr>`
    )
    .join("");
}

function toggleChatbot() {
  document.getElementById("chatbotWindow").classList.toggle("hidden");
}

async function sendChatMessage(e) {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;
  const box = document.getElementById("chatbotMessages");
  box.innerHTML += `<div class="chat-msg user">${escapeHtml(msg)}</div>`;
  input.value = "";
  box.scrollTop = box.scrollHeight;

  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message: msg }),
  });
  if (res.ok) {
    const data = await res.json();
    const formatted = escapeHtml(data.reply).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    box.innerHTML += `<div class="chat-msg bot">${formatted}</div>`;
    box.scrollTop = box.scrollHeight;
  }
}

updateNav();
if (getToken() && getUser()) {
  const u = getUser();
  navigate(u.role === "admin" ? "admin-users" : "welcome");
}
    navigate(data.user.role === "admin" ? "admin-users" : "welcome");
  } catch (err) {
    errEl.textContent = err.message;
  }
}

function logout() {
  localStorage.removeItem("ca_token");
  localStorage.removeItem("ca_user");
  let adminStatusChartInstance = null;
let adminBarChartInstance = null;

async function loadAdminUsers() {
  const res = await fetch(`${API_BASE}/api/admin/users`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { users } = await res.json();
  document.getElementById("adminUsersBody").innerHTML = users
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.is_blocked ? "🔴 Blocked" : "🟢 Active"}</td>
      <td>${u.failed_attempts || 0}</td>
      <td>${u.last_login ? new Date(u.last_login).toLocaleString() : "Never"}</td>
      <td>
        <button class="${u.is_blocked ? "btn-success" : "btn-outline"}" style="padding:6px 12px;" onclick="toggleBlockUser(${u.id}, ${!u.is_blocked})">
          ${u.is_blocked ? "Unblock" : "Block"}
        </button>
      </td>
    </tr>`
    )
    .join("");
}

async function toggleBlockUser(userId, blocked) {
  await fetch(`${API_BASE}/api/admin/users/${userId}/block`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ blocked }),
  });
  loadAdminUsers();
}

async function loadAdminUsage() {
  const res = await fetch(`${API_BASE}/api/admin/usage`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { usage } = await res.json();
  document.getElementById("adminUsageBody").innerHTML = usage
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.total_testcases}</td>
      <td>${u.total_errors}</td>
      <td>${u.feedback_used}</td>
    </tr>`
    )
    .join("");
}

async function loadAdminCharts() {
  const res = await fetch(`${API_BASE}/api/admin/analytics`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const data = await res.json();
  document.getElementById("admTotalUsers").textContent = data.total;
  document.getElementById("admActiveUsers").textContent = data.active;
  document.getElementById("admInactiveUsers").textContent = data.inactive;
  document.getElementById("admBlockedUsers").textContent = data.blocked;

  const barCtx = document.getElementById("adminBarChart").getContext("2d");
  if (adminBarChartInstance) adminBarChartInstance.destroy();
  adminBarChartInstance = new Chart(barCtx, {
    type: "bar",
    data: {
      labels: ["🟢 Active", "🟡 Inactive", "🔴 Blocked"],
      datasets: [{
        label: "Users",
        data: [data.active, data.inactive, data.blocked],
        backgroundColor: ["#10b981", "#f59e0b", "#ef4444"],
        borderRadius: 8,
      }],
    },
    options: {
      scales: {
        x: { ticks: { color: "#94a3b8" } },
        y: { ticks: { color: "#94a3b8", stepSize: 1 }, beginAtZero: true },
      },
      plugins: { legend: { labels: { color: "#eef2ff" } } },
    },
  });
}

async function loadAdminLogs() {
  const res = await fetch(`${API_BASE}/api/admin/logs`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { logs } = await res.json();
  document.getElementById("adminLogsBody").innerHTML = logs
    .map(
      (l) => `
    <tr>
      <td>${escapeHtml(l.actor_email)}</td>
      <td><strong>${escapeHtml(l.action)}</strong></td>
      <td>${escapeHtml(l.target_email || "-")}</td>
      <td>${escapeHtml(l.details || "")}</td>
      <td>${new Date(l.created_at).toLocaleString()}</td>
    </tr>`
    )
    .join("");
}

function toggleChatbot() {
  document.getElementById("chatbotWindow").classList.toggle("hidden");
}

async function sendChatMessage(e) {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;
  const box = document.getElementById("chatbotMessages");
  box.innerHTML += `<div class="chat-msg user">${escapeHtml(msg)}</div>`;
  input.value = "";
  box.scrollTop = box.scrollHeight;

  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message: msg }),
  });
  if (res.ok) {
    const data = await res.json();
    const formatted = escapeHtml(data.reply).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    box.innerHTML += `<div class="chat-msg bot">${formatted}</div>`;
    box.scrollTop = box.scrollHeight;
  }
}

updateNav();
if (getToken() && getUser()) {
  const u = getUser();
  navigate(u.role === "admin" ? "admin-users" : "welcome");
}
  navigate("home");
}

function handleContactSubmit(e) {
  e.preventDefault();
  document.getElementById("contactStatus").textContent = "Thank you! Your message has been received.";
  e.target.reset();
}

function switchBrowseMode(mode) {
  ["file", "folder", "doc"].forEach((m) => {
    document.getElementById(`browseMode-${m}`).classList.toggle("hidden", m !== mode);
  });
  document.getElementById("wsTabFile").classList.toggle("active", mode === "file");
  document.getElementById("wsTabFolder").classList.toggle("active", mode === "folder");
  document.getElementById("wsTabDoc").classList.toggle("active", mode === "doc");
  document.getElementById("browseError").textContent = "";

  // Clear previous selections when switching modes
  if (mode !== "file") {
    document.getElementById("codeFileInput").value = "";
    document.getElementById("pasteCodeArea").value = "";
  }
  if (mode !== "folder") {
    document.getElementById("folderInput").value = "";
    document.getElementById("folderStatusText").textContent = "No folder selected";
  }
  if (mode !== "doc") {
    document.getElementById("docFileInput").value = "";
    document.getElementById("docFileName").textContent = "No document selected";
  }
}

function updateFolderStatus(input) {
  const count = input.files ? input.files.length : 0;
  document.getElementById("folderStatusText").textContent = count ? `${count} files selected` : "No folder selected";
}

function updateDocName(input) {
  const name = input.files[0] ? input.files[0].name : "No document selected";
  document.getElementById("docFileName").textContent = name;
}

async function analyzeTextOrCodeFile() {
  const errEl = document.getElementById("browseError");
  errEl.textContent = "";
  const fileInput = document.getElementById("codeFileInput");
  const folderInput = document.getElementById("folderInput");
  const pastedCode = document.getElementById("pasteCodeArea").value;
  const pasteFilename = document.getElementById("pasteFilename").value || "snippet.py";

  try {
    let res;
    if (folderInput && folderInput.files.length > 0) {
      const codeExts = [".py",".js",".jsx",".ts",".tsx",".java",".cpp",".c",".cs",".go",".rs",".php",".rb",".swift",".kt",".html",".css",".sql",".r"];
      const codeFiles = Array.from(folderInput.files).filter((f) =>
        codeExts.some((ext) => f.name.toLowerCase().endsWith(ext))
      );
      if (codeFiles.length === 0) {
        throw new Error("No valid coding files found in the selected project folder.");
      }
      const fd = new FormData();
      fd.append("file", codeFiles[0]);
      fd.append("source_type", "folder");
      res = await fetch(`${API_BASE}/api/analyze/file`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken()}` },
        body: fd,
      });
    } else if (fileInput.files.length > 0) {
      const fd = new FormData();
      fd.append("file", fileInput.files[0]);
      fd.append("source_type", "file");
      res = await fetch(`${API_BASE}/api/analyze/file`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken()}` },
        body: fd,
      });
    } else if (pastedCode.trim()) {
      res = await fetch(`${API_BASE}/api/analyze/text`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ filename: pasteFilename, code: pastedCode, source_type: "text" }),
      });
    } else {
      throw new Error("Please select a code file or paste code to analyze.");
    }

    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Analysis failed");
    fileInput.value = "";
    if (folderInput) folderInput.value = "";
    document.getElementById("folderStatusText").textContent = "No folder selected";
    document.getElementById("pasteCodeArea").value = "";
    renderAnalysisResults(data);
    navigate("localize");
  } catch (err) {
    errEl.textContent = err.message;
  }
}

async function analyzeDocFile() {
  const errEl = document.getElementById("browseError");
  errEl.textContent = "";
  const docInput = document.getElementById("docFileInput");
  if (!docInput.files.length) {
    errEl.textContent = "Please select a document (.txt, .md, .pdf, .docx) first.";
    return;
  }
  try {
    const fd = new FormData();
    fd.append("file", docInput.files[0]);
    fd.append("source_type", "doc");
    const res = await fetch(`${API_BASE}/api/analyze/file`, {
      method: "POST",
      headers: { Authorization: `Bearer ${getToken()}` },
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Document validation failed");
    docInput.value = "";
    document.getElementById("docFileName").textContent = "No document selected";
    renderAnalysisResults(data);
    navigate("localize");
  } catch (err) {
    errEl.textContent = err.message;
  }
}

function escapeHtml(str) {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderAnalysisResults(data) {
  currentAnalysis = data;
  document.getElementById("localizeMeta").textContent = `${data.filename} • ${data.validation_message}`;
  document.getElementById("detectedLangBadge").textContent = `Language: ${data.language}`;
  document.getElementById("modelUsedBadge").textContent = data.model;

  const errorLines = new Set((data.errors || []).map((e) => e.line));
  const lines = (data.code || "").split(/\r?\n/);
  const viewer = document.getElementById("localizedCodeViewer");
  viewer.innerHTML = lines
    .map((line, idx) => {
      const ln = idx + 1;
      const cls = errorLines.has(ln) ? "code-line has-error" : "code-line";
      return `<div class="${cls}"><span class="line-num">${ln}</span><span>${escapeHtml(line) || " "}</span></div>`;
    })
    .join("");

  const errList = document.getElementById("localizedErrorsList");
  if (!data.errors || data.errors.length === 0) {
    errList.innerHTML = `<div class="issue-card"><strong>No Errors Found</strong><p class="muted">Your code passed localization checks cleanly.</p></div>`;
  } else {
    errList.innerHTML = data.errors
      .map(
        (e) => `
      <div class="issue-card ${e.severity}">
        <strong>Line ${e.line} • ${e.type} (${e.severity})</strong>
        <p class="muted">${escapeHtml(e.message)}</p>
      </div>`
      )
      .join("");
  }

  // Populate Rectification & Personalized Feedback page
  document.getElementById("personalizedFeedbackText").textContent = data.personalized_feedback;
  const rectList = document.getElementById("rectificationsList");
  if (!data.rectifications || data.rectifications.length === 0) {
    rectList.innerHTML = `<div class="rect-item"><p>No rectifications needed. Keep following clean coding practices!</p></div>`;
  } else {
    rectList.innerHTML = data.rectifications
      .map(
        (r) => `
      <div class="rect-item">
        <strong>Line ${r.line}: ${escapeHtml(r.issue)}</strong>
        <p class="muted" style="margin-top:6px;">${escapeHtml(r.explanation)}</p>
        <pre><code>${escapeHtml(r.fix)}</code></pre>
      </div>`
      )
      .join("");
  }

  const usefulBtn = document.getElementById("markUsefulBtn");
  const notUsefulBtn = document.getElementById("markNotUsefulBtn");
  usefulBtn.textContent = "👍 Useful";
  notUsefulBtn.textContent = "👎 Not Useful";
  usefulBtn.disabled = false;
  notUsefulBtn.disabled = false;
}

async function markFeedbackStatus(status) {
  if (!currentAnalysis) return;
  const res = await fetch(`${API_BASE}/api/history/${currentAnalysis.history_id}/feedback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
    },
    body: JSON.stringify({ status }),
  });
  if (res.ok) {
    const usefulBtn = document.getElementById("markUsefulBtn");
    const notUsefulBtn = document.getElementById("markNotUsefulBtn");
    usefulBtn.disabled = true;
    notUsefulBtn.disabled = true;
    if (status === "useful") {
      usefulBtn.textContent = "👍 Marked Useful!";
    } else {
      notUsefulBtn.textContent = "👎 Marked Not Useful";
    }
  }
}

async function loadHistory() {
  const res = await fetch(`${API_BASE}/api/history`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!res.ok) return;
  const data = await res.json();
  const { stats, items } = data;

  document.getElementById("statChecks").textContent = stats.total_checks;
  document.getElementById("statErrors").textContent = stats.total_errors;
  document.getElementById("statUsed").textContent = stats.feedback_used;
  document.getElementById("statNotUseful").textContent = stats.feedback_not_useful;

  const tbody = document.getElementById("historyTableBody");
  tbody.innerHTML = items
    .map(
      (item) => `
    <tr>
      <td>${escapeHtml(item.filename)}</td>
      <td>${escapeHtml(item.language)}</td>
      <td>${item.error_count}</td>
      <td>${item.feedback_status === "useful" ? "👍 Useful" : (item.feedback_status === "not_useful" ? "👎 Not Useful" : "⏳ Pending")}</td>
      <td>${new Date(item.created_at).toLocaleString()}</td>
    </tr>`
    )
    .join("");

  renderCharts(stats);
}

function renderCharts(stats) {
  const summaryEl = document.getElementById("userProgressSummary");
  if (summaryEl) {
    summaryEl.textContent = `You have checked ${stats.total_checks} file(s) and localized ${stats.total_errors} error(s). You marked ${stats.feedback_used} feedback item(s) as 👍 Useful and ${stats.feedback_not_useful} as 👎 Not Useful.`;
  }

  const langCtx = document.getElementById("languageChart").getContext("2d");
  if (languageChartInstance) languageChartInstance.destroy();
  const langLabels = Object.keys(stats.languages);
  const langValues = Object.values(stats.languages);
  const palette = ["#06b6d4", "#6366f1", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#14b8a6"];
  languageChartInstance = new Chart(langCtx, {
    type: "bar",
    data: {
      labels: langLabels.length ? langLabels : ["No Data"],
      datasets: [{
        label: "Files Checked",
        data: langValues.length ? langValues : [0],
        backgroundColor: langLabels.map((_, i) => palette[i % palette.length]),
        borderRadius: 6,
      }],
    },
    options: {
      scales: {
        x: { ticks: { color: "#94a3b8" } },
        y: { ticks: { color: "#94a3b8", stepSize: 1 }, beginAtZero: true },
      },
      plugins: { legend: { labels: { color: "#eef2ff" } } },
    },
  });
}

let adminStatusChartInstance = null;
let adminBarChartInstance = null;

async function loadAdminUsers() {
  const res = await fetch(`${API_BASE}/api/admin/users`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { users } = await res.json();
  document.getElementById("adminUsersBody").innerHTML = users
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.is_blocked ? "🔴 Blocked" : "🟢 Active"}</td>
      <td>${u.failed_attempts || 0}</td>
      <td>${u.last_login ? new Date(u.last_login).toLocaleString() : "Never"}</td>
      <td>
        <button class="${u.is_blocked ? "btn-success" : "btn-outline"}" style="padding:6px 12px;" onclick="toggleBlockUser(${u.id}, ${!u.is_blocked})">
          ${u.is_blocked ? "Unblock" : "Block"}
        </button>
      </td>
    </tr>`
    )
    .join("");
}

async function toggleBlockUser(userId, blocked) {
  await fetch(`${API_BASE}/api/admin/users/${userId}/block`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ blocked }),
  });
  loadAdminUsers();
}

async function loadAdminUsage() {
  const res = await fetch(`${API_BASE}/api/admin/usage`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { usage } = await res.json();
  document.getElementById("adminUsageBody").innerHTML = usage
    .map(
      (u) => `
    <tr>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${escapeHtml(u.email)}</td>
      <td>${u.total_testcases}</td>
      <td>${u.total_errors}</td>
      <td>${u.feedback_used}</td>
    </tr>`
    )
    .join("");
}

async function loadAdminCharts() {
  const res = await fetch(`${API_BASE}/api/admin/analytics`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const data = await res.json();
  document.getElementById("admTotalUsers").textContent = data.total;
  document.getElementById("admActiveUsers").textContent = data.active;
  document.getElementById("admInactiveUsers").textContent = data.inactive;
  document.getElementById("admBlockedUsers").textContent = data.blocked;

  const barCtx = document.getElementById("adminBarChart").getContext("2d");
  if (adminBarChartInstance) adminBarChartInstance.destroy();
  adminBarChartInstance = new Chart(barCtx, {
    type: "bar",
    data: {
      labels: ["🟢 Active", "🟡 Inactive", "🔴 Blocked"],
      datasets: [{
        label: "Users",
        data: [data.active, data.inactive, data.blocked],
        backgroundColor: ["#10b981", "#f59e0b", "#ef4444"],
        borderRadius: 8,
      }],
    },
    options: {
      scales: {
        x: { ticks: { color: "#94a3b8" } },
        y: { ticks: { color: "#94a3b8", stepSize: 1 }, beginAtZero: true },
      },
      plugins: { legend: { labels: { color: "#eef2ff" } } },
    },
  });
}

async function loadAdminLogs() {
  const res = await fetch(`${API_BASE}/api/admin/logs`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  const { logs } = await res.json();
  document.getElementById("adminLogsBody").innerHTML = logs
    .map(
      (l) => `
    <tr>
      <td>${escapeHtml(l.actor_email)}</td>
      <td><strong>${escapeHtml(l.action)}</strong></td>
      <td>${escapeHtml(l.target_email || "-")}</td>
      <td>${escapeHtml(l.details || "")}</td>
      <td>${new Date(l.created_at).toLocaleString()}</td>
    </tr>`
    )
    .join("");
}

function toggleChatbot() {
  document.getElementById("chatbotWindow").classList.toggle("hidden");
}

async function sendChatMessage(e) {
  e.preventDefault();
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;
  const box = document.getElementById("chatbotMessages");
  box.innerHTML += `<div class="chat-msg user">${escapeHtml(msg)}</div>`;
  input.value = "";
  box.scrollTop = box.scrollHeight;

  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message: msg }),
  });
  if (res.ok) {
    const data = await res.json();
    const formatted = escapeHtml(data.reply).replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    box.innerHTML += `<div class="chat-msg bot">${formatted}</div>`;
    box.scrollTop = box.scrollHeight;
  }
}

updateNav();
if (getToken() && getUser()) {
  const u = getUser();
  navigate(u.role === "admin" ? "admin-users" : "welcome");
}
