// 校园账号登录流程页：进度页、错误页、登录设置入口，从 app.js 拆出。

let schoolBusy = false;
function schoolLogin() {
  if (!validSchoolAccount(activeSchoolAccount) || loginRequired.has("school")) {
    return openSchoolLogin("", activeSchoolAccount || "");
  }
  return openAccount("account");
}

const schoolLoginFlow = {busy:false, stage:"", issue:"", user:"", batchResult:[]};

function openSchoolLogin(issue = "", account = "") {
  if (schoolLoginFlow.busy || connection || loggingOut) return;
  if ($("dialog").open) $("dialog").close();
  Object.assign(schoolLoginFlow,{issue,user:account,batchResult:[]});
  got("schoolLogin",false);
}

function schoolLoginPage() {
  const f = schoolLoginFlow, saved = schoolCredentialStatus();
  if (f.busy) return schoolSyncPage(f);
  const disabled = f.busy || connection || loggingOut;
  const summary = f.batchResult.length ? '<ul class="school-login-results">' + f.batchResult.map(([label,state]) =>
    '<li><span>' + esc(label) + '</span><strong>' + esc(state) + '</strong></li>').join("") + "</ul>" : "";
  return '<section class="card school-login-card"><span class="account-icon">' + icon("profile") + "</span>" +
    '<h1>登录校园账号</h1><p class="subtitle">使用南阳师范学院统一身份认证</p>' +
    '<form class="account-form" data-school-page><label>学号<input name="account" required maxlength="128" ' +
    'autocomplete="username" inputmode="text" value="' + esc(f.user) + '"></label>' +
    '<label>统一认证密码<input name="password" type="password" required maxlength="256" autocomplete="current-password"></label>' +
    (f.issue ? '<p class="account-error" role="alert">' + esc(f.issue) + '</p>' : "") +
    (nativeApp ? '<label class="setting-row profile-row profile-toggle remember-learning"><span>记住密码（加密保存在本机）</span>' +
      '<input name="rememberLearning" type="checkbox" role="switch"' + (rememberDefault("school", saved) ? " checked" : "") + '></label>' : "") +
    '<button type="submit" class="account-submit"' + (disabled ? " disabled" : "") + '>登录并刷新校园数据</button></form>' +
    (validSchoolAccount(activeSchoolAccount) ? btn("返回今天", "go-home", "tinybtn") : "") +
    '<button type="button" class="cat-browse-login" data-act="cat-browse">只看咪咪</button>' +
    '<p class="cat-browse-hint">不登录也可以浏览校园猫档案</p>' +
    (nativeApp && (saved & 1) ? '<button type="button" class="tinybtn" data-act="school-page-saved"' +
      (disabled ? " disabled" : "") + '>使用已保存的密码</button>' : "") + summary +
    '<p class="foot">登录后刷新课表、考试安排和教务成绩。' +
    (dormPower.hasRoom() ? "已设置宿舍时也更新电量。" : "") + "</p></section>";
}

function schoolSyncPage(f) {
  const stage = f.stage || "正在连接学校…";
  const logged = validSchoolAccount(activeSchoolAccount);
  const steps = [
    {label: "学校课表", active: /课表|考试/.test(stage)},
    {label: "考试安排", active: /课表|考试/.test(stage)},
    {label: "教务成绩", active: /成绩/.test(stage)},
  ];
  if (dormPower.hasRoom()) steps.push({label: "宿舍电量", active: /电量/.test(stage)});
  let finished = 0;
  let active = 0;
  const rows = steps.map(step => {
    const entry = f.batchResult.find(([label]) => label === step.label);
    if (entry) finished++;
    if (!entry && step.active) active++;
    const state = entry ? entry[1] : step.active ? "同步中…" : "等待";
    const cls = entry ? (/已刷新|已同步/.test(entry[1]) ? "done" : "warn") : step.active ? "active" : "pending";
    return '<li class="' + cls + '"><span class="school-sync-name"><span class="school-sync-dot">' +
      (cls === "done" ? "✓" : "") + '</span><span>' + esc(step.label) + '</span></span><strong>' +
      esc(state) + '</strong></li>';
  }).join("");
  const percent = Math.max(6, Math.round(((finished + (active ? .5 : 0)) / Math.max(1, steps.length)) * 100));
  return '<section class="card school-login-card school-sync-card" aria-busy="true">' +
    '<div class="school-sync-head"><span class="school-sync-orb" aria-hidden="true"></span><div>' +
    '<h1>' + (logged ? "登录成功，正在同步" : "正在登录校园账号") + "</h1>" +
    '<p class="subtitle" role="status" aria-live="polite">' + esc(stage) + '</p></div></div>' +
    '<div class="school-sync-bar" aria-hidden="true"><span style="width:' + percent + '%"></span></div>' +
    '<ul class="school-sync-list">' + rows + '</ul>' +
    '<p class="foot">同步完成后会自动进入「今天」页面，请不要关闭应用。</p></section>';
}

async function submitSchoolPage(credentials, manualSaved = false) {
  const f = schoolLoginFlow;
  if (f.busy || connection || loggingOut || tab !== "schoolLogin") return;
  f.user = credentials?.account || activeSchoolAccount || "";
  f.issue = ""; f.busy = true; f.batchResult = [];
  const advance = stage => { f.stage = stage; render(); };
  const result = (label,state) => f.batchResult.push([label,state]);
  let loggedIn = false;
  try {
    advance("正在登录并刷新课表与考试安排…");
    const scheduleOk = await runAccount("account",credentials,true,false,manualSaved);
    loggedIn = (scheduleOk || (accountAuthenticated && !syncHistory.account?.needsLogin)) &&
      validSchoolAccount(activeSchoolAccount);
    credentials = null;
    if (!loggedIn) {
      f.issue = syncHistory.account?.message || "未能登录校园账号，请重试。";
      return;
    }
    const identity = activeSchoolAccount;
    promptStatsAfterSchoolLogin();
    result("学校课表",scheduleOk ? "已刷新" : "刷新失败");
    result("考试安排",scheduleOk && !personal?.assessmentError && Array.isArray(personal?.assessment?.exams) ? "已刷新" : "未更新");
    advance("正在刷新教务成绩…");
    const gradesOk = await runAccount("grades",null,true);
    result("教务成绩",gradesOk ? "已刷新" : "刷新失败");
    if (activeSchoolAccount === identity && dormPower.canRefresh()) {
      advance("正在刷新宿舍电量…");
      result("宿舍电量",await dormPower.refresh() ? "已刷新" : "刷新失败");
    } else if (activeSchoolAccount === identity && dormPower.hasRoom()) {
      result("宿舍电量","未更新");
    }
    saveWidgets();
  } catch {
    if (!loggedIn) f.issue = "未能完成校园登录，请重试。";
    else result("校园数据","部分未更新");
  } finally {
    f.busy = false; f.stage = "";
    if (tab === "schoolLogin") {
      if (!loggedIn) render();
      else {
        f.user = "";
        got("home",false);
        const failed = f.batchResult.filter(([,state]) => state !== "已刷新").map(([label]) => label);
        notice(failed.length ? "学校账号已登录 · " + failed.join("、") + "未刷新" :
          "学校账号已登录 · 校园数据已刷新", 6200);
      }
    }
  }
}
