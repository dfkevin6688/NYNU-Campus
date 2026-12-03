"use strict";

const network = window.CampusAccount;
const serviceConfigured = () => !!network?.serviceConfigured?.();
const versionLabel = () => network?.appVersion?.() || "0.1";
const requests = new Map();
let requestId = 0;
function callService(operation, value = "") {
  return new Promise((resolve, reject) => {
    if (!serviceConfigured()) { reject(new Error("当前安装包还未配置服务")); return; }
    const id = String(++requestId);
    requests.set(id, {resolve, reject});
    if (operation === "install") network.installUpdate(id);
    else network.serviceRequest(id, operation, typeof value === "string" ? value : JSON.stringify(value));
  });
}
window.serviceResult = (id, data, error) => {
  const request = requests.get(id);
  if (!request) return;
  requests.delete(id);
  if (error) request.reject(new Error(error));
  else request.resolve(data);
};

const consentKey = "nynu-stats-consent";
const queueKey = "nynu-stats-queue";
let consent = readAcademicCache(consentKey);
let statsQueue = readAcademicCache(queueKey);
let statsUploading = false;
let statsEpoch = 0;
let statsTimer;
function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2,"0"));
  return [hex.slice(0,4), hex.slice(4,6), hex.slice(6,8), hex.slice(8,10), hex.slice(10)].map(part => part.join("")).join("-");
}
function storeStats() {
  try { localStorage.setItem(queueKey, JSON.stringify(statsQueue)); } catch {}
}
const telemetryKinds = {
  open:["app"], module:["home","grid","tasks","profile","grades","exams"],
  login_ok:["account","grades","chaoxing","school-cookie","learning-cookie"],
  login_fail:["account","grades","chaoxing","school-cookie","learning-cookie"],
  sync_ok:["account","grades","chaoxing","school-cookie","learning-cookie"],
  sync_fail:["account","grades","chaoxing","school-cookie","learning-cookie"],
};
function trackUsage(event, target) {
  if (!network || consent !== true || !statsQueue || !telemetryKinds[event]?.includes(target)) return;
  const day = zhDate();
  const version = versionLabel();
  const old = statsQueue.events.find(row => row.day === day && row.version === version && row.event === event && row.target === target);
  if (old) old.n = Math.min(old.n + 1, 500);
  else if (statsQueue.events.length < 280) statsQueue.events.push({day,version,event,target,n:1});
  storeStats();
  if (!statsTimer) statsTimer = setTimeout(() => { statsTimer = null; uploadStats(); }, 15000);
}
async function uploadStats() {
  if (!serviceConfigured() || consent !== true || !statsQueue || statsUploading) return;
  const earliest = Date.now() - 31 * DAY;
  const start = dayNumber(zhDate(new Date(earliest)));
  statsQueue.events = statsQueue.events.filter(row => dayNumber(row.day) >= start);
  if (statsQueue.batch?.events.some(row => dayNumber(row.day) < start)) {
    // A previously accepted batch may be awaiting a retry acknowledgement.
    statsQueue.batch = null;
  }
  if (!statsQueue.batch && statsQueue.events.length) {
    const version = statsQueue.events[0].version;
    const events = [];
    statsQueue.events = statsQueue.events.filter(row => {
      if (row.version !== version || events.length >= 150) return true;
      const {day,event,target,n} = row;
      events.push({day,event,target,n});
      return false;
    });
    statsQueue.batch = {batch:randomId(),install:statsQueue.install,version,events};
  }
  storeStats();
  if (!statsQueue.batch) return;
  statsUploading = true;
  const epoch = statsEpoch;
  try {
    const reply = await callService("stats", statsQueue.batch);
    if (consent && statsEpoch === epoch && reply.accepted) {
      statsQueue.batch = null;
      storeStats();
    }
  } catch {}
  finally { if (statsEpoch === epoch) statsUploading = false; }
}
function setStatsConsent(enabled) {
  try {
    localStorage.setItem(consentKey, JSON.stringify(enabled));
    if (enabled && consent !== true) {
      statsQueue = {install:randomId(),events:[],batch:null};
      storeStats();
    }
  } catch {}
  consent = enabled;
  if (!enabled) {
    statsEpoch++;
    statsUploading = false;
    clearTimeout(statsTimer);
    statsTimer = null;
    statsQueue = null;
    try { localStorage.removeItem(queueKey); } catch {}
    network?.cancelStatistics?.();
  } else {
    trackUsage("open", "app");
    trackUsage("module", tab);
  }
  const firstDialog = $("sheet").querySelector("[data-act='stats-enable']");
  if (firstDialog) $("dialog").close();
  render();
}
function beginOptionalServices() {
  if (!network) return;
  if (consent === true && !statsQueue) setStatsConsent(false);
  if (consent === null) {
    openSheet("自愿使用统计",
      "同意后会使用随机安装标识，统计启动、模块使用、应用版本及登录和同步结果。你可以随时在「我的」关闭。",
      btn("允许统计", "stats-enable", "tinybtn consent-enable") +
      '<button class="tinybtn consent-cancel" data-act="stats-disable" autofocus>取消</button>', false);
    $("dialog").addEventListener("close", () => {
      if (consent === null) setStatsConsent(false);
    }, {once:true});
  } else if (consent) {
    trackUsage("open", "app");
    trackUsage("module", tab);
  }
  refreshRules();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) uploadStats(); });
window.addEventListener("online", uploadStats);
setInterval(uploadStats, 60000);
document.addEventListener("change", event => {
  if (event.target.id === "usage-stats") setStatsConsent(event.target.checked);
});

const ruleStorageKey = "nynu-assessment-rules";
const approvedRules = readAcademicCache(ruleStorageKey) || {};
let refreshedRulesAt = 0;
function approvedCourseRule(term, code) {
  if (!code) return null;
  return approvedRules[term]?.find(row => row.course.toLowerCase() === String(code).toLowerCase()) || null;
}
async function refreshRules() {
  const term = currentAcademicTerm();
  if (!serviceConfigured() || !validTermKey(term) || Date.now() - refreshedRulesAt < 300000) return;
  refreshedRulesAt = Date.now();
  try {
    const data = await callService("rules", term);
    if (data.term !== term || !Array.isArray(data.rules) ||
        !data.rules.every(row => /^[A-Za-z0-9_-]{1,64}$/.test(row.course) && ["考试","考查"].includes(row.method))) return;
    approvedRules[term] = data.rules;
    localStorage.setItem(ruleStorageKey, JSON.stringify(approvedRules));
    render();
  } catch {}
}
let proposedCourse = null;
function showAssessmentFeedback(code, term) {
  if (!serviceConfigured()) {
    openSheet("考核方式有误", "当前测试包还未配置反馈服务。");
    return;
  }
  proposedCourse = {course:code,term};
  openSheet("考核方式有误", "选择你确认的考核方式。反馈包含课程代码和学期，由管理员审核后生效。",
    btn("建议改为考试", "feedback-exam") + btn("建议改为考查", "feedback-review"));
}
async function submitFeedback(method) {
  if (!proposedCourse) return;
  const feedback = {...proposedCourse,method};
  proposedCourse = null;
  openSheet("考核方式反馈", "正在提交…");
  try {
    await callService("feedback", feedback);
    if ($("dialog").open) openSheet("考核方式反馈", "已提交，等待管理员审核。");
  } catch (error) {
    if ($("dialog").open) openSheet("提交失败", esc(error.message),
      btn("重试", method === "考试" ? "feedback-exam" : "feedback-review"));
    proposedCourse = {course:feedback.course,term:feedback.term};
  }
}

async function checkForUpdate() {
  if (!serviceConfigured()) {
    openSheet("检查更新", "当前版本 " + esc(versionLabel()) + "。此安装包尚未配置更新服务。");
    return;
  }
  openSheet("检查更新", "正在查询版本…");
  try {
    const update = await callService("update");
    if (!$("dialog").open) return;
    if (update.published === false) {
      openSheet("检查更新", "当前版本 " + esc(update.currentVersion) + "。暂未发布可下载的更新。");
      return;
    }
    const notes = '<p class="update-notes">' + esc(update.notes) + '</p>';
    openSheet(update.available ? "发现更新" : "已是最新版本",
      "<p>" + esc(update.currentVersion) + (update.available ? " → " + esc(update.versionName) : "") + "</p>" + notes,
      update.available ? btn("下载安装包", "download-update") : "");
  } catch (error) {
    if ($("dialog").open) openSheet("检查更新", esc(error.message), btn("重试", "check-update"));
  }
}
async function downloadUpdate() {
  openSheet("下载更新", "正在下载并核对安装包…");
  try {
    await callService("install");
    if ($("dialog").open) openSheet("安装更新", "请在安卓系统安装界面确认。");
  } catch (error) {
    if ($("dialog").open) openSheet("安装更新", esc(error.message), btn("重新下载", "download-update"));
  }
}

