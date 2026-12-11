// 账号与登录：连接状态、登录设置、表单提交、同步结果回调，从 app.js 拆出。

let connection = "";
let accountStatus = "";
let accountAuthenticated = false;
let accountSubmitted = false;
let accountQuiet = false;
let nativeResult;
const providers = {
  account: {label: "学校账号", user: "学号", icon: "grid", purpose: "同步本学期课表", progress: "正在同步课表…", success: "课表已同步"},
  grades: {label: "学校账号", user: "学号", icon: "book", purpose: "查询入学以来的本人有效成绩", progress: "正在同步成绩…", success: "成绩已同步"},
  curriculum: {label: "学校账号", progress: "正在检索培养方案…", success: "培养方案已获取"},
  classroom: {label: "学校教务", success: "查询完成"},
  chaoxing: {label: "学习通", user: "手机号", icon: "book", purpose: "同步本学期的待做作业", progress: "正在同步作业…", success: "作业已同步"},
  "school-cookie": {label: "学校账号", user: "学号", icon: "profile", purpose: "同步姓名与学号", progress: "正在同步学校账号…", success: "学校账号已同步"},
  "learning-cookie": {label: "学习通", progress: "正在更新 Cookie…", success: "学习通 Cookie 已更新"},
};
const learningKind = kind => kind === "chaoxing" || kind === "learning-cookie";

function learningCredentialStatus() {
  try { return window.CampusAccount?.learningCredentialStatus?.() || 0; }
  catch { return 0; }
}
function schoolCredentialStatus() {
  try { return window.CampusAccount?.schoolCredentialStatus?.() || 0; }
  catch { return 0; }
}
function passwordSetting(kind, label, status, available) {
  return '<label class="setting-row profile-row profile-toggle login-password-toggle">' +
    '<span class="profile-row-text"><strong id="remember-' + kind + '-label">' + label + '</strong>' +
    '<small>' + (status & 1 ? (status & 2 ? "已加密保存 · 会话失效时自动续登" : "已加密保存 · 自动续登未启用") :
      status & 4 ? "已开启 · 等下次密码登录后保存" : "已关闭 · 不保存密码") + '</small></span>' +
    '<input id="remember-' + kind + '" type="checkbox" role="switch" aria-labelledby="remember-' + kind +
    '-label"' + (status & 5 ? " checked" : "") + (available ? "" : " disabled") + '></label>';
}
function showLoginSettings() {
  if (tab !== "profile") return;
  const status = learningCredentialStatus(), school = schoolCredentialStatus(), enabled = !connection && !loggingOut;
  const resume = (value, label, action) => (value & 3) === 1 && enabled ? btn(label, action) : "";
  const vaultOptions = nativeApp ? '<h3>本机密码</h3><p>记住密码后，使用服务时若会话失效，自动续登一次。遇到安全验证需要手动处理。</p>' +
    passwordSetting("learning", "保存学习通密码", status, enabled) +
    resume(status, "恢复学习通续登", "resume-learning-login") +
    passwordSetting("school", "保存学校统一认证密码", school, enabled) +
    resume(school, "恢复学校续登", "resume-school-login") +
    (enabled && validSchoolAccount(activeSchoolAccount) ? btn("重新输入校园密码", "school-password-reenter") : "") : "";
  openSheet("登录设置", vaultOptions + '<h3>登录会话（Cookie）</h3>' +
    profileRow("school-cookie", "grid", "blue", "更新学校 Cookie", "检查学校统一认证会话", !enabled) +
    profileRow("learning-cookie", "book", "teal", "更新学习通 Cookie", "检查学习通会话", !enabled) +
    syncCard("school-cookie", true) + syncCard("learning-cookie", true));
}
// 密码默认保存：除非用户自己关过（记住 nynu-remember-off-*），否则一律勾上。
function rememberDefault(kind, saved) {
  if (saved & 5) return true;
  try { return localStorage.getItem("nynu-remember-off-" + kind) !== "1"; } catch { return true; }
}

function accountForm(kind, issue = "", savedAccount = "", full = false, catalog = false) {
  const status = (kind === "account" ? schoolCredentialStatus() : learningCredentialStatus()) & 5;
  const remember = rememberDefault(kind === "account" ? "school" : "learning", status);
  if (!learningKind(kind)) {
    const origin = tab;
    if (connection) queueMicrotask(() => {
      if (tab === origin && !connection) openSchoolLogin(issue, savedAccount);
    });
    else openSchoolLogin(issue,savedAccount);
    return;
  }
  const provider = providers[kind];
  const d = $("dialog");
  $("sheet").innerHTML = `<form class="account-form" data-provider="${kind}" data-full="${full ? 1 : 0}" data-catalog="${catalog ? 1 : 0}">
    <div class="account-head"><span class="account-icon">${icon(provider.icon)}</span><button type="button" class="sheet-close" aria-label="关闭" data-act="close">×</button></div>
    <h2>登录${provider.label}</h2><p>${provider.purpose}</p>
    <label>${provider.user}<input name="account" required maxlength="128" autocomplete="username" inputmode="${kind === "chaoxing" ? "tel" : "text"}" value="${esc(savedAccount)}"></label>
    <label>密码<input name="password" type="password" required maxlength="256" autocomplete="current-password"></label>
    ${issue ? '<p class="account-error" role="alert">' + esc(issue) + '</p>' : ''}
    ${nativeApp && (kind === "chaoxing" || kind === "account")
      ? '<label class="setting-row profile-row profile-toggle remember-learning"><span>记住密码（加密保存在本机）</span><input name="rememberLearning" type="checkbox" role="switch"' +
        (remember ? ' checked' : '') + '></label>' : ''}
    <button type="submit" class="account-submit">${catalog ? "登录并选择课程" : "登录并同步"}</button>
    ${kind === "chaoxing" && (learningCredentialStatus() & 1)
      ? '<button type="button" class="tinybtn" data-act="learning-use-saved">用已保存凭据重新登录</button>' : ''}
    ${kind === "account" && (schoolCredentialStatus() & 1)
      ? '<button type="button" class="tinybtn" data-act="school-use-saved">用已保存凭据登录学校</button>' : ''}
    </form>`;
  showSheetDialog(d, "login-" + kind);
}
document.addEventListener("submit", event => {
  const form = event.target;
  if (form.matches(".classroom-form")) {
    event.preventDefault();
    classrooms.request("search");
    return;
  }
  if (form.matches(".water-login-form")) {
    event.preventDefault();
    water.action("water-login");
    return;
  }
  if (form.matches("[data-lib-search]")) {
    event.preventDefault();
    void library.search(true);
    return;
  }
  if (!form.matches(".account-form")) return;
  event.preventDefault();
  const data = {account: form.elements.account.value.trim(), password: form.elements.password.value};
  if (!data.account || !data.password) return;
  if (form.elements.rememberLearning?.checked) data.remember = true;
  if (form.matches("[data-school-page]")) {
    form.reset();
    void submitSchoolPage(data);
    return;
  }
  form.reset();
  $("dialog").close();
  runAccount(form.dataset.provider, data, false, form.dataset.full === "1", false, form.dataset.catalog === "1");
});

async function openAccount(kind, quiet = false, full = false) {
  if (kind === "account" && tab !== "profile") return;
  if (connection || loggingOut) {
    if (!quiet && connection && !syncProgressProfileOnly(connection)) notice(accountStatus, 0);
    return;
  }
  const learning = learningKind(kind);
  const needsLogin = loginRequired.has(learning ? "learning" : "school");
  const linked = learning ? learningConnected : validSchoolAccount(activeSchoolAccount);
  const canResume = nativeApp && (learning ? learningCredentialStatus() & 2 :
    linked && (schoolCredentialStatus() & 2));
  if (!quiet && (needsLogin || !linked) && !canResume) {
    const formKind = learning ? "chaoxing" : kind;
    // First learning login: fetch the course catalog and open “要同步的课程” instead of login settings.
    const firstLearningLogin = learning && !savedHomeworkSelection() && learningCatalog.length === 0;
    accountForm(formKind, needsLogin && linked ? "会话已失效，请重新登录" : "", learning ? "" : activeSchoolAccount || "", full, firstLearningLogin);
    return;
  }
  return runAccount(kind, null, quiet, full);
}

async function desktopSync(kind, credentials) {
  const route = learningKind(kind) ? "chaoxing" : "account";
  const deadline = Date.now() + 240000;
  async function call(action, payload, job) {
    const response = await fetch("/" + route + "/" + action, {
      method: "POST", headers: {"Content-Type": "application/json", ...(job ? {Authorization: "Bearer " + job} : {})},
      body: JSON.stringify(payload || {}), signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || "服务暂不可用，请稍后重试");
      error.auth = response.status === 401;
      throw error;
    }
    return data;
  }
  const expectedAccount = !credentials && route === "account" && validSchoolAccount(activeSchoolAccount)
    ? activeSchoolAccount : "";
  const {job, stage} = await call(credentials ? "connect" : "refresh", {
    ...credentials, purpose:kind.endsWith("-cookie") ? "session" : kind, expectedAccount,
  });
  window.accountStage(stage);
  let targetOpen = false;
  while (true) {
    await new Promise(resolve => setTimeout(resolve, 420));
    if (targetOpen && !kind.endsWith("-cookie")) window.accountStage("read");
    const data = await call("status", null, job);
    if (data.stage) window.accountStage(data.stage);
    if (data.authenticated) {
      targetOpen = true;
      window.accountProgress(data.identity);
    }
    if (!data.pending) return data;
  }
}
window.accountProgress = identity => {
  if (!connection || accountAuthenticated) return;
  if (learningKind(connection)) {
    learningConnected = true;
    try { localStorage.setItem("nynu-learning-connected", "true"); } catch {}
  } else if (validSchoolAccount(identity?.schoolAccount)) {
    setSchoolAccount(identity.schoolAccount, identity.schoolName);
  }
  loginRequired.delete(learningKind(connection) ? "learning" : "school");
  accountAuthenticated = true;
  if (accountSubmitted) trackUsage("login_ok", connection);
  accountStatus = (accountSubmitted ? "登录成功" : "已连接" + providers[connection].label) +
    " · " + providers[connection].progress;
  if (!accountQuiet && !syncProgressProfileOnly(connection)) notice(accountStatus, 0);
  if (tab === "profile" || tab === "grades") render();
};
window.accountResult = (data, message, auth) => {
  if (!nativeResult) return;
  const {resolve, reject} = nativeResult;
  nativeResult = null;
  if (message) reject(Object.assign(new Error(message), {auth}));
  else resolve(data);
};
