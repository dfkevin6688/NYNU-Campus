// 我的（设置）页面：资料行、各设置弹层与主题应用，从 app.js 拆出。
// 依赖 app.js / academics.js 的全局函数，调用发生在渲染时。

function profileRow(action, symbol, tint, label, subtitle, disabled = false, subtitleId = "") {
  return `<button class="setting-row profile-row" data-act="${action}" ${disabled ? "disabled" : ""}>
    <span class="profile-icon tint-${tint}">${icon(symbol)}</span>
    <span class="profile-row-text"><strong>${label}</strong><small ${subtitleId ? 'id="' + subtitleId + '"' : ""}>${esc(subtitle)}</small></span>
    ${icon("arrow")}
  </button>`;
}
function profileGroup(label, rows) {
  return `<section class="profile-group" aria-label="${label}"><h2>${label}</h2><div class="card profile-settings">${rows}</div></section>`;
}
let manualSyncExpanded = false;
function setDisclosureExpanded(trigger, body, open) {
  trigger?.setAttribute("aria-expanded", String(open));
  if (!body) return;
  body.classList.toggle("expanded", open);
  body.toggleAttribute("inert", !open);
  if (open) body.removeAttribute("aria-hidden");
  else body.setAttribute("aria-hidden", "true");
}
function refreshProfileName() {
  const heading = document.querySelector(".profile-identity h2[data-name-pending]");
  if (!heading || tab !== "profile" || loggingOut) return;
  const name = activeSchoolName();
  if (!name) return;
  heading.textContent = name;
  delete heading.dataset.namePending;
}
function profile() {
  recoverSchoolIdentity();
  const linked = validSchoolAccount(activeSchoolAccount);
  const schoolName = activeSchoolName();
  const pending = linked && !schoolName;
  if (pending) queueMicrotask(refreshProfileName);
  const schoolStatus = connection === "account" ? accountStatus : personal?.schoolLogin
    ? "上次同步 " + new Date(personal.importDate).toLocaleString("zh-CN", {hour12:false})
    : "读取本学期课表及考核方式";
  const learningStatus = homeworkBusy ? accountStatus : homework
    ? workSummary() + (syncHistory.chaoxing?.at
        ? " · 上次同步 " + new Date(syncHistory.chaoxing.at).toLocaleString("zh-CN", {hour12:false}) : "")
    : learningConnected ? "已连接 · 等待同步作业" : "读取本学期待做作业";
  const loginRows =
    (!linked || loginRequired.has("school") ? profileRow("school-login", "grid", "blue", "登录学校账号", "使用学号和学校统一认证密码", !!connection || loggingOut) + syncCard("account", true) : "") +
    (!learningConnected ? profileRow("learning-login", "tasks", "teal", "登录学习通", "使用手机号和学习通密码", !!connection || loggingOut) + syncCard("chaoxing", true) : "");
  return `<div class="heading profile-heading"><h1>我的</h1></div>
    <section class="card profile-intro">
      <span class="profile-avatar">${icon("profile")}</span>
      <div class="profile-identity"><h2${pending ? " data-name-pending" : ""}>${esc(schoolName || (linked ? "姓名待同步" : "南阳师范学院"))}</h2>
      <p class="subtitle">${linked ? "学号 " + esc(activeSchoolAccount) : "尚未登录学校账号"}</p></div>
    </section>
    ${loginRows ? profileGroup("登录账号", loginRows) : ""}
    ${profileGroup("数据与同步",
      `<label class="setting-row profile-row profile-toggle">
        <span class="profile-icon tint-teal">${icon("refresh")}</span>
        <span class="profile-row-text"><strong id="auto-sync-label">自动同步作业</strong><small>打开时先查学习通收件箱；距上次遍历满 6 小时再补查课程</small></span>
        <input id="auto-sync" type="checkbox" role="switch" aria-labelledby="auto-sync-label" ${autoSync ? "checked" : ""}>
      </label>` +
      ((linked || learningConnected) ?
        profileRow("manual-sync", "refresh", "blue", "手动同步",
          ["account", "chaoxing"].includes(connection) ? accountStatus : "同步已登录的服务")
          .replace('data-act="manual-sync"', 'data-act="manual-sync" aria-expanded="' + manualSyncExpanded + '" aria-controls="manual-sync-options"') +
        '<div id="manual-sync-options" class="manual-sync-options' + (manualSyncExpanded ? ' expanded"' : '" inert aria-hidden="true"') +
        '><div class="manual-sync-content"><div class="manual-sync-inner">' +
        (linked ? profileRow("school-login", "grid", "blue", "同步学校课表", schoolStatus, !!connection || loggingOut) + syncCard("account", true) : "") +
        (learningConnected ? profileRow("learning-login", "tasks", "teal", "同步学习通作业", learningStatus, !!connection || loggingOut) + syncCard("chaoxing", true) : "") +
        '</div></div></div>' : "") +
      (nativeApp ? profileRow("learning-select-courses", "book", "blue", "要同步的课程",
        unreviewedLearning ? "有 " + unreviewedLearning + " 门新课程待确认" :
        savedHomeworkSelection() ? "已选 " + savedHomeworkSelection().selected.length + " 门" : "未手动选择 · 使用自动匹配",
        !!connection || loggingOut) : "") +
      profileRow("login-settings", "profile", "teal", "登录设置", "本机密码与 Cookie") +
      profileRow("sync-timings", "profile", "teal", "同步耗时", "最近几次同步的阶段耗时"))}
    ${profileGroup("账号与教务",
      profileRow("account-manager", "profile", "blue", "账号管理", "已保存 " + savedSchoolAccounts.size + " 个学校账号", loggingOut) +
      profileRow("confirm-logout", "swap", "amber", "退出登录",
        "退出本机学校与学习通会话",
        !liveWork || !!connection || loggingOut))}
    ${profileGroup("设置",
      profileRow("appearance-settings", "type", "blue", "外观", "主题、字体大小") +
      (nativeApp ? profileRow("desktop-widgets", "grid", "blue", "添加桌面小组件", "今日课表 · 本周课表") : "") +
      profileRow("launch-settings", "home", "violet", "启动首屏",
        launchPages.find(([page]) => page === launchPage)[1] + " · 下次打开时显示") +
      profileRow("check-update", "refresh", "teal", "检查更新", versionLabel()))}
    ${nativeApp ? profileGroup("隐私",
      '<label class="setting-row profile-row profile-toggle"><span class="profile-icon tint-teal">' +
      icon("grid") + '</span><span class="profile-row-text"><strong id="stats-label">自愿使用统计</strong>' +
      '<small>仅统计已同意参与的安装及使用次数</small></span><input id="usage-stats" type="checkbox" ' +
      'role="switch" aria-labelledby="stats-label" ' + (consent ? 'checked' : '') + '></label>') : ""}
    ${profileGroup("关于",
      profileRow("app-suggestion", "book", "teal", "进度反馈", "新增功能、改进建议和问题反馈") +
      profileRow("about-app", "info", "blue", "关于南师一览", "版本 " + esc(versionLabel()) + " · 安全与隐私"))}`;
}
function showFontSettings() {
  const percent = Math.round(fontScale * 100) + "%";
  openSheet("字体大小", `<div class="font-setting">
    <div><label for="font-scale">全局字体大小</label><output id="font-value" for="font-scale">${percent}</output></div>
    <input id="font-scale" type="range" min="85" max="145" step="any" value="${fontScale * 100}" aria-valuetext="${percent}">
  </div>`);
}
function showLaunchSettings() {
  const options = launchPages.map(([id, label]) => `<label class="launch-choice">
    <span>${icon(id)} ${label}</span>
    <input type="radio" name="launch-page" value="${id}" ${id === launchPage ? "checked" : ""}>
  </label>`).join("");
  openSheet("启动首屏", `<div class="launch-choices" role="radiogroup" aria-label="启动首屏">${options}</div>`);
}
const themes = {system:"跟随系统", light:"浅色", dark:"深色"};
function showAboutApp() {
  const version = versionLabel();
  const changes = version === "0.5.7" ? '<h3>本次更新</h3><ul>' +
    "<li>改善校园登录状态保持，电费刷新失败时保留上次读数。</li>" +
    "<li>可在登录设置中补存校园密码，改善电费和行为轨迹续登。</li>" +
    "<li>改善校园网教务访问和学习通登录与课程列表读取。</li></ul>" :
    version === "0.5.6.1" ? '<h3>本次更新</h3><ul>' +
    "<li>长按「今天」页卡片后，可以直接上下拖动调整顺序。</li>" +
    "<li>未设置宿舍时，登录进度只显示课表、考试安排和教务成绩。</li></ul>" : "";
  openSheet("关于南师一览", '<div class="about-app"><p class="about-version">版本 ' + esc(version) +
    '</p><p>为南阳师范学院同学做的个人校园工具，可以查课表、成绩和空教室，也能浏览校园猫档案。' +
    '教务与作业信息以学校和学习通的官方平台为准。</p>' + changes +
    '<h3>安全与隐私</h3><ul>' +
    '<li><strong>密码保存在本机。</strong> 只有你开启记住密码，才会在密码登录成功后加密保存。密钥由 Android Keystore 管理，密码不进入系统备份，关闭保存可清除已记住的密码。</li>' +
    '<li><strong>按需同步。</strong> 密码只提交到官方 HTTPS 认证页面。校内教务直连使用学校提供的 HTTP 入口。课表、成绩和作业内容不会上传到使用统计服务。</li>' +
    '<li><strong>使用统计由你选择。</strong> 主动开启后才会统计安装标识、App 版本和功能使用次数。可在「我的」中随时关闭。</li>' +
    '</ul></div>' +
    profileRow("open-project-repository", "book", "blue", "GitHub 开源仓库", "查看源码、更新和反馈问题"));
}
function showAppearanceSettings() {
  openSheet("外观", '<div class="profile-settings">' +
    profileRow("theme-settings", "profile", "teal", "主题", themes[themeMode]) +
    profileRow("font-settings", "type", "blue", "字体大小", Math.round(fontScale * 100) + "%") +
    '</div>');
}
function showThemeSettings() {
  const options = Object.entries(themes).map(([mode, label]) =>
    '<label class="launch-choice"><span>' + label + '</span><input type="radio" name="theme-mode" value="' +
    mode + '" ' + (mode === themeMode ? "checked" : "") + '></label>').join("");
  openSheet("主题", '<div class="launch-choices" role="radiogroup" aria-label="全局主题">' + options + '</div>');
}
function showAccountManager() {
  const rows = [...savedSchoolAccounts].map((account, index) => {
    const active = account === activeSchoolAccount;
    const suffix = account.slice(-4);
    return `<div class="managed-account">
      <div><strong>学号尾号 ${esc(suffix)}</strong><small>${active ? "当前学校账号" : "已保存"}</small></div>
      ${active ? "" : btn("登录", "use-school-" + index)}
      ${btn("移除", "confirm-remove-school-" + index)}
    </div>`;
  }).join("");
  openSheet("账号管理", rows || "暂无已保存的学校账号", btn("登录其他学校账号", "switch-school"));
}
function setThemeMode(mode) {
  themeMode = mode;
  try {
    localStorage.setItem("nynu-theme", mode);
  } catch {}
  applyTheme();
}
function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  if (nativeApp) window.CampusAccount?.setBarTheme?.(theme === "light");
  render();
}
