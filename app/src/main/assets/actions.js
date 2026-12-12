// 交互分发：act() 统一处理所有 data-act，以及从教室/空调页返回，从 app.js 拆出。

let acReturnScroll = 0;
function returnFromAc() {
  got("home", false);
  window.scrollTo(0, acReturnScroll);
  document.querySelector('[data-card="ac"] [data-act="ac-open"]')?.focus({preventScroll:true});
}
function act(a) {
  if (a === "ac-open" && tab === "home") { acReturnScroll = window.scrollY; got("ac", false); return; }
  if (a === "ac-back" && tab === "ac") { returnFromAc(); return; }
  if (a.startsWith("ac-")) {
    if (tab === "ac" || (tab === "home" && /^ac-(power|temp-(up|down)|toggle-mode)$/.test(a))) window.acAction?.(a);
    return;
  }
  if (a.startsWith("cat-")) { cats.action(a); return; }
  if (a === "dryer-scan") {
    const opened = window.CampusAccount?.openAlipay?.(
      "alipays://platformapi/startapp?appId=10000007");
    if (!opened) notice("无法打开支付宝，请确认已安装");
    return;
  }
  if (a === "go-curriculum" && tab === "home") {
    curriculum.reset();
    got("curriculum");
    // 进入页面只读缓存，刷新由页面上的按钮触发。
    return;
  }
  if (a === "curriculum-refresh" && tab === "curriculum") { curriculum.refresh(); return; }
  if (tab === "curriculum" && /^curriculum-term-[0-7]$/.test(a)) {
    curriculum.pick(Number(a.at(-1))); return;
  }
  if (a === "go-trajectory" && tab === "home") { got("trajectory"); return; }
  if (a === "go-classroom" && tab === "home") { got("classroom"); classrooms.enter(); return; }
  if (tab === "classroom" && a.startsWith("classroom-")) { classrooms.action(a.slice("classroom-".length)); return; }
  if (a === "trajectory-read" && (tab === "home" || tab === "trajectory")) { trajectory.open(); return; }
  if (tab === "trajectory" && a.startsWith("trajectory-toggle-")) { trajectory.toggle(a.slice("trajectory-toggle-".length)); return; }
  if (a === "school-page-saved" && tab === "schoolLogin" && (schoolCredentialStatus() & 1)) { void submitSchoolPage(null,true); return; }
  if (a === "return-school-grades") { return; }
  if (a.startsWith("power-")) { dormPower.action(a); return; }
  if (a === "go-water") { got("water"); return; }
  if (a === "go-ujing") { got("ujing"); return; }
  if (a === "refresh-today-washers" && tab === "home") { void ujing.refreshToday(true); return; }
  if (a === "refresh-today-water" && tab === "home") { water.refreshToday(true); return; }
  if (a === "error-report-send") { sendErrorReport(); return; }
  if (a === "sync-timings") { showSyncTimings(); return; }
  if (a === "error-report-skip") { errorReportDraft = null; closeSheet(); return; }
  if (a.startsWith("ujing-")) { ujing.action(a); return; }
  if (a.startsWith("water-")) { water.action(a); return; }
  if (a.startsWith("lib-")) { library.action(a); return; }
  if (a === "go-library") { got("library"); return; }
  if (a === "go-library-personal" && ["home", "library"].includes(tab)) {
    libraryPersonalFromHome = tab === "home";
    got("libraryPersonal"); return;
  }
  if (tab === "libraryPersonal") {
    if (a === "toggle-library-renew-all") { libraryPersonal.toggleAll(); return; }
    if (a === "preview-library-renew") { libraryPersonal.previewRenew(); return; }
    if (a === "confirm-library-renew") { libraryPersonal.confirmRenew(); return; }
    const loan = a.match(/^pick-library-renew-(\d+)$/);
    if (loan) { libraryPersonal.toggle(Number(loan[1])); return; }
  }
  if (a === "sync-library-personal") { libraryPersonal.sync(); return; }
  if (a === "desktop-widgets" && tab === "profile" && nativeApp) {
    openSheet("添加桌面小组件", '<p>也可以长按桌面空白处，在小组件列表中选择「南师一览」。</p>' +
      btn("今日课表 · 4×2", "pin-widget-today") + btn("本周课表 · 4×4", "pin-widget-week"));
    return;
  }
  if ((a === "pin-widget-today" || a === "pin-widget-week") && tab === "profile" && nativeApp) {
    if (typeof window.CampusAccount?.pinScheduleWidget === "function") {
      saveWidgets();
      window.CampusAccount.pinScheduleWidget(a === "pin-widget-today" ? "today" : "week");
    } else notice("请长按桌面空白处，在小组件列表中选择南师一览");
    return;
  }
  if (a === "app-suggestion" && tab === "profile") { showAppSuggestion(); return; }
  if (a === "app-suggestion-types" && tab === "profile") { toggleSuggestionTypes(); return; }
  if (a.startsWith("app-suggestion-type-") && tab === "profile") {
    toggleSuggestionTypes(a.slice("app-suggestion-type-".length));
    return;
  }
  if (a === "send-app-suggestion" && tab === "profile") { void sendAppSuggestion(); return; }
  if (a === "cancel-suggestion" && tab === "profile") { void cancelAppSuggestion(); return; }
  if (a === "about-app" && tab === "profile") { showAboutApp(); return; }
  if (a === "open-project-repository" && tab === "profile" && $("dialog").open) {
    if (typeof window.CampusAccount?.openProjectRepository === "function") window.CampusAccount.openProjectRepository();
    else if (!nativeApp) window.open("https://github.com/dfkevin6688/NYNU-Campus", "_blank", "noopener,noreferrer");
    else notice("暂时无法打开 GitHub");
    return;
  }
  if (a === "learning-select-courses" && tab === "profile" && nativeApp && !connection && !loggingOut) {
    if (!termStart(zhDate())) { notice("当前不在已配置的学期内"); return; }
    if (loginRequired.has("learning") || !learningConnected) accountForm("chaoxing", "", "", false, true);
    else runAccount("chaoxing", null, false, false, false, true);
    return;
  }
  if (a === "learning-save-courses") { saveLearningCourses(); return; }
  if (a === "learning-reset-courses" && tab === "profile" && !connection) {
    resetHomeworkSelection();
    $("dialog").close();
    runAccount("chaoxing", null, false);
    return;
  }
  if (a === "manual-sync" && tab === "profile") {
    manualSyncExpanded = !manualSyncExpanded;
    const trigger = document.querySelector('[data-act="manual-sync"]');
    const options = $("manual-sync-options");
    setDisclosureExpanded(trigger, options, manualSyncExpanded);
    updateSyncClocks();
    return;
  }
  if (a === "login-settings" && tab === "profile") { showLoginSettings(); return; }
  if (a === "school-password-reenter" && tab === "profile") {
    openSchoolLogin("", activeSchoolAccount || "");
    return;
  }
  if ((a === "resume-learning-login" || a === "resume-school-login") && tab === "profile" && !connection) {
    const provider = a === "resume-learning-login" ? "learning" : "school";
    if (window.CampusAccount?.resumeSavedLogin?.(provider)) loginRequired.delete(provider);
    else notice("无法启用自动续登");
    showLoginSettings();
    return;
  }
  if (a === "school-use-saved" && tab === "profile" && !connection && (schoolCredentialStatus() & 1)) {
    $("dialog").close();
    manualSyncExpanded = true;
    runAccount("account", null, false, false, true);
    return;
  }
  if (a === "learning-use-saved" && !connection && (learningCredentialStatus() & 1)) {
    const flags = $("sheet").querySelector(".account-form")?.dataset;
    $("dialog").close();
    runAccount("chaoxing", null, false, flags?.full === "1", true, flags?.catalog === "1");
    return;
  }
  if (a === "stats-enable" || a === "stats-disable") {
    if ($("dialog").open && $("sheet").querySelector(".usage-consent-copy")) setStatsConsent(a === "stats-enable");
    return;
  }
  if (a === "check-update") { checkForUpdate(); return; }
  if (a === "download-update") { downloadUpdate(); return; }
  if (a === "feedback-exam" || a === "feedback-review") {
    submitFeedback(a === "feedback-exam" ? "考试" : "考查");
    return;
  }
  if (a.startsWith("assessment-feedback-")) {
    const [, , , w, i] = a.split("-");
    const list = listFor(Number(w));
    const record = list[Number(i)];
    const key = record?.[9]?.code || (record ? courseAssessment(record[3])?.code : "");
    if (/^[A-Za-z0-9_-]{1,64}$/.test(key || "") && validTermKey(currentAcademicTerm())) {
      showAssessmentFeedback(key, currentAcademicTerm());
    }
    return;
  }
  if (a.startsWith("sync-detail-")) { showSyncDetail(a.slice(12)); return; }
  if (a.startsWith("sync-retry-")) {
    if ($("dialog").open) $("dialog").close();
    openAccount(a.slice(11));
    return;
  }
  if (a === "exams") {
    got("exams");
    return;
  }
  if (a === "grades") {
    gradeFilter = "current";
    expandedGradeTerm = "";
    got("grades");
    return;
  }
  if (a === "sync-grades") { openAccount("grades"); return; }
  if (a === "font-settings") { showFontSettings(); return; }
  if (a === "launch-settings") { showLaunchSettings(); return; }
  if (a === "appearance-settings") { showAppearanceSettings(); return; }
  if (a === "theme-settings") { showThemeSettings(); return; }
  if (a === "school-cookie" || a === "learning-cookie") {
    $("dialog").close();
    openAccount(a);
    return;
  }
  if (a === "account-manager") { showAccountManager(); return; }
  if (a === "confirm-logout") {
    if (!connection && !loggingOut) openSheet("退出登录",
      "退出本机学校与学习通会话，并清除登录同步的课表和待办缓存。已保存的学校账号仍可在账号管理中选择。",
      btn("确认退出", "logout-all"));
    return;
  }
  if (a === "logout-all") { logout("all"); return; }
  if (a.startsWith("use-school-")) {
    const account = [...savedSchoolAccounts][Number(a.slice("use-school-".length))];
    if (account && !connection && !loggingOut) accountForm("account", "", account);
    return;
  }
  if (a.startsWith("confirm-remove-school-")) {
    const index = Number(a.slice("confirm-remove-school-".length));
    const account = [...savedSchoolAccounts][index];
    if (account && !connection && !loggingOut) openSheet("移除学校账号",
      account === activeSchoolAccount ? "将退出该学校账号并清除本机对应的课表与成绩。" : "将清除该账号的本机成绩缓存。",
      btn("确认移除", "remove-school-" + index));
    return;
  }
  if (a.startsWith("remove-school-")) { removeSchoolAccount(Number(a.slice("remove-school-".length))); return; }
  if (a === "switch-school") {
    if (!connection && !loggingOut) {
      if (liveWork) accountForm("account");
      else openAccount("account");
    }
    return;
  }
  if (a.startsWith("grade-filter-")) {
    if (tab === "grades" && selectSwipeFilter(a)) return;
    gradeFilter = a.slice("grade-filter-".length);
    render();
    window.scrollTo(0, 0);
    document.querySelector('[data-act="' + a + '"]')?.focus({preventScroll:true});
    return;
  }
  if (a.startsWith("grade-term-")) {
    const term = a.slice("grade-term-".length);
    expandedGradeTerm = expandedGradeTerm === term ? "" : term;
    render();
    const toggle = document.querySelector('[data-act="' + a + '"]');
    toggle.focus({preventScroll:true});
    toggle.scrollIntoView({block:"nearest"});
    return;
  }
  if (a.startsWith("grade-detail-")) {
    showGrade(Number(a.slice("grade-detail-".length)));
    return;
  }
  if (a === "schedule-tools") { showScheduleSettings(); return; }
  if (a === "schedule-display-reset") {
    scheduleDisplay = {...scheduleDisplayDefaults};
    applyScheduleDisplay();
    saveScheduleDisplay();
    showScheduleSettings();
    $("sheet").querySelector('[data-act="schedule-display-reset"]')?.focus({preventScroll:true});
    return;
  }
  if (a === "sync-homework-full") {
    if ($("dialog").open) $("dialog").close();
    syncHomework(false, true);
    return;
  }
  if (a === "learning-login" || a === "sync") {
    syncHomework();
    return;
  }
  if (a === "school-login") {
    if ($("dialog").open) $("dialog").close();
    schoolLogin();
    return;
  }
  if (a === "this-week") {
    cancelPageSwipe();
    selectCurrentTimetableWeek();
    render();
    return;
  }
  if (a === "view-day" || a === "view-week") {
    const next = a === "view-day";
    if (dailyView === next) return;
    cancelPageSwipe();
    const restoreFocus = document.activeElement?.dataset.act === a;
    dailyView = next;
    render();
    if (restoreFocus) document.querySelector('[data-act="' + a + '"]')?.focus({preventScroll:true});
    const content = $("main").querySelector(".tt-week-viewport .swipe-current");
    if (content && !swipeMotion.matches) {
      content.animate([
        {opacity:.78, transform:"translate3d(" + (dailyView ? -14 : 14) + "px,0,0)"},
        {opacity:1, transform:"translate3d(0,0,0)"}
      ], {duration:245, easing:swipeEasing});
    }
    return;
  }
  if (a === "due-today" || a.startsWith("filter-")) {
    if (tab === "tasks" && selectSwipeFilter(a === "due-today" ? "filter-today" : a)) return;
    taskFilter = a === "due-today" ? "today" : a.slice(7);
    got("tasks");
    return;
  }
  if (a.startsWith("day-")) {
    selectedColumn = Number(a.slice(4));
    render();
    return;
  }
  if (a.startsWith("go-")) {
    if (a === "go-tasks") taskFilter = "all";
    got(a.slice(3));
    return;
  }
  if (a.startsWith("choices-")) {
    const items = listFor(week);
    const options = a
      .slice(8)
      .split(",")
      .map(Number)
      .map((i) => {
        const c = items[i];
        return btn(
          esc(c[3]) +
            " · " +
            esc(c[4]) +
            " · " +
            esc(c[8] || weekBadge(c) || "本周"),
          "detail-" + week + "-" + i,
        );
      })
      .join("");
    openSheet("同一时段的排课", "校方列出了以下安排。", options);
    return;
  }
  if (a.startsWith("detail-")) {
    const [, w, i] = a.split("-").map((v, j) => (j ? Number(v) : v)),
      c = listFor(w)[i];
    if (!c) return;
    const t = lessonTime(c, w);
    const record = c[9];
    const assessment = record ? courseAssessment(c[3], record.code) : null;
    const type = lessonAssessmentType(assessment);
    const weekday = "周" + "一二三四五六日"[c[0] - 1];
    const period = "第 " + c[1] + (c[2] > 1 ? "–" + (c[1] + c[2] - 1) : "") + " 节";
    const rows = [
      ["上课时间", [timetableDate(c[0], w), weekday, period, t.label].filter(Boolean).join(" · ")],
      ["上课周次", c[8] || (record ? "仅确认第 " + w + " 周" : weekBadge(c) || "每周")],
      ["教室", c[4]],
      ["任课教师", record?.teacher],
      ["考核方式", type === "review" ? "考查" : assessment?.method || (record ? "待确认" : "")],
      ["课程类别", assessment?.category],
      ["课程代码", record?.code || assessment?.code],
      ["学分", assessment?.credits],
      ["总学时", assessment?.hours],
    ];
    const code = record?.code || assessment?.code;
    const feedback = /^[A-Za-z0-9_-]{1,64}$/.test(code || "") && validTermKey(currentAcademicTerm());
    openSheet(esc(c[3]), '<dl class="course-details">' + rows.filter(([,value]) => value)
      .map(([label,value]) => '<dt>' + label + '</dt><dd>' + esc(String(value)) + '</dd>').join("") +
      '</dl>' + (assessment?.note ? '<p class="foot">' + esc(assessment.note) + '</p>' : ""),
      feedback ? btn("考核方式有误", "assessment-feedback-item-" + w + "-" + i) : "");
    return;
  }
  if (a === "calendar") {
    calSheet();
    return;
  }
  if (a.startsWith("task-")) {
    const t = activeTasks().find((t) => t.id === Number(a.slice(5)));
    if (!t) return;
    openSheet(
      esc(t.title),
      esc(t.course) +
        "<br>" +
        esc(t.due) +
        "<br>学习通状态　" +
        esc(t.status || "待提交"),
    );
    return;
  }
  if (a === "prev" || a === "next") {
    const direction = a === "next" ? 1 : -1;
    if (!canFlip(direction)) return;
    selectedColumn = null;
    week += direction;
    render();
    return;
  }
  if (a === "close") closeSheet();
}
document.addEventListener("keydown", event => {
  if (tab !== "grid" || $("dialog").open || !event.target.closest?.(".tt-week") ||
      !["ArrowLeft", "ArrowRight"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
  const direction = event.key === "ArrowLeft" ? -1 : 1;
  if (!canFlip(direction)) return;
  event.preventDefault();
  cancelPageSwipe();
  act(direction < 0 ? "prev" : "next");
  $("main").querySelector(".swipe-current .tt-scroll")?.focus({preventScroll:true});
});
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-act]");
  if (button && !button.disabled) act(button.dataset.act);
});
document.addEventListener("input", event => {
  if (event.target.id === "dorm-room-search") { dormPower.search(event.target); return; }
  const key = event.target.dataset?.scheduleDisplay;
  if (key === "text" || key === "radius") {
    scheduleDisplay[key] = scheduleDisplayValue(key, event.target.valueAsNumber);
    applyScheduleDisplay();
    const label = scheduleDisplay[key] + (key === "text" ? "%" : " px");
    $(event.target.id + "-value").textContent = label;
    event.target.setAttribute("aria-valuetext", label);
    return;
  }
  if (event.target.id !== "font-scale") return;
  fontScale = Number(event.target.value) / 100;
  document.documentElement.style.setProperty("--font-scale", fontScale);
  const label = Math.round(fontScale * 100) + "%";
  $("font-value").textContent = label;
  const summary = $("font-summary");
  if (summary) summary.textContent = label;
  event.target.setAttribute("aria-valuetext", label);
  try { localStorage.setItem("nynu-font-scale", String(fontScale)); } catch {}
});
document.addEventListener("change", event => {
  if (event.target.matches("[data-schedule-display]")) { saveScheduleDisplay(); return; }
  if (event.target.matches("[data-learning-course]")) { updateLearningChoiceCount(); return; }
  if (event.target.id === "remember-learning" || event.target.id === "remember-school") {
    if (!nativeApp || connection || tab !== "profile") { showLoginSettings(); return; }
    const school = event.target.id === "remember-school";
    if (event.target.checked) {
      try { localStorage.removeItem("nynu-remember-off-" + (school ? "school" : "learning")); } catch {}
      if (!window.CampusAccount?.enableCredentialRemember?.(school ? "school" : "learning")) {
        notice("无法开启密码保存，请重试");
      } else if (school && !(schoolCredentialStatus() & 1)) {
        openSchoolLogin("请再输入一次校园密码，登录成功后会加密保存。", activeSchoolAccount || "");
        return;
      }
    } else {
      try { localStorage.setItem("nynu-remember-off-" + (school ? "school" : "learning"), "1"); } catch {}
      const forgotten = school ? window.CampusAccount?.forgetSchoolCredentials?.() :
        window.CampusAccount?.forgetLearningCredentials?.();
      if (!forgotten) notice("无法删除保存的密码，请重试");
    }
    showLoginSettings();
    render();
    return;
  }
  if (event.target.id === "auto-sync") {
    try {
      localStorage.setItem("nynu-auto-sync", JSON.stringify(event.target.checked));
      autoSync = event.target.checked;
      refreshVisibleData();
    } catch {
      event.target.checked = autoSync;
      notice("无法保存自动同步设置");
    }
    return;
  }
  if (event.target.name === "theme-mode" && Object.hasOwn(themes, event.target.value)) {
    setThemeMode(event.target.value);
    return;
  }
  if (event.target.name === "launch-page" && launchPages.some(([page]) => page === event.target.value)) {
    try { localStorage.setItem(launchPageKey, event.target.value); }
    catch {
      notice("无法保存启动首屏");
      event.target.checked = false;
      $("sheet").querySelector('input[value="' + launchPage + '"]').checked = true;
      return;
    }
    launchPage = event.target.value;
    $("dialog").close();
    render();
    document.querySelector('[data-act="launch-settings"]')?.focus({preventScroll:true});
    notice("下次打开时显示「" + launchPages.find(([page]) => page === launchPage)[1] + "」");
  }
});
$("dialog").addEventListener("click", event => {
  if (event.target === $("dialog")) closeSheet();
});
$("dialog").addEventListener("cancel", event => {
  event.preventDefault();
  closeSheet();
});
$("dialog").addEventListener("close", () => {
  if ($("dialog").open) return;
  dormPower.closePicker();
  sheetMotion?.cancel();
  sheetMotion = null;
  sheetView = "";
  sheetClosing = false;
});
window.dismissOrHome = () => {
  if ($("required-update").open) return true;
  if ($("dialog").open) {
    closeSheet();
    return true;
  }
  if (tab === "schoolLogin") return schoolLoginFlow.busy;
  if (tab === "ac") { returnFromAc(); return true; }
  if (tab === "cats") {
    if (window.cats?.back?.()) return true;
  }
  if (tab === "libraryDetail") {
    library.backFromDetail();
    return true;
  }
  if (tab !== "home") {
    got(tab === "libraryPersonal" && !libraryPersonalFromHome ? "library" : "home");
    return true;
  }
  return false;
};
setInterval(() => {
  if (tab === "home" && usePersonal && !$("dialog").open)
    render();
}, 30000);
if (nativeApp && !validSchoolAccount(activeSchoolAccount) && !recoverSchoolIdentity()) {
  tab = "schoolLogin";
  // 冷启动时桥或缓存可能短暂不可用。已开始填写、主动退出或切页时不抢走表单。
  const initialFormRetry = () => {
    const form = document.querySelector("[data-school-page]");
    if (tab !== "schoolLogin" || !form || form.contains(document.activeElement) ||
        form.elements.account.value || form.elements.password.value || schoolLoginFlow.issue ||
        !recoverSchoolIdentity()) return;
    got(launchPage, false);
    saveWidgets();
  };
  setTimeout(initialFormRetry, 600);
}
applyTheme();
window.openWidgetPage = page => {
  if (page === "grid" || page === "home") got(page);
};
// 桌面长按图标的快捷方式入口
window.openShortcutPage = page => {
  if (!page) return false;
  if (page === "home" || page === "grid") { got(page); return true; }
  if (page === "grades") { act("grades"); return true; }
  if (page === "water") { got("water"); return true; }
  if (page === "library") { got("library"); return true; }
  if (page === "ac") { got("ac", false); return true; }
  if (["ujing", "classroom", "trajectory"].includes(page)) {
    got("home");
    setTimeout(() => { try { act("go-" + page); } catch (error) {} }, 150);
    return true;
  }
  return false;
};
saveWidgets();
beginOptionalServices();

