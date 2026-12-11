// 诊断：错误分级、错误上报、同步耗时面板、本机数据清理，从 app.js 拆出。

function classifySyncError(message) {
  const text = String(message || "");
  if (/超时|响应时间|网络|连接|握手|域名|SSL/.test(text)) {
    return {code: "NETWORK", text: text + "（网络类：稍后重试通常就能恢复）"};
  }
  if (/登录|会话|认证|密码|凭据/.test(text)) {
    return {code: "SESSION", text: text + "（会话类：请重新登录后再试）"};
  }
  if (/解析|格式|结构|未找到|为空|异常/.test(text)) {
    return {code: "DATA", text: text + "（数据类：官方页面可能已更新，已保留上次数据）"};
  }
  return {code: "UNKNOWN", text};
}

let errorReportDraft = null;
const errorReportStamp = key => "nynu-error-report-" + key;
window.maybeReportSyncError = (kind, phase, message, category) => {
  if (!nativeApp || typeof window.CampusAccount?.reportError !== "function") return;
  const text = String(message || "").slice(0, 200);
  if (!text || /登录|密码|取消|超时/.test(text)) return;
  const code = category || text.slice(0, 32);
  const stamp = errorReportStamp(kind + ":" + code);
  const last = Number(localStorage.getItem(stamp) || 0);
  if (last && Date.now() - last < 24 * 3600 * 1000) return;
  errorReportDraft = {kind, phase: phase || "unknown", code, message: text};
  openSheet("同步失败", '<p class="foot">' + esc(text) + "</p>" +
    '<p class="foot">可以把这次失败的信息发给我们帮助改进：不包含账号、密码或成绩内容。</p>',
    btn("发送错误报告", "error-report-send") + btn("暂不", "error-report-skip", "ghost"));
};
function sendErrorReport() {
  const draft = errorReportDraft;
  errorReportDraft = null;
  if (!draft) return;
  try {
    localStorage.setItem(errorReportStamp(draft.kind + ":" + draft.code), String(Date.now()));
    window.CampusAccount.reportError(JSON.stringify({
      kind: draft.kind, phase: draft.phase, code: draft.code, message: draft.message,
      detail: {page: tab, at: new Date().toISOString()}
    }));
    notice("已发送，谢谢你");
  } catch (error) {
    notice("发送失败，请稍后再试");
  }
  closeSheet();
}

/**
 * 同步耗时面板：一张卡片一次同步，阶段用对齐的条形图列出。
 * 旧版把日期/类型/总计/阶段全塞进一段 <p>，读起来很乱，这里改成结构化排版。
 */
function showSyncTimings() {
  const entries = Object.entries(syncHistory)
    .filter(([, value]) => value && Number.isFinite(value.elapsed))
    .sort((a, b) => Number(b[1].at) - Number(a[1].at));
  if (!entries.length) {
    openSheet("同步耗时", '<p class="foot">还没有同步记录。</p>');
    return;
  }
  const cards = entries.slice(0, 6).map(([kind, value]) => timingCard(kind, value)).join("");
  const more = entries.length > 6
    ? '<p class="timing-more">只显示最近 6 次，共 ' + entries.length + " 次记录</p>" : "";
  openSheet("同步耗时", '<div class="timing-list">' + cards + "</div>" + more);
}

function timingMs(value) {
  const ms = Math.max(0, Math.round(Number(value) || 0));
  return ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + " s";
}

function timingCard(kind, value) {
  const phases = (value.phases || [])
    .map(phase => ({name: syncStages[phase.id] || phase.id, ms: Math.max(0, Math.round(Number(phase.duration) || 0))}))
    .filter(phase => phase.ms > 0);
  const peak = phases.reduce((max, phase) => Math.max(max, phase.ms), 1);
  const phaseRows = phases.map(phase =>
    '<li><span class="timing-name">' + esc(phase.name) + "</span>" +
    '<span class="timing-bar"><i style="width:' + Math.max(4, Math.round(phase.ms / peak * 100)) + '%"></i></span>' +
    '<span class="timing-ms">' + timingMs(phase.ms) + "</span></li>").join("");
  return '<div class="timing-card">' +
    '<div class="timing-head">' +
      '<span class="timing-title">' + esc(providers[kind]?.label || kind) + "</span>" +
      '<span class="timing-badge">' + (value.automatic ? "自动" : "手动") + "</span>" +
      '<strong class="timing-total">' + timingMs(value.elapsed) + "</strong>" +
    "</div>" +
    '<div class="timing-sub"><time>' + esc(syncDate(Number(value.at) || Date.now())) + "</time>" +
      (value.message ? '<span class="timing-note">' + esc(String(value.message).slice(0, 40)) + "</span>" : "") +
    "</div>" +
    (phaseRows ? '<ul class="timing-phases">' + phaseRows + "</ul>" : "") +
    "</div>";
}
async function runAccount(kind, credentials, quiet, full = false, manualSaved = false, catalog = false, inboxCourses = null, classroomQuery = null) {
  if (connection || loggingOut || (kind === "account" && tab !== "profile" && tab !== "schoolLogin")) return;
  connection = kind;
  if (credentials && kind === "chaoxing") resetLearningInbox();
  if (!quiet && tab === "profile" && (kind === "account" || kind === "chaoxing")) manualSyncExpanded = true;
  accountSubmitted = !!credentials;
  accountAuthenticated = false;
  accountQuiet = quiet;
  accountStatus = (credentials ? "正在登录" : "正在连接") + providers[kind].label + "…";
  homeworkBusy = learningKind(kind);
  schoolBusy = !homeworkBusy;
  const service = homeworkBusy ? "learning" : "school";
  beginSync(kind, quiet);
  if (kind === "grades") gradeError = "";
  if (!catalog) lastSyncAttempt.set(kind, Date.now());
  render();
  if (!quiet && !syncProgressProfileOnly(kind)) notice(accountStatus, 0);
  try {
    const data = nativeApp ? await new Promise((resolve, reject) => {
      nativeResult = {resolve, reject};
      const expected = schoolBusy && validSchoolAccount(activeSchoolAccount) ? activeSchoolAccount : "";
      const scope = classroomQuery ? JSON.stringify(classroomQuery) :
        kind === "chaoxing" ? homeworkCourseScope(full, catalog, inboxCourses) : "";
      window.CampusAccount.connect(kind, credentials?.account || expected, credentials?.password || "",
        scope, !!credentials?.remember, manualSaved);
    }) : await desktopSync(kind, credentials);
    window.accountStage("save");
    if (kind === "account") {
      if (!window.acceptPortalWeek(data, true, true)) throw new Error("课表未保存，请重试");
    } else if (kind === "grades") acceptGrades(data);
    else if (kind === "curriculum") curriculum.accept(data);
    else if (kind === "classroom") classrooms.accept(data);
    else if (kind === "chaoxing") {
      if (catalog || Array.isArray(data.courseCatalog)) receiveLearningCatalog(data.courseCatalog);
      if (inboxCourses) {
        if (data.inboxTargeted !== true || !Array.isArray(data.checkedCourseIds)) throw new Error("定向作业结果格式异常");
        if (data.checkedCourseIds.length) window.acceptAssignments(data, true, data.checkedCourseIds);
      } else if (!catalog) {
        const countsKnown = nativeApp && Number.isSafeInteger(data?.scanned) && Number.isSafeInteger(data?.total) &&
          data.scanned >= 0 && data.total >= data.scanned && Array.isArray(data.items);
        if (countsKnown) {
          window.accountStep((full ? "全量查找" : "作业同步") + " · 已查 " + data.scanned + "/" + data.total +
            " 门课 · 读取 " + data.items.length + " 条待办");
          if (data.scanned === 0 && data.items.length === 0 && (full || !data.manualSelection) &&
              !credentials && homework?.items?.length && homework.start === termStart(zhDate()))
            throw new Error("本次未读取任何课程，已保留上次待办");
        }
        window.acceptAssignments(data, !credentials);
        if (countsKnown) {
          window.accountStep((full ? "全量查找" : "作业同步") + " · 已查 " + data.scanned + "/" + data.total +
            " 门课" + (full && Number.isSafeInteger(data.fullSkipped) && data.fullSkipped > 0
              ? " · 已跳过 " + data.fullSkipped + " 门" : "") +
            " · 读取 " + data.items.length + " 条待办 · 本学期显示 " + activeTasks().length + " 条");
        }
      }
      learningConnected = true;
    } else {
      if (!data.session) throw new Error("官方会话未更新");
      if (kind === "school-cookie") {
        if (!validSchoolAccount(data.schoolAccount)) throw new Error("无法确认学校账号");
        setSchoolAccount(data.schoolAccount, data.schoolName);
      }
      if (kind === "learning-cookie") {
        localStorage.setItem("nynu-learning-connected", "true");
        learningConnected = true;
      }
    }
    loginRequired.delete(service);
    if (service === "school") dormPower.connected();
    if (credentials && !accountAuthenticated) trackUsage("login_ok", kind);
    const incompleteFull = kind === "chaoxing" && !catalog && data?.partialFullScan === true;
    if (!incompleteFull) trackUsage("sync_ok", kind);
    finishSync(incompleteFull
      ? "部分完成，未查课程的旧待办已保留" + (data.partialIssue ? " · " + String(data.partialIssue).slice(0,160) : "")
      : "");
    if (catalog && tab === "profile" && !$("dialog").open) showLearningCourses();
    if (data?.remembered === false) {
      notice("本次没有保存密码，请在「登录设置」检查。", 5500);
    }
    if (typeof data?.remembered === "boolean" && tab === "profile" && !$("dialog").open &&
        !(catalog && kind === "chaoxing")) showLoginSettings();
    saveWidgets();
    if (!quiet && !syncProgressProfileOnly(kind)) notice((credentials ? "登录成功 · " : "") + providers[kind].success, 4200);
    return true;
  } catch (err) {
    nativeResult = null;
    const message = err.name === "TimeoutError" ? "读取超过响应时间，请重试" :
      err.name === "TypeError" ? "网络连接失败，请重试" : err.message;
    const needsLogin = err.auth && !/超时|超过响应时间|取消/.test(message);
    const graded = classifySyncError(message);
    const shown = graded.text;
    trackUsage("sync_fail", kind);
    if (!needsLogin) {
      const phase = syncHistory[kind]?.phases?.at(-1)?.id || "";
      try { window.maybeReportSyncError(kind, phase, message, graded.code); } catch (error) {}
    }
    if (credentials && !accountAuthenticated) trackUsage("login_fail", kind);
    finishSync(shown, needsLogin);
    if (!quiet && !syncProgressProfileOnly(kind)) $("toast").classList.remove("show");
    if (needsLogin && !accountAuthenticated) loginRequired.add(service);
    const issue = accountAuthenticated && !err.auth ? "已登录，" + shown : shown;
    if (!quiet && needsLogin && kind === "account" && tab === "profile") manualSyncExpanded = true;
    if (!quiet && needsLogin && kind === "chaoxing") {
      accountForm(kind, issue === "请登录学习通" ? "" : issue, "", full, catalog);
    } else if (!quiet && needsLogin) {
      const formKind = kind === "learning-cookie" ? "chaoxing" : kind;
      accountForm(formKind, credentials || kind.endsWith("-cookie") ? err.message : "",
        schoolBusy ? credentials?.account || activeSchoolAccount || "" : "");
    }
    else if (kind === "grades") gradeError = issue;
    else if (kind === "curriculum") curriculum.fail(issue);
    else if (kind === "classroom") classrooms.fail(issue, needsLogin);
    else if (!quiet && !syncProgressProfileOnly(kind)) openSheet("同步未完成",
      esc(syncStages[syncHistory[kind].phases.at(-1).id] + " · " + issue),
      btn("重试", full ? "sync-homework-full" : "sync-retry-" + kind));
  } finally {
    connection = "";
    schoolBusy = homeworkBusy = false;
    render();
  }
}
function clearSchoolData() {
  dormPower.clear();
  libraryPersonal.clear();
  trajectory.clear();
  classrooms.reset();
  localStorage.setItem(schoolAccountsKey, JSON.stringify([...savedSchoolAccounts]));
  if (personal?.schoolLogin) {
    localStorage.removeItem("nynu-personal-week-v1");
    personal = null;
    usePersonal = false;
    week = semesterWeek(zhDate()) || 1;
  }
  localStorage.removeItem(schoolAccountKey);
  activeSchoolAccount = null;
  gradeFilter = "current";
  expandedGradeTerm = "";
  gradeError = "";
  loginRequired.add("school");
  clearSyncResults("account", "grades", "school-cookie");
}
function clearLearningData() {
  resetHomeworkSelection();
  resetLearningInbox();
  localStorage.removeItem("nynu-homework");
  localStorage.removeItem("nynu-learning-connected");
  homework = null;
  learningConnected = false;
  loginRequired.add("learning");
  clearSyncResults("chaoxing", "learning-cookie");
}
async function logout(scope) {
  if (connection || loggingOut) return false;
  loggingOut = true;
  $("dialog").close();
  render();
  notice("正在退出登录…", 0);
  try {
    if (nativeApp) {
      const data = await new Promise((resolve, reject) => {
        nativeResult = {resolve, reject};
        window.CampusAccount.logout(scope);
      });
      if (!data.cleared) throw new Error("登录会话未清除，请重试");
      clearSchoolData();
      if (scope === "all") clearLearningData();
    } else {
      const services = scope === "all" ? ["account", "chaoxing"] : ["account"];
      const results = await Promise.allSettled(services.map(async service => {
        const r = await fetch("/" + service + "/logout", {method:"POST", signal:AbortSignal.timeout(8000)});
        if (!r.ok || !(await r.json()).cleared) throw new Error();
        if (service === "account") clearSchoolData();
        else clearLearningData();
      }));
      if (results.some(result => result.status === "rejected")) throw new Error("部分会话未清除，请在最新版在线预览重试");
    }
    saveWidgets();
    notice("已退出登录", 4200);
    return true;
  } catch (error) {
    nativeResult = null;
    notice(error.message || "退出登录失败，请重试", 4200);
    return false;
  } finally {
    loggingOut = false;
    if (nativeApp && !validSchoolAccount(activeSchoolAccount)) openSchoolLogin();
    else render();
  }
}
async function removeSchoolAccount(index) {
  const account = [...savedSchoolAccounts][index];
  if (!account || connection || loggingOut) return;
  if (account === activeSchoolAccount && !(await logout("school"))) return;
  const next = [...savedSchoolAccounts].filter(value => value !== account);
  try {
    localStorage.removeItem(gradeKey(account));
    localStorage.removeItem(schoolNameKey(account));
    trajectory.forget(account);
    curriculum.forget(account);
    localStorage.setItem(schoolAccountsKey, JSON.stringify(next));
    savedSchoolAccounts.delete(account);
    render();
    if (tab !== "schoolLogin") showAccountManager();
    notice("已移除学校账号");
  } catch { notice("无法移除本机记录，请重试"); }
}
