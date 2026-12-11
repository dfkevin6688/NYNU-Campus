"use strict";
const $ = (id) => document.getElementById(id);
const paths = {
  bolt: '<path d="m13 2-8 12h6l-1 8 9-12h-6z"/>',
  washer: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M4 8h16m-12-2h1m6 0h1"/><circle cx="12" cy="14" r="3.5"/>',
  chart: '<path d="M4 4v16h16M8 16v-3m5 3V9m5 7V5"/>',
  drop: '<path d="M12 3c3.6 4.3 6 7.6 6 10.4A6 6 0 0 1 6 13.4C6 10.6 8.4 7.3 12 3Z"/>',
  scan: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M4 12h16"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 4-1 6-2 8h16c-1-2-2-4-2-8Zm-8 12a2 2 0 0 0 4 0"/>',
  profile:
    '<circle cx="12" cy="8" r="3.6"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  cats: '<circle cx="5" cy="9" r="1.7"/><circle cx="9" cy="5" r="1.7"/><circle cx="15" cy="5" r="1.7"/><circle cx="19" cy="9" r="1.7"/><path d="M5 15a7 7 0 0 0 14 0c0-3-3-6-7-6s-7 3-7 6Z"/>',
  home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>',
  grid: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-12 3v5m6-5v5"/>',
  tasks:
    '<rect x="5" y="5" width="14" height="16" rx="3"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m8 13 2 2 5-5"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  book: '<path d="M12 6C9 4 5 4 2 5v13c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v13"/>',
  refresh:
    '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 8a8 8 0 0 1 13-3l2 4M4 15l2 4a8 8 0 0 0 13-3"/>',
  arrow: '<path d="m9 5 7 7-7 7"/>',
  type: '<path d="M3 7V4h10v3M8 4v15m-3 0h6m3-8V9h7v2m-3-2v10m-2 0h4"/>',
  swap: '<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  more: '<path stroke-width="3" stroke-linecap="round" d="M5 12h.01m6.99 0h.01m6.99 0h.01"/>',
  import: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
};
const icon = (name) =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24">' +
  paths[name] +
  "</svg>";
function setFoldExpanded(button, body, open) {
  button.setAttribute("aria-expanded", String(open));
  body.classList.toggle("expanded", open);
  body.toggleAttribute("inert", !open);
  if (open) body.removeAttribute("aria-hidden");
  else body.setAttribute("aria-hidden", "true");
}
const tabs = [
  ["home", "今天"],
  ["grid", "课表"],
  ["cats", "咪咪"],
  ["tasks", "待办"],
  ["profile", "我的"],
];
const launchPages = tabs;
const launchPageKey = "nynu-launch-page";
function readLaunchPage() {
  try {
    const saved = localStorage.getItem(launchPageKey);
    if (launchPages.some(([page]) => page === saved)) return saved;
  } catch {}
  return "home";
}
let launchPage = readLaunchPage();
let tab = location.hash === "#grid" ? "grid" : launchPage;
let week = semesterWeek(zhDate()) || 1;
let timer;
const nativeApp = location.pathname === "/android_asset/index.html";
const localOrigins = ["http://127.0.0.1:8766", "http://127.0.0.1:8767", "http://127.0.0.1:8768"];
const desktopOrigin = localOrigins.includes(location.origin) ? location.origin : localOrigins[0];
const liveWork = nativeApp || location.origin === desktopOrigin;
let homework = null;
let homeworkBusy = false;
let autoSync = readAcademicCache("nynu-auto-sync") !== false;
let learningConnected = readAcademicCache("nynu-learning-connected") === true;
let loggingOut = false;
const lastSyncAttempt = new Map();
const loginRequired = new Set();
function validAssignments(data) {
  return (
    data &&
    Number.isFinite(data.synced) &&
    Array.isArray(data.items) &&
    data.items.every((t) =>
      ["title", "course", "due", "status"].every(
        (k) => typeof t[k] === "string",
      ),
    )
  );
}
try {
  const cached = JSON.parse(localStorage.getItem("nynu-homework"));
  if (validAssignments(cached)) {
    homework = cached;
    learningConnected = true;
  }
} catch {}
window.acceptAssignments = (data, preserveSkipped = false, targetedCourseIds = null) => {
  if (!validAssignments(data))
    throw new Error("作业格式异常，已保留上次同步结果");
  const hasCounts = Number.isSafeInteger(data.scanned) && Number.isSafeInteger(data.total) &&
    data.scanned >= 0 && data.total >= data.scanned;
  const partial = hasCounts && data.scanned < data.total;
  const start = termStart(zhDate());
  const sameTerm = start && homework?.start === start;
  const checked = new Set(Array.isArray(data.checkedCourseIds)
    ? data.checkedCourseIds.filter(validLearningId) : []);
  const targeted = targetedCourseIds !== null;
  const selected = data.manualSelection ? new Set(savedHomeworkSelection()?.selected || []) : null;
  const incompleteFull = data.partialFullScan === true;
  const sweepComplete = !targeted && !incompleteFull && (!selected || [...selected].every(id => checked.has(id)));
  let retained = [];
  if (targeted) {
    if (!sameTerm || !Array.isArray(targetedCourseIds) || !targetedCourseIds.length ||
        !targetedCourseIds.every(id => validLearningId(id) && checked.has(id)) ||
        checked.size !== new Set(targetedCourseIds).size ||
        data.items.some(item => !checked.has(item.courseId)))
      throw new Error("单门课程结果不完整，已保留上次同步结果");
    retained = homework.items.filter(item => !checked.has(item.courseId));
  } else if (preserveSkipped && sameTerm) {
    if (incompleteFull) {
      retained = homework.items.filter(item => !checked.has(item.courseId));
    } else if (data.manualSelection) {
      retained = homework.items.filter(item => selected.has(item.courseId) && !checked.has(item.courseId));
    } else if (partial && Array.isArray(data.skippedNames)) {
      const skipped = new Set(data.skippedNames);
      retained = homework.items.filter(item => skipped.has(item.course));
    }
  }
  const fresh = data.items.map(({ courseId, course, title, due, deadline, status, section, starts, manuallySelected }) => ({
    ...(validLearningId(courseId) ? {courseId} : {}),
    section: typeof section === "string" ? section : "",
    starts: typeof starts === "string" && /^\d{4}-\d{2}-\d{2}$/.test(starts) ? starts : "",
    course, title, due,
    deadline: typeof deadline === "string" ? deadline : "",
    status,
    readAt: data.synced,
    selectionTerm: manuallySelected ? start : null,
  }));
  // Rows from older releases lack IDs. Never clear them on an empty targeted read.
  const legacyKey = item => JSON.stringify([item.course, item.section || "", item.title]);
  const freshKeys = new Set(fresh.map(legacyKey));
  const snapshot = {
    synced: data.synced,
    sweepAt: sweepComplete ? data.synced : sameTerm ? (homework.sweepAt ?? homework.synced) : 0,
    start,
    ...(targeted ? {scanned:homework.scanned, total:homework.total} :
      hasCounts ? {scanned:data.scanned, total:data.total} : {}),
    items: [...fresh, ...retained.filter(item => item.courseId || !freshKeys.has(legacyKey(item)))],
  };
  localStorage.setItem("nynu-homework", JSON.stringify(snapshot));
  homework = snapshot;
  learningConnected = true;
  localStorage.setItem("nynu-learning-connected", "true");
};
const workSummary = () => homework ? "上次同步 " + syncDate(homework.synced) +
  (homework.scanned < homework.total ? " · 已查 " + homework.scanned + "/" + homework.total + " 门课" : "")
  : learningConnected ? "尚未成功同步作业" : "尚未登录学习通";
// Prefer the section's explicit semester. For unlabelled sections use this
// semester's full registrar timetable, including courses taught on alternate weeks.
function semesterLabel(text = "") {
  const label = text.normalize("NFKC").replace(/[—–－]/g, "-");
  const years = label.match(/(?:^|[^\d])(20\d{2}|\d{2})\s*[-/]\s*(20\d{2}|\d{2})\s*(?:[-/(]|学年\s*第?)\s*([12一二])(?:学期)?(?!\d)/);
  if (years) {
    const first = Number(years[1]) % 100 + 2000;
    if (Number(years[2]) % 100 === (first + 1) % 100)
      return first + "-" + ("1一".includes(years[3]) ? 1 : 2);
  }
  const season = label.match(/(20\d{2})\s*年?\s*([春秋])/);
  if (!season) return "";
  return season[2] === "秋" ? season[1] + "-1" : (Number(season[1]) - 1) + "-2";
}
function courseNameKey(text) {
  return text.normalize("NFKC").replace(/\s+/g, "")
    .replace(/中国近现代史纲要/g, "中国近代史纲要")
    .replace(/[—–]/g, "-").toLowerCase()
    .replace(/[-_:]?\(?(?:20\d{2}年?[春秋](?:季|期|学期)?|(?:20\d{2}|\d{2})[-/](?:20\d{2}|\d{2})(?:[-/(]|学年第?)[12一二](?:学期)?)\)?$/, "");
}
function semesterAssignments(items, timetable, today) {
  const start = termStart(today);
  if (!start) return [];
  const year = Number(start.slice(0, 4));
  const term = start.slice(5, 7) >= "08" ? year + "-1" : (year - 1) + "-2";
  const names = new Set(timetable?.version === 2 && timetable.startOfTerm === start
    ? timetable.courses.map(c => courseNameKey(c.name)) : []);
  return items.flatMap(item => {
    const taskTerm = semesterLabel(item.title);
    // An explicit term on the assignment takes precedence over the reused class section.
    if (taskTerm) return taskTerm === term ? [item] : [];
    if (item.selectionTerm === start) return [item];
    const labels = [item.section, item.course].map(s => semesterLabel(s)).filter(Boolean);
    if (labels.length && labels.some(label => label !== term)) return [];
    if (labels.length || names.has(courseNameKey(item.course)) ||
        (item.starts && termStart(item.starts) === start)) return [item];
    return [];
  });
}
function homeworkCountdown(value) {
  const text = typeof value === "string" ? value.normalize("NFKC").trim() : "";
  const match = text.match(/^剩余\s*(?:(\d{1,4})\s*天)?\s*(?:(\d{1,4})\s*小时)?\s*(?:(\d{1,4})\s*分钟)?$/) ||
    text.match(/^(?:(\d{1,4})\s*days?\s*)?(?:(\d{1,4})\s*hours?\s*)?(?:(\d{1,4})\s*minutes?\s*)?(?:left|remaining)$/i);
  if (!match || !match.slice(1).some(Boolean)) return null;
  const [days, hours, minutes] = match.slice(1).map(n => Number(n || 0));
  const label = [days && days + " 天", hours && hours + " 小时", minutes && minutes + " 分钟"].filter(Boolean).join(" ");
  return {minutes: (days * 24 + hours) * 60 + minutes, text: "同步时剩余 " + (label || "0 分钟")};
}
function activeTasks() {
  if (!learningConnected || !homework) return [];
  return semesterAssignments(homework.items, personal, zhDate()).map((item, id) => {
    const countdown = homeworkCountdown(item.due);
    const end = dueTimestamp(item) ?? (countdown
      ? (item.readAt ?? homework.synced) + countdown.minutes * 60000
      : null);
    const retained = item.readAt != null && item.readAt !== homework.synced;
    const hot = end !== null && zhDate(new Date(end)) === zhDate();
    return {
      ...item,
      id,
      due: countdown?.text || item.due || "未显示截止时间",
      endAt: end,
      tag: retained ? "上次查到" : hot ? "今天截止" : item.status,
      hot,
    };
  });
}
function syncHomework(quiet = false, full = false) {
  return openAccount("chaoxing", quiet, full);
}
const homeworkSelectionKey = "nynu-learning-course-selection-v1";
const learningInboxKey = "nynu-learning-inbox-seen-v1";
let learningSessionEpoch = 0;
let inboxResult = null;
function resetLearningInbox() {
  learningSessionEpoch++;
  localStorage.removeItem(learningInboxKey);
  try {
    localStorage.removeItem(inboxScopeKey(learningInboxAttemptKey));
    localStorage.removeItem(inboxScopeKey(learningInboxFailureKey));
  } catch {}
}
const validLearningId = id => typeof id === "string" && /^\d{1,20}:\d{1,20}(?::\d{1,20})?$/.test(id);
let learningCatalog = [], unreviewedLearning = 0, learningCatalogTerm = null;
function savedHomeworkSelection() {
  const start = termStart(zhDate());
  const saved = readAcademicCache(homeworkSelectionKey);
  return start && saved?.start === start && Array.isArray(saved.selected) && saved.selected.every(validLearningId)
      && Array.isArray(saved.known) && saved.known.every(validLearningId) ? saved : null;
}
function resetHomeworkSelection() {
  try { localStorage.removeItem(homeworkSelectionKey); } catch {}
  learningCatalog = [];
  learningCatalogTerm = null;
  unreviewedLearning = 0;
}
function homeworkCourseScope(full, catalog, inboxCourses = null) {
  const start = termStart(zhDate());
  const pick = savedHomeworkSelection();
  const trusted = start && personal?.version === 2 && personal.schoolLogin &&
    personal.startOfTerm === start && personal.schoolAccount === activeSchoolAccount;
  const names = trusted ? [...new Set(personal.courses.map(c => c.name))] : [];
  if (!full && !inboxCourses && !catalog && !pick && !names.length) return "";
  return JSON.stringify({start:start || "", names, full, catalog, ...(pick ? {selected:pick.selected} : {}),
    ...(inboxCourses ? {inboxCourses} : {})});
}
function receiveLearningCatalog(rows) {
  if (!Array.isArray(rows) || rows.length > 512 || !rows.every(r => r &&
      typeof r.name === "string" && r.name.length > 0 && r.name.length <= 500 &&
      (r.id === "" || validLearningId(r.id)))) throw new Error("课程目录格式异常");
  learningCatalog = rows;
  learningCatalogTerm = termStart(zhDate());
  const pick = savedHomeworkSelection();
  const known = new Set(pick?.known || []);
  unreviewedLearning = pick ? rows.filter(row => row.id && !known.has(row.id)).length : 0;
}
function showLearningCourses() {
  if (tab !== "profile") return;
  if (!learningCatalogTerm || learningCatalogTerm !== termStart(zhDate())) {
    openSheet("要同步的课程", "当前不在已配置的学期内，暂不能保存本学期名单。");
    return;
  }
  const pick = savedHomeworkSelection();
  const picked = new Set(pick?.selected || []);
  const known = new Set(pick?.known || []);
  const rows = learningCatalog.map(row => {
    const checked = row.id && (pick ? picked.has(row.id) : row.suggested);
    const info = !row.id ? "学习通未提供可识别的班级编号" :
      [row.starts, pick && !known.has(row.id) ? "新出现" : row.suggested ? "建议选择" : ""].filter(Boolean).join(" · ");
    return '<label class="setting-row profile-row profile-toggle learning-course-row"><span class="profile-row-text"><strong>' +
      esc(row.name) + '</strong><small>' + esc(info) + '</small></span><input type="checkbox" data-learning-course="' +
      esc(row.id) + '"' + (checked ? " checked" : "") + (row.id ? "" : " disabled") +
      '><span class="learning-course-mark" aria-hidden="true"></span></label>';
  }).join("");
  openSheet("要同步的课程", '<p>勾选本学期要查作业的课程，包括独立网课。以后只同步你选的课程。</p>' +
    '<div class="learning-course-list">' + (rows || "学习通目前没有可选课程") + '</div>' +
    '<p id="learning-choice-count" role="status"></p>',
    btn("保存并同步", "learning-save-courses") + (pick ? btn("恢复自动匹配", "learning-reset-courses") : ""));
  updateLearningChoiceCount();
}
function updateLearningChoiceCount() {
  const count = $("learning-choice-count");
  if (!count) return;
  const n = $("sheet").querySelectorAll("[data-learning-course]:checked:not(:disabled)").length;
  count.textContent = n ? "已选 " + n + " 门" : "未选课程，保存后不查询作业。";
}
function saveLearningCourses() {
  if (tab !== "profile" || connection || !learningCatalogTerm ||
      learningCatalogTerm !== termStart(zhDate()) || !$("learning-choice-count")) return;
  const selected = Array.from($("sheet").querySelectorAll("[data-learning-course]:checked:not(:disabled)"),
    input => input.dataset.learningCourse).filter(validLearningId);
  try {
    localStorage.setItem(homeworkSelectionKey, JSON.stringify({start:learningCatalogTerm,
      selected, known:learningCatalog.map(row => row.id).filter(validLearningId)}));
  } catch { notice("无法保存课程名单，请重试"); return; }
  unreviewedLearning = 0;
  $("dialog").close();
  runAccount("chaoxing", null, false);
}
function notice(s, duration = 1800) {
  $("toast").textContent = s;
  $("toast").classList.add("show");
  clearTimeout(timer);
  if (duration) timer = setTimeout(() => $("toast").classList.remove("show"), duration);
}
const btn = (label, action, cl = "tinybtn") =>
  '<button class="' + cl + '" data-act="' + action + '">' + label + "</button>";
const title = (a, b, extra = "") =>
  '<div class="heading"><div><h1>' +
  a +
  '</h1>' + (b ? '<p class="subtitle">' + b + "</p>" : "") + "</div>" +
  extra +
  "</div>";
const panel = (name, label, extra = "") =>
  '<div class="panelhead"><div class="inline"><span class="iconbox">' +
  icon(name) +
  "</span><h2>" +
  label +
  "</h2></div>" +
  extra +
  "</div>";
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function readSavedWeek() {
  try {
    return JSON.parse(localStorage.getItem("nynu-personal-week-v1"));
  } catch {
    return null;
  }
}
let personal = readSavedWeek(),
  usePersonal = !!personal;
function checkedWeek(x) {
  const integer = Number.isInteger;
  return (
    x &&
    (x.version === 1 ||
      (x.version === 2 &&
        Array.isArray(x.covered) &&
        x.covered.includes(x.week) &&
        x.covered.every((w) => integer(w) && w >= 1 && w <= 24) &&
        /^\d{4}-\d{2}-\d{2}$/.test(x.startOfTerm) &&
        Number.isFinite(Date.parse(x.startOfTerm)))) &&
    integer(x.week) &&
    x.week >= 1 &&
    x.week <= 24 &&
    typeof x.importDate === "string" &&
    Number.isFinite(Date.parse(x.importDate)) &&
    Array.isArray(x.slots) &&
    x.slots.length > 0 &&
    x.slots.length <= 24 &&
    x.slots.every(
      (v) => typeof v === "string" && /^\d{2}:\d{2}–\d{2}:\d{2}$/.test(v),
    ) &&
    Array.isArray(x.courses) &&
    x.courses.length > 0 &&
    x.courses.length <= 256 &&
    x.courses.every(
      (c) =>
        c &&
        integer(c.day) &&
        c.day >= 1 &&
        c.day <= 7 &&
        integer(c.start) &&
        c.start >= 1 &&
        integer(c.length) &&
        c.length >= 1 &&
        c.start + c.length - 1 <= x.slots.length &&
        typeof c.name === "string" &&
        c.name.trim().length > 0 &&
        c.name.length <= 170 &&
        (x.version === 1 ||
          (typeof c.room === "string" &&
            typeof c.rule === "string" &&
            Array.isArray(c.weeks) &&
            c.weeks.length > 0 &&
            c.weeks.every((w) => x.covered.includes(w)) &&
            Array.isArray(c.ruleWeeks) &&
            c.ruleWeeks.every((w) => integer(w) && w >= 1 && w <= 24))),
    )
  );
}
if (!checkedWeek(personal) || !personal.schoolLogin || !validSchoolAccount(activeSchoolAccount) ||
    personal.schoolAccount !== activeSchoolAccount) {
  personal = null;
  usePersonal = false;
}
week = usePersonal ? activePersonalWeek() : week;
function weekBadge(c) {
  if (c[6] === "odd") return "单周";
  if (c[6] === "even") return "双周";
  const weeks = c[7];
  if (!weeks || weeks.length < 2)
    return weeks?.length === 1 ? "第 " + weeks[0] + " 周" : "";
  if (weeks.every((w) => w % 2 === 1)) return "单周";
  if (weeks.every((w) => w % 2 === 0)) return "双周";
  return "";
}
function listFor(w) {
  if (!usePersonal) return [];
  if (personal.version === 1 && w !== personal.week) return [];
  return personal.courses
    .filter((c) => personal.version === 1 || c.weeks.includes(w))
    .map((c) => [
      c.day,
      c.start,
      c.length,
      c.name,
      c.room || "",
      c.name.charCodeAt(0) % 5,
      null,
      c.ruleWeeks,
      c.rule,
      c,
    ]);
}
function activePersonalWeek() {
  // The week stored in the portal snapshot is the import week, not today's week.
  return semesterWeek(zhDate()) ?? personal.week;
}
function lessonTime(c, w) {
  const date = usePersonal
    ? zhDate(new Date(personal.importDate))
    : "2026-11-30";
  const start = termStart(date);
  if (!start && usePersonal) {
    const t = personal.slots;
    return {
      start: t[c[1] - 1].split("–")[0],
      end: t[c[1] + c[2] - 2].split("–")[1],
      exact: true,
      label:
        t[c[1] - 1].split("–")[0] +
        "–" +
        t[c[1] + c[2] - 2].split("–")[1] +
        "（门户）",
    };
  }
  return periodRange(
    c[1],
    c[2],
    dateInWeek(start, w, c[0]),
    usePersonal ? personal.slots : schoolSlots,
  );
}
window.acceptPortalWeek = (x, schoolLogin = false, stay = false) => {
  if (!schoolLogin || !validSchoolAccount(x?.schoolAccount) || !checkedWeek(x)) {
    if (!stay) notice("文件格式无效，已保留现有课表");
    return false;
  }
  try {
    x = { ...x, schoolLogin: schoolLogin === true };
    localStorage.setItem("nynu-personal-week-v1", JSON.stringify(x));
  } catch {
    if (!stay) notice("本机存储空间不可用，原课表已保留");
    return false;
  }
  const keepWeek = stay && usePersonal && x.covered?.includes(week);
  if (!stay || !personal) usePersonal = true;
  personal = x;
  if (schoolLogin && validSchoolAccount(x.schoolAccount)) setSchoolAccount(x.schoolAccount, x.schoolName);
  if (!keepWeek) week = activePersonalWeek();
  saveWidgets();
  if (stay) {
    render();
    return true;
  }
  if ($("dialog").open) $("dialog").close();
  got(tab === "exams" ? "exams" : "grid");
  notice(
    x.source === "nynu-kingosoft"
      ? "已导入教务平台学期课表"
      : "已导入第 " + week + " 周课表",
  );
  return true;
};
function calSheet() {
  openSheet(
    "冬夏作息",
    '2026–2027 学年 · 10 月 1 日起冬季，5 月 1 日起夏季。<br>下午和晚间按校历公布的连节时段显示。<table class="periods"><tr><th>节次</th><th>冬季</th><th>夏季</th></tr>' +
      periods
        .map(
          (p) =>
            "<tr><td>" +
            p.lo +
            (p.hi === p.lo ? "" : "–" + p.hi) +
            "</td><td>" +
            p.w +
            "</td><td>" +
            p.s +
            "</td></tr>",
        )
        .join("") +
      "</table>",
  );
}
function todayLessonPlan(today, w, now) {
  if (!usePersonal) return {available:false, rows:[], message:"还没有课表", action:"go-profile",
    hint:"在「我的」同步课表后显示"};
  if (termStart(today) !== personal.startOfTerm || semesterWeek(today) !== w ||
      (personal.version === 2 && !personal.covered?.includes(w))) {
    return {available:false, rows:[], message:"今天暂无课表", action:"go-grid"};
  }
  const day = new Date(today + "T00:00:00Z").getUTCDay() || 7;
  const rows = listFor(w).map((course,index) => ({course,index}))
    .filter(({course}) => course[0] === day)
    .sort((a,b) => a.course[1] - b.course[1] || a.index - b.index)
    .map(({course,index}) => {
      const time = lessonTime(course,w);
      const start = time.exact && time.start ? asMinutes(time.start) : NaN;
      const end = time.exact && time.end ? asMinutes(time.end) : NaN;
      const state = !Number.isFinite(start) || !Number.isFinite(end) ? "unknown" :
        now >= end ? "done" : now >= start ? "current" : "later";
      const period = course[1] + (course[2] > 1 ? "–" + (course[1] + course[2] - 1) : "") + " 节";
      return {course,index,time,start,state,period};
    });
  const next = rows.filter(row => row.state === "later").reduce((a,row) =>
    !a || row.start < a.start ? row : a, null);
  const current = rows.find(row => row.state === "current");
  const featured = next || current;
  const message = rows.length === 0 ? "今天没有安排课程" :
    rows.some(row => row.state === "unknown") ? "今天有课程时间待确认" : "今天没课了";
  return {available:true,rows,featured,label:next ? "下一节课" : current ? "正在上课" : "",
    remaining:next ? next.start - now : 0,message,action:"go-grid"};
}

function todayCoursesCard(plan, w) {
  const {rows,featured} = plan;
  const count = plan.available ? '<span class="today-count">' + rows.length + ' 节</span>' : "";
  const heading = '<div class="today-card-head"><h2>' + icon("book") + ' 今日课程</h2>' +
    count + btn("课表 " + icon("arrow"), "go-grid") + "</div>";
  const details = row => esc([row.time.label || row.period, row.course[4]].filter(Boolean).join(" · "));
  const action = row => "detail-" + w + "-" + row.index;
  let primary;
  if (featured) {
    const hours = Math.floor(plan.remaining / 60), minutes = plan.remaining % 60;
    const countdown = plan.remaining ? (hours ? hours + "小时" : "") +
      (minutes ? minutes + "分钟" : "") + "后上课" : "";
    primary = '<button class="today-lesson-feature" data-act="' + action(featured) +
      '"><span class="today-feature-top"><span>' + plan.label + '</span>' +
      (countdown ? '<small>' + countdown + '</small>' : "") +
      '</span><strong>' + esc(featured.course[3]) + '</strong><span class="today-lesson-meta">' +
      details(featured) + '</span></button>';
  } else {
    primary = '<button class="today-lesson-feature today-lesson-empty" data-act="' + plan.action +
      '"><strong>' + esc(plan.message) + '</strong>' +
      (plan.hint ? '<span class="today-lesson-meta">' + esc(plan.hint) + '</span>' : '') + '</button>';
  }
  const rest = rows.filter(row => row !== featured);
  const list = rest.length ? '<div class="today-lesson-list">' + rest.map(row =>
    '<button class="today-lesson-row" data-act="' + action(row) + '"><span class="today-lesson-slot">' +
    esc(row.period) + '</span><span class="today-lesson-copy"><strong>' + esc(row.course[3]) +
    '</strong><small>' + details(row) + '</small></span>' +
    (row.state === "done" ? '<span class="today-lesson-badge">已上</span>' :
      row.state === "current" ? '<span class="today-lesson-badge active">上课中</span>' : "") +
    '</button>').join("") + '</div>' : "";
  return '<section class="card today-courses" aria-label="今日课程">' + heading + primary + list + '</section>';
}

// Native contract confirmed by project owner; this checkout still has no native implementation.
// powerQuery(requestId, mode, paramsJson, schoolAccount) returns no value; powerResult(requestId,data,error) is async.
// areas: {areas:[{id,name}], buildings:[{areaId,buildId,compCode,title}]} in one call.
// rooms({areaId,buildId,compCode}): {rooms:[{roomId,title,power}]}; do not store list or its power values.
// read({areaId,buildId,compCode,roomId}): {power,roomName,at}; power is decimal text in 度, at is Unix ms.
// Failure: data={code,error}; codes are login_required, room_missing, upstream, busy.
const dormPower = (() => {
  const roomKey = "nynu-power-room", readingKey = "nynu-power-reading";
  const field = value => typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, 160) : "";
  const validDate = value => typeof value === "number" && value > 0 && Number.isFinite(new Date(value).getTime());
  const getReading = () => {
    const result = readAcademicCache(readingKey);
    return result && /^\d+\.\d{2}$/.test(result.power) && validDate(result.at) ? result : null;
  };
  const getRoom = () => {
    const result = readAcademicCache(roomKey);
    return result && ["areaId","areaName","buildId","roomId","roomName"].every(key => field(result[key])) ? result : null;
  };
  const localStamp = at => {
    const fields = new Intl.DateTimeFormat("en-GB", {
      timeZone:"Asia/Shanghai", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
    }).formatToParts(at);
    const part = name => fields.find(entry => entry.type === name)?.value || "";
    return part("month") + "-" + part("day") + " " + part("hour") + ":" + part("minute");
  };
  const powerSupported = () => nativeApp && typeof window.CampusAccount?.powerQuery === "function";
  const schoolLinked = () => validSchoolAccount(activeSchoolAccount);
  const otherBusy = () => !!connection || loggingOut;
  const settlementText = "官方每日 22:40–次日 02:30 结算，期间电费暂时无法查询。";
  const settlementUnavailable = "22:40–02:30 不可用";
  const settling = () => {
    const fields = new Intl.DateTimeFormat("en-GB", {
      timeZone:"Asia/Shanghai", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
    }).formatToParts(new Date());
    const part = name => Number(fields.find(entry => entry.type === name)?.value || 0);
    const minutes = part("hour") * 60 + part("minute");
    return minutes >= 22 * 60 + 40 || minutes < 2 * 60 + 30;
  };
  const error = code => Object.assign(new Error(code), {code});
  const parse = value => { if (typeof value !== "string") return value; try { return JSON.parse(value); } catch { return null; } };
  let current = null, serial = 0, generation = 0, wizard = null, code = "", reading = false, issueText = "";
  const folds = {log: false, top: false};
  function toggleFold(key) {
    if (!(key in folds)) return;
    folds[key] = !folds[key];
    const button = document.querySelector('[data-act="power-toggle-' + key + '"]');
    const body = document.getElementById("dorm-fold-" + key);
    if (!button || !body) return;
    setFoldExpanded(button, body, folds[key]);
  }
  function fold(key, iconName, label, tag, body) {
    const open = folds[key];
    return '<section class="card dorm-fold">' +
      '<button type="button" class="dorm-fold-head" data-act="power-toggle-' + key + '"' +
      ' aria-expanded="' + open + '" aria-controls="dorm-fold-' + key + '">' +
      '<span class="iconbox">' + icon(iconName) + "</span><strong>" + label + "</strong>" +
      (tag ? '<span class="dorm-tag">' + tag + "</span>" : "") +
      '<span class="dorm-chevron">' + icon("arrow") + "</span></button>" +
      '<div id="dorm-fold-' + key + '" class="dorm-fold-body' + (open ? " expanded" : "") + '"' +
      (open ? "" : ' inert aria-hidden="true"') + ">" +
      '<div class="dorm-fold-inner">' + body + "</div></div></section>";
  }
  function request(mode, params = {}) {
    if (!powerSupported()) return Promise.reject(error("upstream"));
    if (current || otherBusy()) return Promise.reject(error("busy"));
    return new Promise((resolve, reject) => {
      issueText = "";
      const id = "power-" + Date.now() + "-" + ++serial;
      // 原生侧上限 60 秒，自动登录时放宽到 90 秒；这里必须比它长，
      // 否则会在原生还在登录时提前放弃，用户看到的是误报失败。
      const timer = setTimeout(() => {
        if (current?.id === id) window.powerResult(id, null, {code:"upstream"});
      }, 95000);
      current = {id, timer, resolve, reject};
      try { window.CampusAccount.powerQuery(id, mode, JSON.stringify(params), activeSchoolAccount || ""); }
      catch { window.powerResult(id, null, {code:"upstream"}); }
    });
  }
  window.powerResult = (id, data, problem) => {
    if (current?.id !== id) return;
    const job = current;
    clearTimeout(job.timer);
    current = null;
    const result = parse(data);
    const issue = parse(problem);
    const issueCode = result?.code || issue?.code || (typeof problem === "string" ? problem : "");
    issueText = (typeof problem === "string" && problem ? problem : result?.error ? String(result.error) : "").slice(0, 140);
    if (problem || result?.error || !result || (issueCode && issueCode !== "ok")) {
      job.reject(error(["login_required","room_missing","upstream","busy"].includes(issueCode) ? issueCode : "upstream"));
    } else job.resolve(result);
  };
  function clear() {
    generation++;
    wizard = null;
    code = "";
    reading = false;
    if (current) {
      const job = current;
      clearTimeout(job.timer);
      current = null;
      job.reject(error("cancelled"));
    }
    try { localStorage.removeItem(readingKey); localStorage.removeItem(roomKey); localStorage.removeItem(historyKey); } catch {}
  }
  const historyKey = "nynu-power-history";
  const DAYMS = 86400000;
  function getHistory() {
    const raw = readAcademicCache(historyKey);
    const rows = Array.isArray(raw?.points) ? raw.points : [];
    return {points: rows.filter(row => Number.isFinite(row?.t) && Number.isFinite(row?.p)).slice(-2000)};
  }
  function saveHistory(points) {
    try { localStorage.setItem(historyKey, JSON.stringify({v:1, points})); } catch {}
  }
  function recordReading(power, at) {
    const {points} = getHistory();
    const last = points[points.length - 1];
    // 合并短时间内的同值查询，保留余额发生变化的读数。
    if (last && at >= last.t && at - last.t < 60000 && last.p === power) last.t = at;
    else points.push({t: at, p: power});
    saveHistory(points.slice(-2000));
  }
  // 电量只会因用电下降；一旦上升就是充值，不能计入消耗。
  function powerStats(points) {
    let consumed = 0, days = 0, intervals = 0;
    const tops = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const dt = (b.t - a.t) / DAYMS;
      if (dt <= 0) continue;
      const change = Math.round((b.p - a.p) * 100) / 100;
      if (change > 0) { tops.push({t: b.t, delta: change}); continue; }
      if (!(dt >= 0.25)) continue;
      consumed -= change;
      days += dt;
      intervals++;
    }
    const rate = days > 0 ? consumed / days : null;
    const current = points.length ? points[points.length - 1].p : null;
    return {current, rate, tops, intervals, days: rate > 0 ? current / rate : null};
  }
  function sparkline(points) {
    const from = Date.now() - 7 * DAYMS;
    const rows = points.filter(row => row.t >= from);
    if (rows.length < 2) return "";
    const values = rows.map(row => row.p);
    const min = Math.min(...values), span = Math.max(0.1, Math.max(...values) - min);
    const w = 300, h = 118, pad = 12;
    const x = i => pad + (w - pad * 2) * (i / (rows.length - 1));
    const y = value => pad + (h - pad * 2) * (1 - (value - min) / span);
    const line = rows.map((row, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(row.p).toFixed(1)).join(" ");
    const lastX = x(rows.length - 1).toFixed(1), lastY = y(rows[rows.length - 1].p).toFixed(1);
    const area = line + " L" + lastX + " " + (h - pad) + " L" + pad + " " + (h - pad) + " Z";
    return '<svg class="dorm-spark" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="近七天电量走势">' +
      '<path class="dorm-spark-area" d="' + area + '"></path>' +
      '<path class="dorm-spark-line" d="' + line + '"></path>' +
      '<circle cx="' + lastX + '" cy="' + lastY + '" r="3.2"></circle></svg>';
  }
  function metric(value, label, hint = "") {
    return '<div class="dorm-metric"><b>' + esc(value) + '</b><span>' + esc(label) +
      (hint ? '<small>' + esc(hint) + '</small>' : '') + '</span></div>';
  }
  function page() {
    const back = btn("‹ 返回今天", "go-home", "tinybtn academic-back");
    if (!nativeApp) return back + title("宿舍电量", "此功能仅在安卓应用内可用");
    const room = getRoom();
    if (!room) {
      return back + title("宿舍电量", "还没有设置宿舍") +
        '<section class="card empty"><p>先选择一次宿舍。之后每次查询都会记录在本机，用来看日均用电和还能用几天。</p>' +
        btn("选择宿舍", "power-pick") + "</section>";
    }
    const {points} = getHistory();
    const stat = powerStats(points);
    const latest = points[points.length - 1];
    const cached = getReading();
    const current = Number.isFinite(stat.current) ? stat.current : cached ? Number(cached.power) : null;
    const summary = [room.areaName, room.buildName, room.roomName].filter(Boolean).join(" · ");
    const empty = points.length < 2 || stat.rate == null;

    const head = '<section class="card dorm-head">' +
      '<div class="dorm-head-value">' + (current == null ? "—" : current.toFixed(2)) +
      '<small>度</small></div>' +
      '<div class="dorm-head-sub">' + (latest ? "最近查询 " + localStamp(latest.t) : "本机还没有查询记录") +
      "</div></section>";
    const settlement = '<p class="dorm-settlement' + (settling() ? " active" : "") + '">' +
      "<strong>结算时段</strong> " + settlementText +
      (settling() ? " 当前正在结算，请 02:30 后再试。" : "") + "</p>";

    const metrics = '<div class="dorm-metrics">' +
      metric(stat.rate == null ? "—" : stat.rate.toFixed(2), "日均用电", "度 / 天") +
      metric(stat.days == null ? "—" : stat.days.toFixed(1), "预计可用", "天") +
      metric(String(points.length), "本机记录", "次") + "</div>";

    const trend = sparkline(points);
    const trendCard = '<section class="card">' + panel("time", "近七天走势",
      stat.rate == null ? "" : '<span class="dorm-tag">' + stat.rate.toFixed(2) + " 度/天</span>") +
      (trend || '<p class="foot">最近七天至少需要两次查询才能画出走势。</p>') + "</section>";

    const rows = points.slice(-12).reverse().map((row, index, list) => {
      const prev = points[points.indexOf(row) - 1];
      const delta = prev ? Math.round((row.p - prev.p) * 100) / 100 : 0;
      const change = delta === 0 ? "" :
        delta > 0 ? '<span class="dorm-up">+' + delta.toFixed(2) + "</span>" :
        '<span class="dorm-down">-' + Math.abs(delta).toFixed(2) + "</span>";
      return '<li><span>' + esc(localStamp(row.t)) + "</span><b>" + row.p.toFixed(2) + " 度</b>" + change + "</li>";
    }).join("");
    const historyCard = fold("log", "tasks", "查询记录",
      points.length ? points.length + " 条" : "",
      rows ? '<ul class="dorm-log">' + rows + "</ul>" :
        '<p class="foot">还没有记录。点一次刷新就会记一条。</p>');

    const tops = stat.tops.slice(-5).reverse();
    const topCard = tops.length ? fold("top", "refresh", "充值记录", stat.tops.length + " 次",
      '<ul class="dorm-log">' + tops.map(row =>
        "<li><span>" + esc(localStamp(row.t)) + "</span><b>+" + row.delta.toFixed(2) + " 度</b></li>").join("") +
      "</ul>") : "";

    const actions = '<div class="dorm-actions">' +
      refreshButton("刷新电量", "power-read", {loading:reading, disabled:reading || otherBusy() || !!current, text:"刷新电量"}) +
      btn("更换宿舍", "power-pick") +
      btn("清除本机记录", "power-clear", "tinybtn") + "</div>";

    return back + title("宿舍电量", empty ? "再多查询几次就能算出日均" : summary) +
      '<div class="dorm-page">' + head + settlement + metrics + trendCard + historyCard + topCard + actions + "</div>";
  }
  function card() {
    if (!nativeApp) return "";
    const room = getRoom(), last = room && getReading();
    const main = last?.power || "—";
    let detail, label = "", action = "", disabled = false;
    if (!powerSupported()) detail = "此功能需要更新应用";
    else if (reading) { detail = "正在查询…"; label = "查询中"; action = "power-read"; disabled = true; }
    else if (otherBusy() || current || code === "busy") { detail = "正在同步其他数据，请稍后"; label = "刷新"; action = "power-read"; disabled = true; }
    else if (!schoolLinked() || code === "login_required") {
      detail = schoolLinked() ? "电费会话需要重新认证" : "需要先登录学校账号";
      label = "去登录"; action = "power-login";
    } else if (code) {
      detail = last ? (issueText || "刷新失败") + "，保留上次电量" :
        issueText || (code === "room_missing" ? "找不到该房间，请重新选择" : "查询失败，请重试");
      label = "重试"; action = room ? "power-read" : "power-pick";
    } else if (!room) {
      detail = "还没设置宿舍"; label = "选择宿舍"; action = "power-pick";
    } else {
      detail = last ? "" : "尚未查询";
      label = "刷新"; action = "power-read";
    }
    if (settling() && !detail) detail = settlementUnavailable;
    const control = !label ? "" : action === "power-read"
      ? refreshButton(label === "重试" ? "重试刷新宿舍电量" : "刷新宿舍电量", "power-read", {loading:reading, disabled})
      : disabled ? '<button type="button" class="tinybtn" disabled>' + esc(label) + "</button>"
      : btn(esc(label), action);
    const open = '<button type="button" class="dorm-power-open" data-act="power-detail">' +
      '<span class="dorm-power-value">' + esc(main) + (main === "—" ? "" : ' <small>度</small>') + "</span>" +
      (room ? '<span class="dorm-power-room">' + esc(room.roomName) + "</span>" : "") +
      (last ? '<span class="dorm-power-detail dorm-power-stamp">同步时间：<time datetime="' +
        esc(new Date(last.at).toISOString()) + '">' + esc(localStamp(last.at)) + "</time></span>" : "") +
      (detail ? '<span class="dorm-power-detail" role="status">' + esc(detail) + "</span>" : "") + "</button>";
    const heading = '<div class="today-card-head"><h2>' + icon("bolt") + '宿舍电量</h2>' + control + "</div>";
    const footer = '<div class="today-mini-footer">' + btn("查看全部 " + icon("arrow"), "power-detail") + "</div>";
    return '<section class="card dorm-power today-square-card" data-card="power" aria-label="宿舍电量">' + heading + open + footer + "</section>";
  }
  async function refresh() {
    const room = getRoom();
    if (!room || reading || otherBusy() || current || !powerSupported() || !schoolLinked()) return;
    if (settling()) {
      notice(settlementUnavailable);
      return;
    }
    const before = generation;
    reading = true;
    code = "";
    render();
    try {
      const {areaId, buildId, compCode, roomId} = room;
      const result = await request("read", {areaId,buildId,compCode,roomId});
      if (generation !== before) return;
      const raw = field(result.power);
      if (!/^\d+(?:\.\d+)?$/.test(raw) || +raw >= 1e9 || !validDate(result.at)) throw error("upstream");
      if (field(result.roomName) && field(result.roomName) !== room.roomName) {
        localStorage.setItem(roomKey, JSON.stringify({...room,roomName:field(result.roomName)}));
      }
      localStorage.setItem(readingKey, JSON.stringify({power:Number(raw).toFixed(2),at:result.at}));
      recordReading(Number(Number(raw).toFixed(2)), result.at);
      return true;
    } catch (issue) {
      if (generation === before) {
        setCode(issue.code || "upstream");
      }
    } finally {
      if (generation === before) { reading = false; render(); }
    }
  }
  function setCode(next) {
    code = next;
    // A native busy response can outlive the JS sync flag. Re-enable manual retry without polling.
    if (next === "busy") {
      const before = generation;
      setTimeout(() => {
        if (before === generation && code === "busy") { code = ""; render(); }
      }, 1600);
    }
  }
  const mark = '<div data-dorm-picker>';
  const alive = state => wizard === state && $("dialog").open && !!$("sheet").querySelector("[data-dorm-picker]");
  const opts = (rows, type) => rows.map(({title,index}) => btn(esc(title), "power-"+type+"-"+index)).join("");
  function show(state, heading, body, actions = "") {
    if (wizard === state) openSheet(heading, mark + body + "</div>", actions);
  }
  function campuses(state) {
    state.step = "area";
    show(state, "选择校区", '<div class="dorm-options">'+ opts(state.areas,"area") +"</div>");
  }
  function buildings(state) {
    state.step = "build";
    state.rooms = [];
    state.floor = null;
    const rows = state.buildings.filter(row => row.areaId === state.area.id);
    show(state, "选择楼栋", "<p>"+esc(state.area.title)+"</p>" +
      (rows.length ? '<div class="dorm-options">'+opts(rows,"build")+"</div>" : "<p>该校区暂无楼栋。</p>"), btn("上一步","power-back-area"));
  }
  // Use the room number, not the building prefix; keep nonstandard labels available.
  // 兼容 A/B 座写法：X08A-01（A 座 1 楼）、X11-101、A101、101、101 室。
  function roomInfo(title) {
    const text = String(title || "").normalize("NFKC").trim().toUpperCase();
    const matched = text.match(/(\d{1,3})(?:\s*[室房])?$/u);
    if (!matched) return {floor: null, wing: ""};
    const digits = matched[1];
    const head = text.slice(0, matched.index);
    const wingMatched = head.match(/([A-Z])\s*[-‐‑‒–—−]?\s*$/u);
    const wing = wingMatched ? wingMatched[1] : "";
    const floor = digits.length >= 3 ? Number(digits[0]) : Number(digits);
    return {floor: Number.isSafeInteger(floor) && floor > 0 ? floor : null, wing};
  }
  function roomFloor(title) {
    return roomInfo(title).floor;
  }
  function floorLabel(floor, wing) {
    if (floor === null) return "其他房间";
    return wing ? wing + " 座 " + floor + " 楼" : floor + " 楼";
  }
  function washerLocation() {
    const room = validSchoolAccount(activeSchoolAccount) && getRoom();
    if (!room) return null;
    return {
      area: field(room.areaName),
      building: field(room.buildName),
      floor: Number.isSafeInteger(room.floor) && room.floor > 0 ? room.floor : roomFloor(field(room.roomName)),
    };
  }
  function floors(state) {
    state.step = "floor";
    state.floor = null;
    const groups = new Map();
    for (const room of state.rooms) {
      const {floor, wing} = roomInfo(room.title);
      const key = (wing || "") + "|" + (floor === null ? "x" : floor);
      if (!groups.has(key)) groups.set(key, {floor, wing, rooms: []});
      groups.get(key).rooms.push(room);
    }
    state.floors = [...groups.values()]
      .sort((a, b) => ((a.wing || "").localeCompare(b.wing || "")) || ((a.floor ?? Infinity) - (b.floor ?? Infinity)))
      .map((group, index) => {
        const label = floorLabel(group.floor, group.wing);
        group.rooms.sort((a, b) => String(a.title).localeCompare(String(b.title), "zh-Hans-CN", {numeric: true}));
        return {index, floor: group.floor, wing: group.wing, rooms: group.rooms, label, title: label + " · " + group.rooms.length + " 间"};
      });
    show(state, "选择楼层", "<p>"+esc(state.area.title+" · "+state.build.title)+"</p>" +
      (state.floors.length ? '<div class="dorm-options">'+opts(state.floors,"floor")+"</div>" : "<p>该楼栋暂无房间。</p>"),
      btn("上一步","power-back-build"));
  }
  function roomRows(state, value = "") {
    const q = value.trim().normalize("NFKC").toLowerCase();
    const matches = (state.floor?.rooms || []).filter(row => row.title.normalize("NFKC").toLowerCase().includes(q));
    if (!matches.length) return "<p>没有匹配的房间。</p>";
    return '<p>找到 '+matches.length+' 间' + (matches.length > 24 ? "，继续输入房号缩小范围" : "") +
      '</p><div class="dorm-options">'+opts(matches.slice(0,24),"room")+"</div>";
  }
  function roomsOnFloor(state, floor) {
    state.step = "room";
    state.floor = floor;
    show(state, "选择房间", "<p>"+esc(state.area.title+" · "+state.build.title+" · "+floor.label)+'</p><label for="dorm-room-search">按房号搜索</label>'
      + '<input id="dorm-room-search" class="dorm-search" type="search" placeholder="输入房号，例如 512" inputmode="numeric" autocomplete="off" maxlength="32">'
      + '<div id="dorm-room-results" aria-live="polite">'+roomRows(state)+"</div>", btn("上一步","power-back-floor"));
  }
  function direct(mode, params = {}) {
    return new Promise((resolve, reject) => {
      const previous = window.powerResult;
      const id = "dorm-" + Date.now() + "-" + Math.floor(Math.random() * 1e6);
      let done = false;
      const finish = (data, problem) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.powerResult = previous;
        const result = parse(data);
        const issue = parse(problem);
        const issueCode = result?.code || issue?.code || (typeof problem === "string" ? problem : "");
        if (problem || result?.error || !result || (issueCode && issueCode !== "ok")) {
          reject(error(["login_required", "room_missing", "upstream", "busy"].includes(issueCode) ? issueCode : "upstream"));
        } else resolve(result);
      };
      const timer = setTimeout(() => finish(null, "upstream"), 95000);
      window.powerResult = (rid, data, problem) => { if (rid === id) finish(data, problem); };
      try { window.CampusAccount.powerQuery(id, mode, JSON.stringify(params), activeSchoolAccount || ""); }
      catch { finish(null, "upstream"); }
    });
  }

  async function selectBuilding(state, build) {
    state.step = "loading-rooms";
    state.build = build;
    show(state, "选择楼层", "<p>正在读取房间…</p>");
    const localRooms = window.POWER_DORMS?.rooms?.[state.area.id + ":" + build.id];
    if (Array.isArray(localRooms) && localRooms.length) {
      state.rooms = localRooms.map((row,index) => ({index,id:field(row.roomId),title:field(row.title)}))
        .filter(row => row.id && row.title);
      floors(state);
      return;
    }
    try {
      const data = await direct("rooms", {areaId:state.area.id,buildId:build.id,compCode:build.compCode});
      if (!alive(state)) return;
      if (!Array.isArray(data.rooms)) throw error("upstream");
      state.rooms = data.rooms.slice(0,1500).map((row,index) => ({index,id:field(row?.roomId),title:field(row?.title)}))
        .filter(row => row.id && row.title);
      floors(state);
    } catch (issue) { pickFailed(state, issue.code); }
  }
  async function pick() {
    const local = window.POWER_DORMS;
    const hasLocal = !!(local && Array.isArray(local.areas) && local.areas.length);
    if (current || otherBusy() || !powerSupported() || (!schoolLinked() && !hasLocal)) return;
    const state = wizard = {step:"loading-areas"};
    code = "";
    show(state, "选择宿舍", "<p>正在读取校区和楼栋…</p>");
    if (hasLocal) {
      state.areas = local.areas.map((row,index) => ({index,id:field(row.id),title:field(row.name)}))
        .filter(row => row.id && row.title);
      state.buildings = (local.buildings || []).map((row,index) => ({index,id:field(row.buildId),
        areaId:field(row.areaId),compCode:field(row.compCode),title:field(row.title)}))
        .filter(row => row.id && row.areaId && row.title);
      if (!state.areas.length) pickFailed(state,"upstream");
      else campuses(state);
      return;
    }
    try {
      const data = await request("areas");
      if (!alive(state)) return;
      if (!Array.isArray(data.areas) || !Array.isArray(data.buildings)) throw error("upstream");
      state.areas = data.areas.map((row,index) => ({index,id:field(row?.id),title:field(row?.name)}))
        .filter(row => row.id && row.title);
      state.buildings = data.buildings.map((row,index) => ({index,id:field(row?.buildId),areaId:field(row?.areaId),
        compCode:field(row?.compCode),title:field(row?.title)})).filter(row => row.id && row.areaId && row.title);
      if (!state.areas.length) throw error("upstream");
      campuses(state);
    } catch (issue) { pickFailed(state,issue.code); }
  }
  function pickFailed(state, issue) {
    if (!alive(state)) return;
    wizard = null;
    closeSheet();
    setCode(issue || "upstream");
    render();
  }
  function action(action) {
    if (action === "power-detail") { got("power"); return; }
    if (action === "power-toggle-log") { toggleFold("log"); return; }
    if (action === "power-toggle-top") { toggleFold("top"); return; }
    if (action === "power-clear") {
      openSheet("清除查询记录", "只删除本机保存的查询历史，不影响电费余额和宿舍设置。",
        btn("确认清除", "power-clear-confirm"));
      return;
    }
    if (action === "power-clear-confirm") {
      try { localStorage.removeItem(historyKey); } catch {}
      closeSheet();
      notice("已清除本机记录");
      render();
      return;
    }
    if (action === "power-pick") { void pick(); return; }
    if (action === "power-read") { void refresh(); return; }
    if (action === "power-login") {
      if (otherBusy()) return;
      openSchoolLogin("", activeSchoolAccount || "");
      return;
    }
    const state = wizard;
    if (!state || !alive(state) || current) return;
    if (action === "power-back-area") { campuses(state); return; }
    if (action === "power-back-build") { buildings(state); return; }
    if (action === "power-back-floor") { floors(state); return; }
    const match = action.match(/^power-(area|build|floor|room)-(\d+)$/);
    if (!match || state.step !== match[1]) return;
    const index = +match[2];
    if (state.step === "area") {
      const area = state.areas.find(row => row.index === index);
      if (area) { state.area = area; buildings(state); }
    } else if (state.step === "build") {
      const build = state.buildings.find(row => row.index === index && row.areaId === state.area.id);
      if (build) void selectBuilding(state,build);
    } else if (state.step === "floor") {
      const floor = state.floors.find(row => row.index === index);
      if (floor) roomsOnFloor(state,floor);
    } else {
      const room = state.floor?.rooms.find(row => row.index === index);
      const localRooms = window.POWER_DORMS?.rooms?.[state.area.id + ":" + state.build.id];
      if (!room || (!schoolLinked() && !Array.isArray(localRooms))) return;
      try {
        localStorage.removeItem(readingKey);
        localStorage.setItem(roomKey, JSON.stringify({areaId:state.area.id,areaName:state.area.title,buildId:state.build.id,
          buildName:state.build.title,compCode:state.build.compCode,roomId:room.id,roomName:room.title,floor:state.floor.floor,
          savedAt:Date.now()}));
      } catch { notice("无法保存宿舍，请重试"); return; }
      wizard = null;
      closeSheet();
      void refresh();
    }
  }
  function search(input) {
    if (!wizard || wizard.step !== "room" || !alive(wizard)) return;
    const result = $("dorm-room-results");
    if (result) result.innerHTML = roomRows(wizard,input.value);
  }
  return {card, page, action, search, clear, refresh, washerLocation, hasRoom:() => !!getRoom(), canRefresh:() => !!getRoom() && powerSupported() && schoolLinked(), closePicker:() => { wizard = null; },
    connected:() => { if (code === "login_required") code = ""; }};
})();

function todayHomeworkCard(all) {
  const linked = learningConnected && !!homework;
  const heading = '<div class="today-card-head"><h2>' + icon("tasks") + '学习通待办</h2>' +
    (linked ? '<span class="today-count">' + all.length + '</span>' : '') + '</div>';
  const nearest = [...all].sort((a,b) => Number(b.hot) - Number(a.hot) ||
    (a.endAt ?? Infinity) - (b.endAt ?? Infinity)).slice(0,2);
  const body = !linked ? '<p class="today-mini-empty">登录后查看作业</p>' :
    nearest.length ? '<div class="today-mini-tasks">' + nearest.map(t =>
      '<button class="today-mini-task" data-act="task-' + t.id + '"><strong>' + esc(t.title) +
      '</strong><small class="' + (t.hot ? 'urgent' : '') + '">' + esc(t.hot ? "今天截止" : t.due) +
      '</small></button>').join("") + '</div>' : '<p class="today-mini-empty">暂无待办</p>';
  const footer = !learningConnected ? btn("登录学习通", "sync") : btn("查看全部 " + icon("arrow"), "go-tasks");
  return '<section class="card today-square-card" data-card="homework" aria-label="学习通待办">' + heading + body +
    '<div class="today-mini-footer">' + footer + '</div></section>';
}
const library = (() => {
  const sorts = [["relevance", "相关度"], ["publishYear", "出版年"], ["title", "题名"]];
  const searchCacheKey = "nynu-library-search-v1";
  const state = {q: "", page: 1, rows: 10, location: null, years: 0, sort: "relevance",
    items: [], total: 0, loading: false, error: "", done: false};

  function saveSearchCache() {
    try {
      localStorage.setItem(searchCacheKey, JSON.stringify({
        at: Date.now(), q: state.q, sort: state.sort, years: state.years,
        location: state.location, total: state.total, items: state.items.slice(0, 30)
      }));
    } catch {}
  }

  function restoreSearchCache() {
    if (state.items.length) return;
    try {
      const raw = JSON.parse(localStorage.getItem(searchCacheKey) || "null");
      if (!raw || !Array.isArray(raw.items) || !raw.items.length) return;
      Object.assign(state, {
        q: raw.q || "", sort: raw.sort || "relevance", years: raw.years || 0,
        location: raw.location || null, total: raw.total || raw.items.length,
        items: raw.items, done: true, loading: false, error: ""
      });
    } catch {}
  }

  let serial = 0, locations = null, revision = 0, next = null, fetching = false, moreError = false, frame = 0;
  const pending = new Map();
  let warmImages = [];
  let detail = null;
  const holdingsPageSize = 50;
  const supported = () => nativeApp && typeof window.CampusAccount?.libraryCall === "function";
  const sortLabel = () => (sorts.find(([id]) => id === state.sort) || sorts[0])[1];

  window.libraryResult = (id, data, error) => {
    const job = pending.get(id);
    if (!job) return;
    pending.delete(id); clearTimeout(job.timer);
    if (error || !data) job.reject(new Error(error || "查询失败"));
    else job.resolve(data);
  };
  function call(op, params) {
    if (!supported()) return Promise.reject(new Error("需要更新应用"));
    return new Promise((resolve, reject) => {
      const id = "lib-" + Date.now() + "-" + (++serial);
      const timer = setTimeout(() => window.libraryResult(id, null, "请求超时，请重试"), 20000);
      pending.set(id, {resolve, reject, timer});
      try { window.CampusAccount.libraryCall(id, op, JSON.stringify(params)); }
      catch { window.libraryResult(id, null, "查询失败"); }
    });
  }

  function requestBody(page) {
    const year = Number(zhDate().slice(0, 4));
    return {
      docCode: [null], litCode: [], searchFieldContent: state.q, searchField: "keyWord", matchMode: "2",
      resourceType: [], subject: [], discode1: [], publisher: [],
      locationId: state.location ? [state.location.code] : [],
      collectionName: [], author: [], langCode: [], countryCode: [],
      publishBegin: state.years ? year - state.years : null, publishEnd: null,
      coreInclude: [], ddType: [], verifyStatus: [], group: [],
      sortField: state.sort, sortClause: null, page, rows: state.rows, onlyOnShelf: null,
      campusId: [], curLocationId: [], eCollectionIds: [], kindNo: [], libCode: [],
      neweCollectionIds: [], searchItems: null, newCoreInclude: [], customSub: [], customSub0: [], indexSearch: 1,
    };
  }

  // 封面是另一支批量接口，失败就不显示，不影响检索结果。
  async function loadCovers(list) {
    const need = list.filter(item => item && !item.coverTried);
    if (!need.length) return;
    need.forEach(item => { item.coverTried = true; });
    try {
      const reply = await call("covers", {items: need.map(item =>
        ({title: item.title, isbn: item.isbn, recordId: item.recordId}))});
      const map = reply.data || {};
      for (const item of need) {
        const hit = map[String(item.recordId)];
        if (hit && hit.duxiuImageUrl) item.image = String(hit.duxiuImageUrl);
      }
    } catch (e) { /* 没有封面也能用 */ }
  }

  function readPage(reply) {
    const data = reply.data || {};
    return {list: Array.isArray(data.searchResult) ? data.searchResult : [], total: Number(data.numFound) || 0};
  }
  function isEnd(list) {
    return list.length < state.rows || (state.total > 0 && state.items.length >= state.total);
  }
  async function search() {
    const q = ($("lib-q")?.value ?? state.q).trim();
    if (!q) { notice("请输入书名、作者或 ISBN"); return; }
    const token = ++revision;
    next = null; fetching = moreError = false; warmImages = [];
    Object.assign(state, {q, page: 1, items: [], done: false, total: 0, loading: true, error: ""});
    if (tab === "library") render();
    try {
      const page = readPage(await call("search", requestBody(1)));
      if (token !== revision) return;
      state.total = page.total; state.items = page.list; state.done = isEnd(page.list);
      state.loading = false;
      saveSearchCache();
      if (tab === "library") render();
      void prepareCovers(page.list, 0, token);
      queueMore();
    } catch (e) {
      if (token !== revision) return;
      state.error = e.message || "查询失败"; state.loading = false;
      if (tab === "library") render();
    }
  }

  async function prepareCovers(list, first, token) {
    await loadCovers(list);
    if (revision === token && tab === "libraryDetail" && list.includes(detail?.item) && detail.item.image) {
      const cover = $("lib-book-cover");
      if (cover && !cover.querySelector("img")) cover.insertAdjacentHTML("beforeend", coverMarkup(detail.item));
    }
    if (revision !== token || tab !== "library") return;
    if (first >= state.items.length) {
      if (next?.list !== list) return;
      warmImages = list.slice(0, 4).filter(item => item.image).map(item => {
        const image = new Image(); image.decoding = "async"; image.src = item.image; return image;
      });
      return;
    }
    list.forEach((item, index) => {
      if (state.items[first + index] !== item || !item.image) return;
      const row = document.querySelector("[data-act=\"lib-open-" + (first + index) + "\"] .lib-cover-empty");
      if (row) row.outerHTML = coverMarkup(item);
    });
  }

  function bibliography(item) {
    const rows = [];
    const isbn = Array.isArray(item.isbns) && item.isbns.length ? item.isbns.join(" / ") : item.isbn;
    if (isbn) rows.push(["ISBN", isbn]);
    if (Array.isArray(item.chiClassNo) && item.chiClassNo.length) rows.push(["中图分类", item.chiClassNo.join("、")]);
    if (item.subjectWord) rows.push(["主题", item.subjectWord]);
    if (item.price) rows.push(["定价", item.price + " 元"]);
    if (item.pagesNum || item.bookPage) rows.push(["页数", item.pagesNum || item.bookPage]);
    const list = rows.map(([key, value]) =>
      "<dt>" + esc(key) + "</dt><dd>" + esc(value) + "</dd>").join("");
    return list ? '<section class="card lib-fold">' +
      foldTrigger("书目资料", "bibliography", detail.bibliographyOpen) +
      foldBody("bibliography", '<dl class="lib-detail">' + list + '</dl>', detail.bibliographyOpen) +
      '</section>' : "";
  }

  function foldTrigger(label, key, open) {
    return '<button type="button" class="lib-fold-trigger" data-act="lib-toggle-' + key +
      '" aria-expanded="' + open + '" aria-controls="lib-fold-' + key + '"><span>' + label + '</span>' +
      icon("arrow") + '</button>';
  }

  function foldBody(key, content, open) {
    return '<div id="lib-fold-' + key + '" class="lib-fold-body' + (open ? ' expanded"' : '" inert aria-hidden="true"') +
      '><div class="lib-fold-content">' + content + '</div></div>';
  }

  function toggleBookFold(key) {
    const body = $("lib-fold-" + key);
    const trigger = document.querySelector('[data-act="lib-toggle-' + key + '"]');
    if (!body || !trigger) return;
    const open = trigger.getAttribute("aria-expanded") !== "true";
    if (key === "abstract") {
      const height = body.getBoundingClientRect().height;
      detail.abstractMotion?.cancel();
      detail.abstractOpen = open;
      body.classList.toggle("expanded", open);
      trigger.setAttribute("aria-expanded", String(open));
      trigger.firstElementChild.textContent = open ? "收起全文" : "展开全文";
      if (!swipeMotion.matches && body.animate) {
        detail.abstractMotion = body.animate(
          [{maxHeight: height + "px"}, {maxHeight: body.getBoundingClientRect().height + "px"}],
          {duration: 225, easing: "cubic-bezier(.22,.7,.34,1)"}
        );
      }
      return;
    }
    if (key === "bibliography") detail.bibliographyOpen = open;
    else {
      const groupKey = detail.groups[Number(key.slice("holdings-".length))].key;
      if (open) detail.expandedHoldings.add(groupKey);
      else detail.expandedHoldings.delete(groupKey);
    }
    setDisclosureExpanded(trigger, body, open);
  }

  function copyStatus(value) {
    const text = String(value || "").trim();
    if (/^(在架|可借|在架可借)$/.test(text)) return {kind: "available", label: "在架可借"};
    if (/^(已?借出|已外借)(?:$|\s|[-－（(：:])/.test(text)) {
      const due = text.match(/应还日期\s*[:：]?\s*(\d{4}-\d{2}-\d{2})(?!\d)/)?.[1];
      return {kind: "loaned", label: "已借出", note: due ? "应还日期 " + due : text === "已借出" || text === "借出" ? "" : text};
    }
    return {kind: "other", label: text || "状态待确认"};
  }

  function groupHoldings(rows) {
    const groups = new Map();
    for (const row of rows) {
      const location = String(row.locationName || row.curLocationName || "").trim();
      const call = Array.isArray(row.callNo) ? row.callNo[0] : row.callNo;
      const callNo = String(call || "").trim();
      const key = JSON.stringify([location, callNo]);
      if (!groups.has(key)) groups.set(key, {key, location, callNo, copies: [], available: 0, loaned: 0});
      const group = groups.get(key);
      const status = copyStatus(row.processType);
      group.copies.push(status);
      group.available += Number(status.kind === "available");
      group.loaned += Number(status.kind === "loaned");
    }
    return [...groups.values()].sort((a, b) => Number(b.available > 0) - Number(a.available > 0));
  }

  function holdingGroup(group, index) {
    const {location, callNo, copies, available, loaned} = group;
    const count = copies.length;
    const rest = count - available - loaned;
    const statuses = [
      available ? '<span class="lib-stock-pill lib-stock-available">在架可借 ' + available + " 册</span>" : "",
      loaned ? '<span class="lib-stock-pill">已借出 ' + loaned + " 册</span>" : "",
      rest ? '<span class="lib-stock-pill">其他状态 ' + rest + " 册</span>" : ""
    ].join("");
    const copyButton = typeof window.CampusAccount?.copyLibraryCallNumber === "function"
      ? btn("复制", "lib-copy-" + index, "tinybtn lib-copy") : "";
    const foldKey = "holdings-" + index;
    const open = detail.expandedHoldings.has(group.key);
    return '<li class="lib-holding-group"><h3>' + esc(location || "馆藏地未提供") + '</h3>' +
      (callNo ? '<div class="lib-shelfmark"><span>索书号 <strong>' + esc(callNo) + '</strong></span>' + copyButton + '</div>' : "") +
      '<div class="lib-stock">' + statuses + '</div>' +
      foldTrigger("查看 " + count + " 册借阅状态", foldKey, open) +
      foldBody(foldKey, '<ul class="lib-copy-list">' + copies.map(status => '<li><span>' + esc(status.label) + '</span>' +
        (status.note ? '<span class="lib-meta">' + esc(status.note) + '</span>' : "") + '</li>').join("") +
      '</ul>', open) + '</li>';
  }

  function holdingsMarkup() {
    const {groups, rows, total, loading, error} = detail;
    const available = groups.reduce((sum, group) => sum + group.available, 0);
    const loaned = groups.reduce((sum, group) => sum + group.loaned, 0);
    let summary = total == null ? "" : "共 " + total + " 册";
    if (total > 0 && loaned === total) summary += " · 全部借出";
    else if (total > 0 && available + loaned === total) summary += " · 在架可借 " + available + " 册";
    else if (available) summary += " · 已查到 " + available + " 册在架";
    return '<div class="lib-holdings-head"><h2 id="lib-holdings-title">馆藏信息</h2>' +
      (summary ? '<span class="lib-meta">' + esc(summary) + '</span>' : "") + '</div>' +
      (groups.length ? '<ul class="lib-holdings">' + groups.map(holdingGroup).join("") + '</ul>' : "") +
      (loading ? '<p class="lib-holdings-message" role="status">正在读取馆藏…</p>' :
        error ? '<p class="lib-holdings-message" role="alert">' + esc(error) + '</p>' + btn("重试", "lib-load-holdings") :
        total > rows.length ? btn("加载更多馆藏", "lib-load-holdings") :
        !groups.length ? '<p class="lib-holdings-message">没有查到纸本馆藏。</p>' : "");
  }

  function detailPage() {
    const item = detail.item;
    const fullTitle = item.title || "未命名";
    const edition = fullTitle.match(/^(.+?)[.．。\s]+(第\s*[0-9一二三四五六七八九十]+\s*版)$/);
    const subtitle = [edition?.[2], item.author].filter(Boolean).join(" · ");
    const publication = [item.publisher, item.publishYear].filter(Boolean).join(" · ");
    const abstract = String(item.adstract || "").trim();
    return '<div class="lib-book-toolbar">' + btn("‹ 返回检索", "lib-back-detail") +
      '<span>图书详情</span></div>' +
      '<section class="card lib-book-head" aria-labelledby="lib-book-title"><div id="lib-book-cover" aria-hidden="true">' +
      icon("book") + (item.image ? coverMarkup(item) : "") + '</div>' +
      '<div class="lib-book-heading"><h1 id="lib-book-title" tabindex="-1">' + esc(edition?.[1] || fullTitle) + '</h1>' +
      (subtitle ? '<p>' + esc(subtitle) + '</p>' : "") +
      (publication ? '<p class="lib-meta">' + esc(publication) + '</p>' : "") + '</div></section>' +
      '<section id="lib-book-holdings" class="card lib-book-holdings" aria-labelledby="lib-holdings-title">' +
      holdingsMarkup() + '</section>' +
      (abstract ? '<section class="card lib-book-summary"><h2>内容简介</h2>' +
        '<p id="lib-fold-abstract" class="lib-abstract' + (detail.abstractOpen ? ' expanded' : '') + '">' +
        esc(abstract) + '</p>' + foldTrigger(detail.abstractOpen ? "收起全文" : "展开全文", "abstract", detail.abstractOpen) +
        '</section>' : "") + bibliography(item);
  }

  function openItems(index) {
    const item = state.items[index];
    if (!item || tab !== "library") return;
    detail = {item, index, query: $("lib-q").value, scrollY: window.scrollY,
      page: 0, rows: [], groups: [], total: null, loading: true, error: "", expandedHoldings: new Set(),
      bibliographyOpen: false, abstractOpen: false, abstractMotion: null};
    got("libraryDetail", false);
    $("lib-book-title")?.focus({preventScroll: true});
    void loadHoldings(detail);
  }

  function updateHoldings() {
    const section = $("lib-book-holdings");
    if (!section) return;
    section.innerHTML = holdingsMarkup();
  }

  async function loadHoldings(book) {
    try {
      const reply = await call("items", {page: book.page + 1, rows: holdingsPageSize,
        entrance: null, recordId: String(book.item.recordId), isUnify: true});
      if (book !== detail) return;
      const data = reply.data;
      if (!Array.isArray(data?.list)) throw new Error("馆藏数据读取失败");
      const total = Number(data.totalCount);
      if (!data.list.length && (book.page || total > 0)) throw new Error("馆藏数据未返回，请重试");
      book.rows.push(...data.list.filter(Boolean));
      book.groups = groupHoldings(book.rows);
      book.total = Math.max(book.rows.length, Number.isFinite(total) ? total : 0);
      book.page++;
    } catch (e) {
      book.error = e.message || "馆藏数据读取失败";
    } finally {
      book.loading = false;
      if (tab === "libraryDetail" && book === detail) updateHoldings();
    }
  }

  function backFromDetail() {
    const {index, query, scrollY} = detail;
    got("library", false);
    $("lib-q").value = query;
    window.scrollTo(0, scrollY);
    document.querySelector('[data-act="lib-open-' + index + '"]')?.focus({preventScroll: true});
  }

  function coverMarkup(item) {
    return item.image
        ? '<img class="lib-cover" src="' + esc(item.image) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
        : '<span class="lib-cover lib-cover-empty" aria-hidden="true"></span>';
  }

  function resultRow(item, index) {
      const callNo = Array.isArray(item.callNo) ? item.callNo[0] : item.callNo;
      const total = Number(item.physicalCount) || 0;
      const shelf = item.onShelfCountI == null ? null : Number(item.onShelfCountI);
      const cover = coverMarkup(item);
      return '<li><button type="button" class="lib-item" data-act="lib-open-' + index + '">' +
        '<span class="lib-body">' +
        "<strong>" + esc(item.title || "未命名") + "</strong>" +
        '<span class="lib-meta">' + esc([item.author, item.publisher, item.publishYear].filter(Boolean).join(" · ")) + "</span>" +
        (callNo ? '<span class="lib-meta lib-callno">索书号 ' + esc(callNo) + "</span>" : "") +
        '<span class="lib-stock"><span class="lib-stock-pill">馆藏 <b>' + total + '</b> 本</span>' +
        '<span class="lib-stock-pill' + (shelf > 0 ? " lib-stock-available" : "") +
        '">可借 <b>' + (Number.isFinite(shelf) ? shelf : "—") + '</b>' +
        (Number.isFinite(shelf) ? " 本" : "") + "</span></span>" +
        "</span>" + cover + "</button></li>";
  }

  function page() {
    const back = btn("‹ 返回今天", "go-home", "tinybtn academic-back");
    if (!nativeApp) return back + title("图书馆", "此功能仅在安卓应用内可用");
    if (!supported()) return back + title("图书馆", "需要更新应用");
    // 进入页面先显示上次检索缓存，联网检索由「检索」按钮触发。
    restoreSearchCache();
    const rows = state.items.map(resultRow).join("");
    let body;
    if (state.loading && !state.items.length) body = '<div class="card empty">正在检索…</div>';
    else if (state.error) body = '<div class="card empty" role="alert">' + esc(state.error) + "</div>";
    else if (!state.q) body = '<div class="card empty">输入书名、作者或 ISBN，就能查到馆藏册数和摆放位置。</div>';
    else if (!state.items.length) body = '<div class="card empty">没有找到相关图书。</div>';
    else body = '<ul class="lib-results">' + rows + '</ul><p id="lib-more" class="foot" role="status">' + moreText() + "</p>";
    return '<div class="lib-page-actions">' + back + btn("我的图书馆", "go-library-personal") + "</div>" +
      title("图书馆", state.total ? "共 " + state.total + " 条" : "馆藏检索") +
      '<form class="lib-search" data-lib-search>' +
      '<input id="lib-q" type="search" placeholder="书名 / 作者 / ISBN" value="' + esc(state.q) + '" autocomplete="off">' +
      '<button type="submit" class="tinybtn">检索</button></form>' +
      '<div class="filters lib-filters">' +
      '<button aria-pressed="' + !!state.location + '" data-act="lib-location">' +
      (state.location ? esc(state.location.name) : "馆藏地：全部") + "</button>" +
      '<button aria-pressed="' + (state.years > 0) + '" data-act="lib-year">' +
      (state.years ? "近 " + state.years + " 年" : "出版年：全部") + "</button>" +
      '<button aria-pressed="false" data-act="lib-sort">排序：' + esc(sortLabel()) + "</button>" +
      "</div>" + body;
  }

  async function showLocations() {
    if (!locations) {
      openSheet("选择馆藏地", '<p class="foot">正在读取馆藏地…</p>');
      try {
        const reply = await call("dict", {});
        const rows = Array.isArray(reply.locations) ? reply.locations : [];
        locations = rows.map(row => ({code: String(row.code), name: String(row.name)}))
          .filter(row => row.code && row.name);
      } catch (e) {
        openSheet("选择馆藏地", '<p class="foot">' + esc(e.message || "读取失败") + "</p>");
        return;
      }
    }
    const rows = locations.map((row, index) =>
      '<button class="setting-row" data-act="lib-loc-' + index + '">' +
      '<span class="profile-row-text"><strong>' + esc(row.name) + "</strong></span></button>").join("");
    openSheet("选择馆藏地", '<div class="lib-loc-list">' +
      '<button class="setting-row" data-act="lib-loc-none">' +
      '<span class="profile-row-text"><strong>全部馆藏地</strong></span></button>' + rows + "</div>");
  }

  function action(name) {
    if (tab === "libraryDetail") {
      const fold = name.match(/^lib-toggle-(abstract|bibliography|holdings-\d+)$/);
      if (fold) { toggleBookFold(fold[1]); return; }
      if (name === "lib-back-detail") backFromDetail();
      if (name === "lib-load-holdings" && !detail.loading) {
        detail.loading = true;
        detail.error = "";
        updateHoldings();
        void loadHoldings(detail);
      }
      const copy = name.match(/^lib-copy-(\d+)$/);
      if (copy) {
        const callNo = detail.groups[Number(copy[1])]?.callNo;
        if (callNo) window.CampusAccount?.copyLibraryCallNumber?.(callNo);
      }
      return;
    }
    if (name === "lib-retry-more") { moreError = false; updateMore(); queueMore(); return; }
    if (name === "lib-location") { void showLocations(); return; }
    if (name === "lib-loc-none") {
      state.location = null;
      closeSheet();
      render();
      if (state.q) void search();
      return;
    }
    const picked = name.match(/^lib-loc-(\d+)$/);
    if (picked && locations) {
      const row = locations[Number(picked[1])];
      if (!row) return;
      state.location = row;
      closeSheet();
      render();
      if (state.q) void search();
      return;
    }
    if (name === "lib-year") {
      state.years = state.years === 0 ? 5 : state.years === 5 ? 10 : 0;
      if (state.q) void search(); else render();
      return;
    }
    if (name === "lib-sort") {
      const index = sorts.findIndex(([id]) => id === state.sort);
      state.sort = sorts[(index + 1) % sorts.length][0];
      if (state.q) void search(); else render();
      return;
    }
    const match = name.match(/^lib-open-(\d+)$/);
    if (match) void openItems(Number(match[1]));
  }

  function moreText() {
    if (state.done) return "已全部显示";
    if (moreError) return "下一页加载失败 " + btn("重试", "lib-retry-more");
    return fetching && !next ? "正在准备更多结果…" : "上滑看更多";
  }
  function updateMore() {
    const footer = $("lib-more");
    if (footer) footer.innerHTML = moreText();
  }
  function queueMore() {
    if (tab !== "library" || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; maybeLoadMore(); });
  }
  function appendNext(listNode) {
    const page = next, first = state.items.length;
    next = null; warmImages = []; state.page = page.number;
    state.items.push(...page.list); state.done = isEnd(page.list);
    listNode.insertAdjacentHTML("beforeend", page.list.map((item, i) => resultRow(item, first + i)).join(""));
    updateMore(); queueMore();
  }
  async function prefetch() {
    const token = revision, number = state.page + 1, first = state.items.length;
    fetching = true; updateMore();
    try {
      const page = readPage(await call("search", requestBody(number)));
      if (token !== revision) return;
      next = {number, list: page.list};
      void prepareCovers(page.list, first, token);
    } catch {
      if (token === revision) moreError = true;
    } finally {
      if (token === revision) { fetching = false; updateMore(); queueMore(); }
    }
  }
  function maybeLoadMore() {
    if (tab !== "library" || state.loading || state.done || !state.items.length || state.error || moreError) return;
    const list = document.querySelector(".lib-results");
    if (!list) return;
    const distance = list.getBoundingClientRect().bottom - window.innerHeight;
    if (next && distance <= window.innerHeight * .75) appendNext(list);
    else if (!next && !fetching && distance <= window.innerHeight * 2) void prefetch();
  }
  window.addEventListener("scroll", queueMore, {passive:true});
  window.addEventListener("resize", queueMore);

  return {page, detailPage, action, search, queueMore, backFromDetail, clearDetail: () => { detail = null; }};
})();

let libraryPersonalFromHome = false;
const libraryPersonal = (() => {
  let result = null, active = null, serial = 0, message = "";
  let renewJob = null, preview = null;
  const selected = new Set(), outcomes = new Map();
  const renewSupported = () => nativeApp && typeof window.CampusAccount?.libraryPersonalRenew === "function";
  const loanId = row => typeof row?.id === "string" && row.id && row.id.length <= 128 ? row.id : "";
  const eligible = row => renewSupported() && row?.renewable === true && loanId(row) && !outcomes.has(loanId(row));
  const available = () => (result?.value.current || []).filter(eligible);
  const rowText = value => esc(typeof value === "string" ? value : "");
  const supported = () => nativeApp && typeof window.CampusAccount?.libraryPersonalSync === "function";
  const clear = () => {
    if (active) active.discard = true;
    result = null; message = ""; preview = null; selected.clear(); outcomes.clear();
  };

  // Future native contract: one read-only snapshot per explicit request; no account credentials cross this bridge.
  // Current loans: { id, renewable, title, dueDate }; only explicit renewable=true enables controls.
  // Native renew returns { results: [{ id, status, dueDate }] }; status is confirmed, failed, or unknown.
  // Only confirmed means the official service verified success, never a mere HTTP success.
  window.libraryPersonalResult = (id, value, error) => {
    if (!active || active.id !== id) return;
    const discard = active.discard;
    clearTimeout(active.timer); active = null;
    if (!discard) {
      if (error === "cancelled") message = "";
      else if (typeof error === "string") message = error;
      else if (error || !value || typeof value.profile !== "object" || !value.profile ||
          !Array.isArray(value.current) || !Array.isArray(value.history)) message = "同步未完成，请稍后重试。";
      else { result = { value, at: Date.now() }; message = ""; selected.clear(); preview = null; outcomes.clear(); }
    }
    if (tab === "home" || tab === "libraryPersonal") render();
  };
  function sync() {
    if (!["home", "libraryPersonal"].includes(tab) || !supported() || active || renewJob) return;
    const id = "library-personal-" + Date.now() + "-" + (++serial);
    const timer = setTimeout(() => window.libraryPersonalResult(id, null, true), 180000);
    active = { id, timer }; message = ""; render();
    try { window.CampusAccount.libraryPersonalSync(id); }
    catch { window.libraryPersonalResult(id, null, true); }
  }
  function toggle(index) {
    if (active || renewJob) return;
    const row = result?.value.current[index];
    if (!eligible(row)) return;
    const id = loanId(row);
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    render();
  }
  function toggleAll() {
    if (active || renewJob) return;
    const rows = available();
    if (rows.length && rows.every(row => selected.has(loanId(row)))) selected.clear();
    else rows.forEach(row => selected.add(loanId(row)));
    render();
  }
  function previewRenew() {
    if (active || renewJob) return;
    const rows = available().filter(row => selected.has(loanId(row)));
    const ids = [...new Set(rows.map(loanId))];
    if (!ids.length) return;
    preview = {ids, snapshot: result};
    openSheet("确认续借", '<p>向学校提交以下 ' + ids.length + ' 本图书的续借申请：</p><ul class="lib-personal-list">' +
      rows.map(row => "<li><strong>" + (rowText(row.title) || "未命名") + "</strong><small>当前到期：" +
        (rowText(row.dueDate) || "未提供") + "</small></li>").join("") + "</ul>",
      btn("确认续借", "confirm-library-renew", "tinybtn"));
  }
  function confirmRenew() {
    const draft = preview; preview = null;
    if (!draft || draft.snapshot !== result || tab !== "libraryPersonal" || !$("dialog")?.open || active || renewJob || !renewSupported()) return;
    const allowed = new Set(available().map(loanId));
    if (draft.ids.some(id => !allowed.has(id))) return;
    const id = "library-renew-" + Date.now() + "-" + (++serial);
    renewJob = {id, ids: draft.ids, snapshot: result, timer: setTimeout(() => window.libraryPersonalRenewResult(id, null), 60000)};
    closeSheet(); render();
    try { window.CampusAccount.libraryPersonalRenew(id, JSON.stringify(draft.ids)); }
    catch { window.libraryPersonalRenewResult(id, null); }
  }
  window.libraryPersonalRenewResult = (id, value) => {
    if (renewJob?.id !== id) return;
    const job = renewJob; renewJob = null; clearTimeout(job.timer);
    if (job.snapshot === result) {
      const rows = Array.isArray(value?.results) ? value.results : [];
      for (const loan of job.ids) {
        const matches = rows.filter(row => row?.id === loan);
        const one = matches.length === 1 ? matches[0] : null;
        const status = one?.status === "confirmed" || one?.status === "failed" ? one.status : "unknown";
        outcomes.set(loan, {status, dueDate:status === "confirmed" && typeof one?.dueDate === "string" ? one.dueDate : ""});
      }
      selected.clear();
    }
    if (tab === "home" || tab === "libraryPersonal") render();
  };
  function todaySummary() {
    const loading = Boolean(active || renewJob);
    if (!result) {
      const text = loading ? "正在同步在借图书…" : message ? "刷新失败，点此查看" :
        supported() ? "刷新查看在借与到期日" : "查询馆藏和位置";
      const content = message
        ? '<button type="button" class="today-mini-empty today-library-summary" data-act="go-library-personal">' + esc(text) + '</button>'
        : '<p class="today-mini-empty">' + esc(text) + '</p>';
      return {content, loading, refreshable:supported()};
    }
    const {current, currentTotal} = result.value;
    const count = Math.max(Number(currentTotal) || 0, current.length);
    const loans = current.map(row => {
      const due = outcomes.get(loanId(row))?.dueDate || row.dueDate || "";
      const parts = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:\D|$)/.exec(due);
      const date = parts ? [parts[1], parts[2].padStart(2, "0"), parts[3].padStart(2, "0")].join("-") : "";
      return {title: row.title, date};
    }).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    const nearest = loans[0];
    const countLabel = count ? "在借 " + count + " 本" : "暂无在借图书";
    const note = message ? "刷新失败 · 上次借阅" : loading ? "正在刷新…" : "";
    return {loading, refreshable:supported(), content:
      '<button type="button" class="today-summary today-library-summary" data-act="go-library-personal">' +
      '<strong>' + countLabel + '</strong>' +
      (nearest ? '<span class="today-summary-name" title="' + esc(nearest.title) + '">' + esc(nearest.title) + '</span>' +
        '<small>' + (nearest.date ? "到期 " + nearest.date : "到期时间未提供") + '</small>' : '') +
      (note ? '<small>' + note + '</small>' : '') + '</button>'};
  }
  function currentLoans(rows) {
    if (!rows.length) return '<p class="foot">暂无在借图书</p>';
    const canSelect = available();
    const allSelected = canSelect.length && canSelect.every(row => selected.has(loanId(row)));
    const blocked = !!(active || renewJob);
    const controls = !renewSupported() ? '<p class="foot">续借服务尚未接通。</p>' :
      '<div class="lib-renew-actions"><button type="button" class="tinybtn" data-act="toggle-library-renew-all"' +
      (blocked || !canSelect.length ? " disabled" : "") + ">" + (allSelected ? "取消全选" : "全选可续借") + "</button>" +
      '<button type="button" class="tinybtn" data-act="preview-library-renew"' + (blocked || !selected.size ? " disabled" : "") +
      ">" + (renewJob ? "正在确认…" : "续借所选（" + selected.size + "）") + "</button></div>";
    return controls + '<ul class="lib-personal-list">' + rows.map((row, i) => {
      const id = loanId(row), outcome = outcomes.get(id);
      const label = outcome?.status === "confirmed" ? (outcome.dueDate ? "续借成功" : "续借成功，新日期请手动同步") :
        outcome?.status === "failed" ? "续借失败，请手动同步后查看" :
        outcome ? "尚未确认，请先手动同步，不要重复提交" : "";
      const copy = '<span class="lib-renew-copy"><strong>' + (rowText(row?.title) || "未命名") + "</strong><small>" +
        (outcome?.status === "confirmed" && outcome.dueDate ? "新到期：" : "到期：") +
        (rowText(outcome?.dueDate || row?.dueDate) || "未提供") + "</small>" +
        (label ? '<small role="status">' + label + "</small>" : "") + "</span>";
      return "<li>" + (eligible(row) ? '<button type="button" class="lib-renew-row" data-act="pick-library-renew-' + i +
        '" aria-pressed="' + selected.has(id) + '"' + (blocked ? " disabled" : "") + ">" + copy +
        '<span class="lib-renew-mark" aria-hidden="true">' + (selected.has(id) ? "已选" : "选择") + "</span></button>" : copy) + "</li>";
    }).join("") + "</ul>";
  }
  function page() {
    const info = active ? "正在同步…" : message || (!supported() ? "当前版本无法同步借阅记录。" : "");
    const books = (rows, detailKey, label) => rows.length ? '<ul class="lib-personal-list">' + rows.map(row =>
      "<li><strong>" + (rowText(row?.title) || "未命名") + "</strong><small>" + label + rowText(row?.[detailKey]) + "</small></li>"
    ).join("") + "</ul>" : '<p class="foot">暂无记录</p>';
    const value = result?.value;
    const fromHome = libraryPersonalFromHome;
    const last = result ? new Date(result.at) : null;
    const stamp = last ? '<div class="lib-personal-stamp"><span>上次同步</span><time datetime="' +
      last.toISOString() + '">' + esc(last.toLocaleString("zh-CN", {timeZone:"Asia/Shanghai", hour12:false})) +
      '</time></div>' : '<small class="lib-personal-stamp">尚未同步</small>';
    const controls = '<div class="lib-personal-sync">' + stamp +
      refreshButton("刷新图书馆借阅", "sync-library-personal", {loading:!!active, disabled:!supported() || !!(active || renewJob)}) +
      '</div>';
    const truncated = value && (value.currentTotal > value.current.length || value.historyTotal > value.history.length);
    return btn(fromHome ? "‹ 返回今天" : "‹ 返回图书检索", fromHome ? "go-home" : "go-library", "tinybtn academic-back") +
      title("我的图书馆", "", controls) +
      (info ? '<p class="foot lib-personal-status" role="status">' + esc(info) + '</p>' : '') +
      (truncated ? '<p class="foot lib-personal-status">每类显示最近同步的前 20 条记录。</p>' : '') +
      (value ? '<section class="card lib-personal-card"><h2>当前在借</h2>' + currentLoans(value.current) + "</section>" +
        '<section class="card lib-personal-card"><h2>借阅历史</h2>' + books(value.history,"returnedDate","归还：") + "</section>" : "");
  }
  return { page, sync, clear, toggle, toggleAll, previewRenew, confirmRenew, todaySummary };
})();

function waterEntry() {
  if (!nativeApp || typeof window.CampusAccount?.ilifeCall !== "function") return "";
  const refresh = refreshButton("刷新喝水账单", "refresh-today-water", {loading:water.todayRefreshing()});
  return todayUtilityCard("喝水", "drop", water.todaySummary(), "go-water", "去接水", refresh, "water");
}

function ujingEntry() {
  if (!nativeApp) return "";
  const {content, refreshable, loading} = ujing.todaySummary();
  const refresh = refreshable ? refreshButton("刷新收藏洗衣机状态", "refresh-today-washers", {loading}) : "";
  return todayUtilityCard("洗衣", "washer", content, "go-ujing", "去洗衣", refresh, "ujing");
}

function dryerEntry() {
  if (!nativeApp || typeof window.CampusAccount?.openAlipay !== "function") return "";
  return todayUtilityCard("吹风机", "scan", '<p class="today-mini-empty">用支付宝扫一扫</p>',
    "dryer-scan", "扫一扫", "", "dryer");
}

function openDryerScanner() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.setAttribute("capture", "environment");
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) decodeDryerQr(file);
  });
  input.click();
}

function decodeDryerQr(file) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    URL.revokeObjectURL(url);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const text = window.jsQR?.(pixels.data, pixels.width, pixels.height)?.data?.trim();
      if (!text) { notice("没有识别出吹风机二维码，请靠近一点重拍"); return; }
      let target;
      try { target = new URL(text); } catch { notice("这不是吹风机二维码"); return; }
      if (!target.hostname.endsWith("qiekj.com") || target.pathname !== "/skip") {
        notice("这不是吹风机二维码");
        return;
      }
      const scheme = "alipays://platformapi/startapp?saId=10000007&qrcode=" +
        encodeURIComponent(text);
      if (!window.CampusAccount.openAlipay(scheme)) {
        notice("无法打开支付宝，请确认已安装");
        return;
      }
      notice("正在打开支付宝…");
    } catch {
      notice("二维码识别失败，请重新拍照");
    }
  };
  image.onerror = () => { URL.revokeObjectURL(url); notice("图片读取失败"); };
  image.src = url;
}

function refreshButton(label, action, {loading = false, disabled = loading, text = "", style = "tinybtn"} = {}) {
  return '<button type="button" class="' + style + ' refresh-button' + (text ? "" : " refresh-icon") +
    '" data-act="' + action + '" aria-label="' + esc(loading ? label + "，正在读取" : label) + '" title="' + esc(label) +
    '"' + (disabled || loading ? ' disabled' : '') + (loading ? ' aria-busy="true"' : '') +
    '>' + icon("refresh") + (text ? '<span>' + esc(text) + '</span>' : '') + '</button>';
}

function todayUtilityCard(label, glyph, content, action, link, control = "", cardId = "") {
  return '<section class="card today-square-card"' + (cardId ? ' data-card="' + esc(cardId) + '"' : "") +
    ' aria-label="' + esc(label) + '">' +
    '<div class="today-card-head"><h2>' + icon(glyph) + esc(label) + '</h2>' + control + '</div>' + content +
    '<div class="today-mini-footer">' + btn(esc(link) + " " + icon("arrow"), action) + '</div></section>';
}

window.nynuUtilityCard = todayUtilityCard;

function libraryEntry() {
  if (!nativeApp || typeof window.CampusAccount?.libraryCall !== "function") return "";
  const {content, loading, refreshable} = libraryPersonal.todaySummary();
  const refresh = refreshable ? refreshButton("刷新我的图书馆", "sync-library-personal", {loading}) : "";
  return todayUtilityCard("图书馆", "book", content, "go-library", "检索图书", refresh, "library");
}

const trajectory = (() => {
  let rows = [];
  let loadedAccount, savedAt = 0, pending = null, issue = "", serial = 0;
  const dayFolds = new Map();
  const supported = () => nativeApp && typeof window.CampusAccount?.syncTrajectory === "function";
  const timePattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const cacheKey = account => "nynu-trajectory-v2:" + account.toLowerCase();
  const oldCacheKey = account => "nynu-trajectory-v1:" + account.toLowerCase();
  const eventKey = row => row.time + "\n" + row.place;
  function clean(records) {
    if (!Array.isArray(records)) return [];
    const seen = new Set();
    return records.filter(record => {
      if (typeof record?.time !== "string" || !timePattern.test(record.time) ||
          typeof record.place !== "string" || !record.place.trim() || record.place.length > 120) return false;
      if (record.direction !== undefined && record.direction !== "" &&
          record.direction !== "in" && record.direction !== "out") return false;
      if (record.gate !== undefined && (typeof record.gate !== "string" || record.gate.length > 40)) return false;
      const key = eventKey(record) + "\n" + (record.direction || "") + "\n" + (record.gate || "");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => b.time.localeCompare(a.time)).slice(0, 500);
  }
  const label = row => (row.direction === "in" ? "进 " : row.direction === "out" ? "出 " : "") +
    (row.place || "") + (row.gate ? " · " + row.gate : "");
  function loadCache() {
    const account = validSchoolAccount(activeSchoolAccount) ? activeSchoolAccount : null;
    if (account === loadedAccount) return;
    loadedAccount = account;
    const cached = account ? readAcademicCache(cacheKey(account)) || readAcademicCache(oldCacheKey(account)) : null;
    rows = clean(cached?.rows);
    savedAt = Number.isSafeInteger(cached?.at) && cached.at > 0 && cached.at <= Date.now() ? cached.at : 0;
  }
  window.trajectoryResult = (id, raw, error) => {
    if (pending?.id !== id) return;
    const {account, timer} = pending;
    pending = null;
    clearTimeout(timer);
    if (account !== activeSchoolAccount) return;
    let incoming = null;
    if (!error && typeof raw === "string" && raw.length <= 120000) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = clean(parsed);
          if (!parsed.length || valid.length) incoming = valid;
        }
      } catch {}
    }
    if (incoming) {
      const combined = [...incoming, ...rows];
      const detailed = new Set(combined.filter(row => row.direction || row.gate).map(eventKey));
      rows = clean(combined.filter(row => row.direction || row.gate || !detailed.has(eventKey(row))));
      savedAt = Date.now();
      try {
        localStorage.setItem(cacheKey(account), JSON.stringify({at:savedAt, rows}));
        localStorage.removeItem(oldCacheKey(account));
      } catch { issue = "已读取，暂时无法保存到本机"; }
    } else issue = error || "暂时未能读取轨迹，请重试";
    if (tab === "home" || tab === "trajectory") render();
  };
  function card() {
    if (!supported()) return "";
    loadCache();
    const content = rows.length ? '<div class="today-summary today-trajectory">' + rows.slice(0, 2).map(row =>
      '<div><strong title="' + esc(label(row)) + '">' + esc(label(row)) +
      '</strong><small>' + esc(row.time.slice(5, 16)) + '</small></div>').join("") + '</div>' :
      '<p class="today-mini-empty">' + (savedAt ? "暂无轨迹记录" : "查看校园地点和时间") + '</p>';
    const refresh = refreshButton("刷新行为轨迹", "trajectory-read",
      {loading:!!pending, style:"tinybtn today-refresh"});
    return todayUtilityCard("行为轨迹", "pin", content, "go-trajectory", "查看轨迹", refresh, "trajectory");
  }
  function page() {
    loadCache();
    const byDate = new Map();
    for (const row of rows) {
      const day = row.time.slice(0, 10);
      if (!byDate.has(day)) byDate.set(day, []);
      byDate.get(day).push(row);
    }
    const list = [...byDate].map(([day, events], index) => {
      const open = dayFolds.get(day) ?? index === 0;
      return '<section class="card dorm-fold trajectory-day"><h2>' +
        '<button type="button" class="dorm-fold-head" data-act="trajectory-toggle-' + esc(day) +
        '" aria-expanded="' + open + '" aria-controls="trajectory-day-' + esc(day) + '">' +
        '<strong>' + esc(day) + '</strong><span class="dorm-tag">' + events.length + ' 条</span>' +
        '<span class="dorm-chevron">' + icon("arrow") + '</span></button></h2>' +
        '<div id="trajectory-day-' + esc(day) + '" class="dorm-fold-body' + (open ? " expanded" : "") + '"' +
        (open ? "" : ' inert aria-hidden="true"') + '><div class="dorm-fold-inner"><ol class="trajectory-events">' +
        events.map(row => '<li><time datetime="' + esc(row.time.replace(" ", "T")) + '">' +
          esc(row.time.slice(11)) + '</time><strong>' + esc(label(row)) + '</strong></li>').join("") +
        '</ol></div></div></section>';
    }).join("");
    const last = savedAt ? new Date(savedAt) : null;
    const timestamp = last ? new Intl.DateTimeFormat("sv-SE", {
      timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"
    }).format(last) : "";
    const lastSync = last ? '<div class="trajectory-last-sync"><span>上次同步</span><time datetime="' +
      last.toISOString() + '">' + esc(timestamp) + '</time></div>' : "";
    const status = pending ? "正在读取轨迹…" : issue || (savedAt ? rows.length ? "" : "暂无轨迹记录" : "尚未读取轨迹");
    const refresh = refreshButton(rows.length ? "刷新行为轨迹" : "读取行为轨迹", "trajectory-read", {loading:!!pending});
    const controls = '<div class="trajectory-heading-actions">' + lastSync + refresh + '</div>';
    const sync = status ? '<p class="foot trajectory-status" role="status">' + esc(status) + '</p>' : "";
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("行为轨迹", "学校门户记录", controls) + sync + list;
  }
  function open() {
    if (!supported() || pending) return;
    const account = activeSchoolAccount;
    if (!validSchoolAccount(account)) { openSchoolLogin(); return; }
    loadCache();
    const id = "trajectory-" + Date.now() + "-" + (++serial);
    const timer = setTimeout(() => {
      window.CampusAccount?.cancelTrajectorySync?.(id);
      window.trajectoryResult(id, null, "读取轨迹超时，请重试");
    }, 48000);
    pending = {id, account, timer};
    issue = "";
    render();
    try { window.CampusAccount.syncTrajectory(id, account); }
    catch { window.trajectoryResult(id, null, "无法开始读取轨迹，请重试"); }
  }
  function toggle(day) {
    const body = $("trajectory-day-" + day);
    const button = body?.previousElementSibling?.querySelector("button");
    if (!button) return;
    const expanded = button.getAttribute("aria-expanded") !== "true";
    dayFolds.set(day, expanded);
    setFoldExpanded(button, body, expanded);
  }
  function clear() {
    if (pending) {
      clearTimeout(pending.timer);
      window.CampusAccount?.cancelTrajectorySync?.(pending.id);
      pending = null;
    }
    loadedAccount = undefined;
    rows = [];
    savedAt = 0;
    issue = "";
    dayFolds.clear();
  }
  function forget(account) {
    localStorage.removeItem(cacheKey(account));
    localStorage.removeItem(oldCacheKey(account));
  }
  return {card, page, open, toggle, clear, forget};
})();

const curriculum = (() => {
  let selected = 0, issue = "";
  const key = account => "nynu-curriculum-v1:" + account;
  const cached = () => validSchoolAccount(activeSchoolAccount) ? readAcademicCache(key(activeSchoolAccount)) : null;
  const semesters = ["大一", "大二", "大三", "大四"].flatMap((year, offset) =>
    [{label:year + "上", offset, half:1}, {label:year + "下", offset, half:2}]);
  function accept(result) {
    const {schoolAccount, curriculum: data} = result || {};
    if (schoolAccount !== activeSchoolAccount || !Number.isInteger(data?.year) || !data.major ||
        !Array.isArray(data.courses) || !data.courses.length || !Array.isArray(data.senior)) {
      throw new Error("培养方案未返回完整结果，请重试");
    }
    localStorage.setItem(key(schoolAccount), JSON.stringify(data));
  }
  function card() {
    if (!nativeApp) return "";
    const data = cached();
    const content = data ? '<div class="today-summary"><strong title="' + esc(data.major) + '">' +
      esc(data.major) + '</strong><small>' + data.year + ' 级 · 四年课程</small></div>' :
      '<p class="today-mini-empty">查看大学四年课程</p>';
    return todayUtilityCard("培养规划", "book", content, "go-curriculum", "查看规划", "", "curriculum");
  }
  function semesterCard(data) {
    const {label, offset, half} = semesters[selected];
    const year = data.year + offset;
    const own = data.courses.filter(row => row.term === year + "-" + half);
    const reference = (data.reference?.length ? data.reference : data.senior || [])
      .filter(row => row.term === (data.seniorYear + offset) + "-" + half);
    const courses = new Map((own.length ? own : reference).map(row => [row.code, row]));
    const source = own.length ? year + "–" + (year + 1) + " 学年 · 本人培养方案" :
      reference.length ? data.seniorYear + " 级同专业参考 · 本校教务培养方案" : "";
    const content = courses.size ? '<ul class="lib-personal-list curriculum-courses">' + [...courses.values()].map(row =>
      '<li><strong>' + esc(row.name) + '</strong><small>' +
      [row.credits ? row.credits + " 学分" : "", row.category, row.method].filter(Boolean).map(esc).join(" · ") +
      '</small></li>').join("") + '</ul>' : '<p class="foot">教务暂未返回这个学期的课程</p>';
    return '<section class="card curriculum-semester"><h2>' + label + '</h2>' +
      (source ? '<p class="foot">' + esc(source) + '</p>' : "") + content + '</section>';
  }
  function page() {
    const data = cached();
    const pending = connection === "curriculum";
    const refresh = refreshButton(data ? "刷新培养规划" : "检索培养规划", "curriculum-refresh",
      {loading:pending, text:data ? "" : "检索"});
    const header = btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("培养规划", data ? esc(data.year + " 级 · " + data.major) : "学校教务平台", '<div class="curriculum-refresh">' + refresh + '</div>');
    const status = pending ? "正在检索教务培养方案…" : issue;
    const statusLine = status ? '<p class="foot" role="status">' + esc(status) + '</p>' : "";
    if (!data) return header + statusLine + (status ? "" : '<div class="card"><p>使用校园账号读取本人主修的培养方案。</p></div>');
    const tabs = '<div class="curriculum-tabs" role="group" aria-label="选择培养规划学期" data-option-group="curriculum-semester">' +
      '<span class="option-pill" aria-hidden="true" hidden></span>' +
      semesters.map(({label}, index) => '<button type="button" class="tinybtn" data-act="curriculum-term-' + index +
        '" aria-pressed="' + (index === selected) + '">' + label + '</button>').join("") + '</div>';
    const note = data.practiceIssue ? '<p class="foot">' + esc(data.practiceIssue) + '</p>' : "";
    return header + tabs + statusLine + note + semesterCard(data);
  }
  function refresh() {
    if (connection) { notice("其他数据正在同步，请稍后检索"); return; }
    if (!validSchoolAccount(activeSchoolAccount)) { openSchoolLogin(); return; }
    issue = "";
    void runAccount("curriculum",null,true);
  }
  function pick(index) {
    if (index === selected) return;
    const restoreFocus = document.activeElement?.dataset.act === "curriculum-term-" + index;
    selected = index;
    render();
    if (restoreFocus) document.querySelector('.curriculum-tabs [aria-pressed="true"]')?.focus({preventScroll:true});
  }
  return {card,page,accept,refresh,reset:() => { selected = 0; issue = ""; },
    missing:() => !cached(), pick, fail:message => { issue = message; },
    forget:account => localStorage.removeItem(key(account))};
})();

const HOME_CARD_ORDER_KEY = "nynu-home-card-order-v1";
const HOME_CARD_DEFAULT = ["power", "homework", "water", "ujing", "library", "grades", "trajectory", "curriculum", "classroom"];

function homeCardOrder() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(HOME_CARD_ORDER_KEY) || "[]"); } catch {}
  const order = Array.isArray(saved) ? saved.filter(id => typeof id === "string") : [];
  return [...new Set([...order, ...HOME_CARD_DEFAULT])];
}

function orderHomeCards(cards) {
  const available = new Map(cards.filter(card => card.html).map(card => [card.id, card]));
  const ordered = homeCardOrder().map(id => available.get(id)).filter(Boolean);
  const seen = new Set(ordered.map(card => card.id));
  return ordered.concat(cards.filter(card => card.html && !seen.has(card.id)));
}

function saveHomeCardOrder(list) {
  try {
    localStorage.setItem(HOME_CARD_ORDER_KEY, JSON.stringify(
      [...list.querySelectorAll("[data-card]")].map(card => card.dataset.card)));
  } catch {}
}

function home() {
  const today = zhDate();
  const w = usePersonal ? activePersonalWeek() : 0;
  const minutes = clockMinutes();
  const plan = todayLessonPlan(today,w,minutes);
  const tasks = activeTasks();
  const due = tasks.filter(t => t.hot).length;
  const hours = Math.floor(minutes / 60);
  const greeting = hours < 11 ? "早上好" : hours < 14 ? "中午好" : hours < 18 ? "下午好" : "晚上好";
  const stats = [
    [plan.available ? plan.rows.length : "—", "今日课程", "go-grid"],
    [homework ? tasks.length : "—", "待做作业", "go-tasks"],
    [homework ? due : "—", "今天截止", "due-today"],
  ];
  return title(greeting + "，南师同学") +
    (nativeApp && !validSchoolAccount(activeSchoolAccount) ? btn("登录校园账号", "school-login", "tinybtn academic-back") : "") +
    '<div class="metrics">' +
    stats.map(([n,label,action]) => '<button data-act="' + action +
      '"><b>' + n + '</b><span>' + label + '</span></button>').join("") + '</div>' +
    todayCoursesCard(plan,w) +
    '<div class="today-sidecards">' + orderHomeCards([
      {id: "power", html: dormPower.card()},
      {id: "homework", html: todayHomeworkCard(tasks)},
      {id: "water", html: waterEntry()},
      {id: "ujing", html: ujingEntry()},
      {id: "dryer", html: dryerEntry()},
      {id: "ac", html: window.acCard ? window.acCard() : ""},
      {id: "library", html: libraryEntry()},
      {id: "grades", html: todayUtilityCard("成绩查询", "chart", '<p class="today-mini-empty">本学期和历史成绩</p>',
        "grades", "查看成绩", "", "grades")},
      {id: "trajectory", html: trajectory.card()},
      {id: "curriculum", html: curriculum.card()},
      {id: "classroom", html: classrooms.card()},
    ]).map(card => card.html).join("") + '</div>';
}
function timetableDate(day, selectedWeek = week) {
  const reference = usePersonal
    ? zhDate(new Date(personal.importDate))
    : "2026-11-30";
  const start = (usePersonal && personal.startOfTerm) || termStart(reference);
  return start ? dateInWeek(start, selectedWeek, day) : null;
}

let selectedColumn = null;
let timetableDay = zhDate();
function selectCurrentTimetableWeek() {
  week = usePersonal ? activePersonalWeek() : semesterWeek(zhDate()) || 1;
  timetableDay = zhDate();
  selectedColumn = null;
}
let dailyView = false;
let taskFilter = "all";
function canFlip(direction, fromWeek = week) {
  return usePersonal && personal.version === 2 && personal.covered.includes(fromWeek + direction);
}
const scheduleDisplayDefaults = {text:100, radius:14};
const scheduleDisplayLimits = {text:[80,125], radius:[0,26]};
function scheduleDisplayValue(key, value) {
  const [low, high] = scheduleDisplayLimits[key];
  return Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : scheduleDisplayDefaults[key];
}
let scheduleDisplay = {...scheduleDisplayDefaults};
try {
  const data = JSON.parse(localStorage.getItem("nynu-schedule-display"));
  if (data) for (const key of Object.keys(scheduleDisplay)) scheduleDisplay[key] = scheduleDisplayValue(key, data[key]);
} catch {}
function applyScheduleDisplay() {
  const style = document.documentElement.style;
  style.setProperty("--schedule-text", scheduleDisplay.text / 100);
  style.setProperty("--schedule-radius", scheduleDisplay.radius + "px");
}
function saveScheduleDisplay() {
  try { localStorage.setItem("nynu-schedule-display", JSON.stringify(scheduleDisplay)); } catch {}
}
function showScheduleSettings() {
  const slider = (key, label, unit) => {
    const [min, max] = scheduleDisplayLimits[key];
    const id = "schedule-" + key, value = scheduleDisplay[key];
    return '<div class="font-setting"><div><label for="' + id + '">' + label +
      '</label><output id="' + id + '-value" for="' + id + '">' + value + unit +
      '</output></div><input type="range" data-schedule-display="' + key + '" id="' + id +
      '" min="' + min + '" max="' + max + '" value="' + value + '" aria-valuetext="' + value + unit + '"></div>';
  };
  openSheet("课表设置", '<div class="schedule-appearance"><p class="subtitle">只调整课表格子，不影响其他页面。</p>' +
    slider("text", "课表字号", "%") + slider("radius", "卡片圆角", " px") +
    '<div class="lesson c1 schedule-preview" aria-hidden="true"><strong>示例课程</strong><small>教学楼 101</small></div></div>',
    btn("恢复默认", "schedule-display-reset") + btn("学期信息", "calendar"));
}
applyScheduleDisplay();
function timetableExamEntry() {
  return '<button type="button" class="tinybtn tt-exam-entry" data-act="exams" aria-label="本学期考试课" title="本学期考试课">考试课</button>';
}

function schedule() {
  if (!usePersonal) return title("课表", "", timetableExamEntry()) + '<div class="empty data-empty"><p>暂无课表</p></div>';
  const currentTerm = termStart(zhDate());
  const cachedTerm = personal.startOfTerm || termStart(zhDate(new Date(personal.importDate)));
  if (currentTerm && currentTerm !== cachedTerm) {
    return title("课表", "", timetableExamEntry()) + '<div class="empty data-empty"><p>本机没有本学期课表</p></div>';
  }
  const grid = scheduleGrid(week, selectedColumn);
  return `<section class="timetable">${scheduleToolbar(week, grid.date)}
    ${swipeViewport(grid.html, false, " tt-week-viewport")}</section>`;
}
function scheduleGrid(targetWeek, targetColumn) {
  const items = listFor(targetWeek);
  const days = [1, 2, 3, 4, 5, 6, 7].filter(
    (day) => day < 6 || items.some((c) => c[0] === day),
  );
  const today = zhDate();
  const current = days.find((day) => timetableDate(day, targetWeek) === today);
  const selected = days.includes(targetColumn)
    ? targetColumn
    : current || 1;
  const bodyDays = dailyView ? [selected] : days;
  const date = timetableDate(selected, targetWeek);
  const weekday = (day) => "周" + "一二三四五六日"[day - 1];
  const slots = usePersonal ? personal.slots : schoolSlots;
  const lastSlot = Math.max(
    Math.min(8, slots.length),
    ...items.map((c) => c[1] + c[2] - 1),
  );
  const headers = days
    .map((day) => {
      const iso = timetableDate(day, targetWeek);
      const isToday = day === current;
      const dayText = isToday && !dailyView ? "今天" : weekday(day);
      return `<button class="dayhead${isToday && !dailyView ? " tt-today-head" : ""}" aria-label="${iso || ""} ${weekday(day)}${isToday ? "，今天" : ""}"${isToday ? ' aria-current="date"' : ""} aria-pressed="${day === selected}" data-act="day-${day}">
      <span>${dayText}</span><b>${iso ? Number(iso.slice(-2)) : "·"}</b></button>`;
    })
    .join("");
  const axis = Array.from({ length: lastSlot }, (_, i) => {
    const slot = i + 1;
    const range = date ? periodRange(slot, 1, date, slots) : null;
    const [start, end] = range ? [range.start, range.end] : slots[i].split("–");
    return `<div class="time-axis" style="grid-row:${slot};grid-column:1"><b>${slot}</b><small>${range && !range.exact ? "连节<br>" : ""}${start}<br>${end}</small></div>`;
  }).join("");
  const lanes = new Map();
  items.forEach((c, i) => {
    if (!bodyDays.includes(c[0])) return;
    const key = [c[0], c[1], c[2]].join("-");
    if (!lanes.has(key)) lanes.set(key, []);
    lanes.get(key).push(i);
  });
  const cards = [...lanes.values()]
    .map((indices) => {
      const index = indices.find((i) => weekBadge(items[i])) ?? indices[0],
        c = items[index];
      const badge = weekBadge(c);
      const assessment = c[9] ? courseAssessment(c[3], c[9].code) : null;
      const type = lessonAssessmentType(assessment);
      const assessmentLabel = {exam: "考试", review: "考查", unknown: "考核待确认"}[type];
      const action =
        indices.length > 1
          ? "choices-" + indices.join(",")
          : "detail-" + targetWeek + "-" + index;
      const place = c[4] ? `<small>${esc(c[4])}</small>` : "";
      const pos = `grid-column:${bodyDays.indexOf(c[0]) + 2};grid-row:${c[1]} / span ${c[2]}`;
      return `<button class="lesson ${c[9] ? "lesson-" + (type === "exam" ? "exam" : "review") : "c" + c[5]} ${c[2] === 1 ? "single" : ""}" style="${pos}" data-act="${action}" aria-label="${esc(c[3])}，${weekday(c[0])}，第 ${c[1]} 节${c[9] ? "，" + assessmentLabel : ""}">
      <strong>${esc(c[3])}</strong>${place}${badge ? '<em class="rule-chip">' + badge + "</em>" : ""}${indices.length > 1 ? '<small class="alternatives">' + indices.length + " 项排课 ›</small>" : ""}</button>`;
    })
    .join("");
  const todayLane = !dailyView && current
    ? `<div class="tt-today-lane" aria-hidden="true" style="grid-column:${bodyDays.indexOf(current) + 2};grid-row:1 / -1"></div>`
    : "";
  return {date, html:`<div class="tt-week${dailyView ? "" : " tt-week-overview"}" data-week-date="${date || ""}" style="--days:${days.length};--slots:${lastSlot}">
    <div class="tt-days"><span class="month-label">${date ? Number(date.slice(5, 7)) + "月" : "节次"}</span>${headers}</div>
    <div class="tt-scroll" tabindex="0" aria-label="课表"><div class="tt-body" style="--days:${bodyDays.length}">${todayLane}${axis}${cards}</div></div></div>`};
}
function scheduleCaption(targetWeek, date) {
  const covered = personal.version === 1 ? targetWeek === personal.week : personal.covered.includes(targetWeek);
  const source = !covered ? "本机没有本周课表"
    : personal.version === 1 ? "" : Math.min(...personal.covered) + "–" + Math.max(...personal.covered) + " 周";
  const start = date && termStart(date);
  const spring = start && Number(start.slice(5, 7)) < 8;
  const year = start ? Number(start.slice(0, 4)) - (spring ? 1 : 0) : null;
  return {
    heading:`<h1>第${targetWeek}周</h1>${year ? '<span class="academic-year">' + year + "–" + (year + 1) + "</span>" : ""}`,
    subtitle:`${[start ? (spring ? "第二学期" : "第一学期") : "", source].filter(Boolean).join(" · ")}`
  };
}
function scheduleToolbar(targetWeek, date) {
  const caption = scheduleCaption(targetWeek, date);
  return `<div class="tt-toolbar"><div class="weekctl" aria-live="polite">${caption.heading}</div>
    <p class="subtitle">${caption.subtitle}</p>
    <div class="tt-legend" aria-label="考核方式颜色"><span class="lesson-exam">考试</span><span class="lesson-review">考查</span></div>
    <div class="tt-actions">${timetableExamEntry()}<div class="switch-group" role="group" aria-label="课表视图" data-option-group="timetable-view">
    <span class="option-pill" aria-hidden="true" hidden></span><button aria-pressed="${dailyView}" data-act="view-day">日</button><button aria-pressed="${!dailyView}" data-act="view-week">周</button></div>
    <button class="tinybtn tt-more" data-act="schedule-tools" aria-label="课表选项">${icon("more")}</button>${btn("本周", "this-week")}</div></div>`;
}
function updateScheduleToolbar(track) {
  const schedule = track.closest(".timetable");
  const date = track.querySelector(".swipe-current .tt-week")?.dataset.weekDate;
  const caption = scheduleCaption(week, date);
  schedule.querySelector(".weekctl").innerHTML = caption.heading;
  schedule.querySelector(".subtitle").textContent = caption.subtitle;
}
function taskGroups(all) {
  return [
    ["all", "全部", all],
    ["today", "今天截止", all.filter((t) => t.hot)],
    ["later", homework ? "其余待办" : "稍后截止", all.filter((t) => !t.hot)],
  ];
}
function tasks() {
  const fullSearch = nativeApp && learningConnected && !connection;
  const fullButton = fullSearch ? '<button class="tinybtn task-full-search" ' +
    'data-act="sync-homework-full" title="逐门检查学习通未结束课程，课表漏课或名称不同时使用。">全量查找</button>' : "";
  const heading = title("待办", "学习通 · 本学期", fullButton);
  if (!homework || !learningConnected) return heading + syncEmpty("chaoxing");
  const all = activeTasks();
  const groups = taskGroups(all);
  return (
    heading + '<div class="assignment-tools">' +
    swipeFilters(groups.map(([id, label, items]) => [id, label + " " + items.length]), taskFilter, "filter-") +
    refreshButton("刷新作业", "sync", {loading:homeworkBusy, disabled:!!connection, style:"theme-switch"}) +
    "</div>" +
    swipeViewport(taskContent(taskFilter, all, groups), true)
  );
}
function taskContent(filter, all = activeTasks(), groups = taskGroups(all)) {
  const visible = groups.find((g) => g[0] === filter)[2];
  return (
    visible
      .map(
        (
          t,
        ) => `<button class="card row assignment" data-act="task-${t.id}"><span class="assignment-top"><b>${esc(t.course)}</b><span class="tag ${t.hot ? "red" : ""}">${esc(t.tag)}</span></span>
    <strong>${esc(t.title)}</strong><span class="assignment-bottom"><small>${esc(t.due)}</small><span>查看详情 ›</span></span></button>`,
      )
      .join("") +
    (visible.length
      ? ""
      : '<div class="card empty">' +
        (liveWork && !homework
          ? "登录后查看待做作业"
          : homework && (!personal || personal.startOfTerm !== termStart(zhDate())) && !all.length
            ? "暂无已确认属于本学期的待办"
            : "这个时间段没有待做作业") +
        "</div>")
  );
}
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
function profile() {
  const linked = validSchoolAccount(activeSchoolAccount);
  const schoolName = activeSchoolName();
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
      <div class="profile-identity"><h2>${esc(schoolName || (linked ? "姓名待同步" : "南阳师范学院"))}</h2>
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
        liveWork ? "退出本机学校与学习通会话" : "在电脑在线版或安卓中使用",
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
window.refreshSystemTheme = () => {
  if (themeMode === "system" && resolvedTheme() !== document.documentElement.dataset.theme) applyTheme();
};
themeMedia.addEventListener("change", window.refreshSystemTheme);
let lastHomeScroll = -Infinity;
let homeRenderTimer = 0;
window.addEventListener("scroll", () => {
  if (tab === "home") lastHomeScroll = performance.now();
}, {passive:true});

function render() {
  if (deferRenderDuringSwipe()) return;
  const main = $("main");
  const homeScrollQuiet = performance.now() - lastHomeScroll;
  if (tab === "home" && homeScrollQuiet < 160 && main.querySelector(".today-sidecards")) {
    clearTimeout(homeRenderTimer);
    homeRenderTimer = setTimeout(() => {
      if (tab === "home") render();
    }, Math.ceil(160 - homeScrollQuiet));
    return;
  }
  clearTimeout(homeRenderTimer);
  const homeScroll = tab === "home" && window.scrollY > 0 ? window.scrollY : 0;
  const homeAnchor = homeScroll ? [...main.querySelectorAll(".today-sidecards > [data-card]")]
    .find(card => card.getBoundingClientRect().bottom > 0) : null;
  const anchorTop = homeAnchor?.getBoundingClientRect().top;
  document.querySelector('meta[name="theme-color"]').content =
    document.documentElement.dataset.theme === "light" ? "#e7edf7" : "#2b3036";
  document.body.classList.toggle("schedule-page", tab === "grid");
  document.body.classList.toggle("school-login-screen", tab === "schoolLogin");
  document.body.classList.toggle("today-page", tab === "home");
  document.body.classList.toggle("ac-full-page", tab === "ac");
  const pages = { home, grid: schedule, tasks, profile, schoolLogin: schoolLoginPage, grades: gradesPage, exams: examsPage, water: water.page, ujing: ujing.page,
    power: dormPower.page, library: library.page, libraryDetail: library.detailPage, libraryPersonal: libraryPersonal.page,
    trajectory: trajectory.page, curriculum: curriculum.page, classroom: classrooms.page, cats: catsPage, ac: window.acPage };
  const dockTab = tab === "exams" ? "grid" : tab;
  const selectedTab = tabs.some(([name]) => name === dockTab) ? dockTab : "home";
  const content = pages[tab]();
  const pills = tab === "ujing" || tab === "grid" || tab === "curriculum" ? captureOptionPills(main) : null;
  // Keep the mounted remote during periodic home refreshes and theme updates.
  const mountedRemote = tab === "home" && main.querySelector('[data-card="ac"]');
  if (tab === "ac") {
    if (main.firstElementChild !== content) main.replaceChildren(content);
  } else if (mountedRemote) {
    const fragment = document.createElement("template");
    fragment.innerHTML = content;
    fragment.content.querySelector('[data-card="ac"]')?.replaceWith(mountedRemote);
    main.replaceChildren(fragment.content);
  } else main.innerHTML = content;
  if (homeScroll) {
    const replacement = homeAnchor && [...main.querySelectorAll(".today-sidecards > [data-card]")]
      .find(card => card.dataset.card === homeAnchor.dataset.card);
    const nextScroll = replacement ? window.scrollY + replacement.getBoundingClientRect().top - anchorTop : homeScroll;
    if (Math.abs(nextScroll - window.scrollY) > 1) window.scrollTo(0, nextScroll);
  }
  if (pills) placeOptionPills(main, pills);
  else if (tab === "home" || tab === "ac") placeOptionPills(main, new Map());
  if (tab === "library") library.queueMore();
  queueSwipePreparation();
  updateSyncClocks();
  updateDock(selectedTab);
}
function updateDock(selected) {
  const nav = $("nav");
  if (nav.dataset.currentTab === selected) return;
  if (!nav.firstElementChild) {
    nav.style.setProperty("--tab-count", tabs.length);
    nav.innerHTML = '<span class="dock-pill" aria-hidden="true"></span>' +
      tabs.map(([key, label]) => '<button class="navitem" data-act="go-' +
        key + '">' + icon(key) + label + '</button>').join("");
  }
  nav.dataset.currentTab = selected;
  nav.style.setProperty("--nav-index", tabs.findIndex(([key]) => key === selected));
  nav.querySelectorAll(".navitem").forEach(button => {
    const active = button.dataset.act === "go-" + selected;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}
let pageEntrance = null;
function animatePageEntry(name, {target, direction = 0} = {}) {
  pageEntrance?.cancel();
  pageEntrance = null;
  if (swipeMotion.matches) return;
  // Leave the paged timetable itself fully painted and ready for a drag.
  target ??= name === "grid" ? $("main").querySelector(".tt-toolbar") : $("main");
  if (!target?.animate) return;
  const offset = name === "grid" ? 2 : 5;
  const from = direction ? `translate3d(${direction * 18}px,0,0)` : `translate3d(0,${offset}px,0)`;
  pageEntrance = target.animate([
    {opacity:.86, transform:from},
    {opacity:1, transform:"translate3d(0,0,0)"}
  ], {duration:175, easing:"cubic-bezier(.22,.7,.34,1)"});
}
let sheetMotion = null, sheetView = "", sheetClosing = false;
function showSheetDialog(d, view) {
  if ($("required-update").open) return;
  const opening = !d.open;
  const switching = sheetView !== view || sheetClosing;
  if (opening || switching) {
    sheetMotion?.cancel();
    sheetMotion = null;
    sheetClosing = false;
    d.scrollTop = 0;
  }
  sheetView = view;
  if (opening) d.showModal();
  if ((!opening && !switching) || swipeMotion.matches || !d.animate) return;
  const target = opening ? d : $("sheet");
  sheetMotion = target.animate([
    {opacity:opening ? 0 : .72, transform:"translateY(" + (opening ? 14 : 5) + "px)"},
    {opacity:1, transform:"translateY(0)"}
  ], {duration:opening ? 210 : 160, easing:"cubic-bezier(.22,.7,.34,1)"});
}
function closeSheet() {
  const d = $("dialog");
  if (!d.open || sheetClosing) return;
  sheetMotion?.cancel();
  if (swipeMotion.matches || !d.animate) { d.close(); return; }
  sheetClosing = true;
  const animation = d.animate([
    {opacity:1, transform:"translateY(0)"},
    {opacity:0, transform:"translateY(10px)"}
  ], {duration:130, easing:"ease-in", fill:"forwards"});
  sheetMotion = animation;
  animation.onfinish = () => {
    if (sheetMotion !== animation) return;
    d.close();
    animation.cancel();
    sheetMotion = null;
    sheetClosing = false;
  };
}
function openSheet(label, body, actions = "", includeClose = true) {
  if ($("required-update").open) return;
  const d = $("dialog");
  $("sheet").innerHTML =
    '<span class="demo">' +
    (label === "冬夏作息"
      ? "学校校历"
      : label === "导入我的课表" || tab === "grid"
        ? "课表"
        : "南师一览") +
    "</span><h2>" +
    label +
    "</h2><div class=\"sheet-body\">" +
    body +
    '</div><div class="actions">' +
    actions +
    (includeClose ? btn("关闭", "close") : "") +
    "</div>";
  showSheetDialog(d, label);
}
window.nynuOpenSheet = openSheet;
function got(name, refreshOnArrival = true) {
  if (tab === "schoolLogin" && name !== tab &&
      (schoolLoginFlow.busy || (nativeApp && !window.campusPreviewTime && !validSchoolAccount(activeSchoolAccount)))) return;
  if (tab === "libraryDetail" && name !== tab) library.clearDetail();
  if (name !== "profile" && tab === "profile" && $("dialog").open &&
      ($("sheet").querySelector('[data-provider="account"]') ||
       ($("sheet").querySelector("#sync-log") && syncProgressProfileOnly(detailsKind)))) $("dialog").close();
  const changedPage = name !== tab;
  if (changedPage) {
    cancelPageSwipe();
    if (name !== "libraryDetail") trackUsage("module", name);
  }
  tab = name;
  if (name === "grid") {
    if (!changedPage) cancelPageSwipe();
    selectCurrentTimetableWeek();
  }
  if (name === "grid" || name === "exams") refreshRules();
  if (name === "water" && changedPage) water.init();
  if (name === "ujing" && changedPage) ujing.init();
  render();
  window.scrollTo(0, 0);
  if (changedPage) animatePageEntry(name);
  if (refreshOnArrival) queueMicrotask(refreshVisibleData);
}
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
      '<input name="rememberLearning" type="checkbox" role="switch"' + (saved & 5 ? " checked" : "") + '></label>' : "") +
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
function accountForm(kind, issue = "", savedAccount = "", full = false, catalog = false) {
  const remember = (kind === "account" ? schoolCredentialStatus() : learningCredentialStatus()) & 5;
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
  if (window.campusPreviewTime) {
    if (!quiet) openSheet("功能预览", "当前展示虚构数据。");
    return;
  }
  if (connection || loggingOut) {
    if (!quiet && connection && !syncProgressProfileOnly(connection)) notice(accountStatus, 0);
    return;
  }
  if (!nativeApp) {
    let ready = false;
    for (const origin of new Set([desktopOrigin, ...localOrigins])) {
      try {
        const health = await fetch(origin + "/health", {signal: AbortSignal.timeout(1800)});
        const data = await health.json();
        if (data.app !== "nynu-campus" || !(data.build >= 21) || !data.academicRecords ||
            (kind.endsWith("-cookie") && !data.sessionManagement)) continue;
        if (origin !== location.origin) {
          const entry = {account: "/#school-login", chaoxing:"/#learning-login",
            grades:"/#grades", "school-cookie":"/#school-cookie", "learning-cookie":"/#learning-cookie"};
          if (!quiet) location.assign(origin + entry[kind]);
          return;
        }
        ready = true;
        break;
      } catch {}
    }
    if (!ready) {
      if (!quiet) openSheet("无法登录", "此功能仅在安卓应用内可用。");
      return;
    }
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

function showSyncTimings() {
  const entries = Object.entries(syncHistory).filter(([, value]) => value && Number.isFinite(value.elapsed));
  if (!entries.length) {
    openSheet("同步耗时", '<p class="foot">还没有同步记录。</p>');
    return;
  }
  const rows = entries.sort((a, b) => Number(b[1].at) - Number(a[1].at)).map(([kind, value]) => {
    const phases = (value.phases || []).map(phase =>
      (syncStages[phase.id] || phase.id) + " " + Math.round(Number(phase.duration) || 0) + "ms").join(" · ");
    return '<li class="feedback-entry"><time>' + syncDate(Number(value.at) || Date.now()) + "</time>" +
      '<span class="feedback-kind">' + esc(providers[kind]?.label || kind) + "</span>" +
      '<p class="feedback-message">总计 ' + Math.round(Number(value.elapsed) || 0) + "ms" +
      (value.automatic ? " · 自动" : " · 手动") +
      (value.message ? " · " + esc(String(value.message).slice(0, 60)) : "") +
      "<small>" + esc(phases) + "</small></p></li>";
  }).join("");
  openSheet("同步耗时", '<ul class="feedback-list">' + rows + "</ul>");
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
    if (nativeApp && !window.campusPreviewTime && !validSchoolAccount(activeSchoolAccount)) openSchoolLogin();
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
      if (!window.CampusAccount?.enableCredentialRemember?.(school ? "school" : "learning")) {
        notice("无法开启密码保存，请重试");
      } else if (school && !(schoolCredentialStatus() & 1)) {
        openSchoolLogin("请再输入一次校园密码，登录成功后会加密保存。", activeSchoolAccount || "");
        return;
      }
    } else {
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
if (nativeApp && !window.campusPreviewTime && !validSchoolAccount(activeSchoolAccount)) {
  tab = "schoolLogin";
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

if (location.origin === desktopOrigin && location.hash === "#grades") {
  history.replaceState(null, "", "/");
  act("grades");
}
if (
  location.origin === desktopOrigin &&
  ["#school-login", "#exams-sync"].includes(location.hash)
) {
  history.replaceState(null, "", "/");
  got("profile");
  schoolLogin();
}
if (location.origin === desktopOrigin && location.hash === "#learning-login") {
  history.replaceState(null, "", "/");
  got("tasks");
  syncHomework();
}
if (location.origin === desktopOrigin && ["#school-cookie", "#learning-cookie"].includes(location.hash)) {
  const kind = location.hash.slice(1);
  history.replaceState(null, "", "/");
  got("profile");
  openAccount(kind);
}
window.accountRendererRecovered = kind => {
  const now = Date.now();
  for (const provider of Object.keys(providers)) lastSyncAttempt.set(provider, now);
  if (!Object.hasOwn(providers, kind)) return;
  beginSync(kind, false);
  finishSync("页面已中断，本次同步未完成，已保留已有数据");
  if (tab !== "profile") got("profile");
  else render();
};
const homeworkSweepIntervalMs = 6 * 60 * 60 * 1000;
const learningInboxIntervalMs = 5 * 60 * 1000;
const learningInboxAttemptKey = "nynu-learning-inbox-attempt-v1";
const learningInboxFailureKey = "nynu-learning-inbox-failures-v1";
const validInboxId = id => typeof id === "string" && /^[A-F0-9]{32}$/i.test(id);
function inboxScopeKey(prefix) {
  return prefix + ":" + (activeSchoolAccount || "") + ":" + (termStart(zhDate()) || "");
}
function inboxInterval() {
  const failures = Number(localStorage.getItem(inboxScopeKey(learningInboxFailureKey))) || 0;
  return learningInboxIntervalMs * Math.pow(2, Math.min(failures, 3));
}
function inboxDue() {
  const last = Number(localStorage.getItem(inboxScopeKey(learningInboxAttemptKey))) || 0;
  return Date.now() - last >= inboxInterval();
}
function markInboxAttempt() {
  try { localStorage.setItem(inboxScopeKey(learningInboxAttemptKey), String(Date.now())); } catch {}
}
function noteInboxResult(ok) {
  try {
    const key = inboxScopeKey(learningInboxFailureKey);
    if (ok) localStorage.removeItem(key);
    else localStorage.setItem(key, String((Number(localStorage.getItem(key)) || 0) + 1));
  } catch {}
}
window.learningInboxResult = data => inboxResult?.(data);
async function readInboxData(bridge) {
  markInboxAttempt();
  const start = termStart(zhDate());
  const cache = readAcademicCache(learningInboxKey);
  const known = cache?.start === start && Array.isArray(cache.ids) ? cache.ids.filter(validInboxId) : [];
  const data = await new Promise(resolve => {
    const timer = setTimeout(() => complete(null), 18000);
    const complete = result => { clearTimeout(timer); inboxResult = null; resolve(result); };
    inboxResult = complete;
    try { bridge.checkLearningInbox(JSON.stringify(known)); } catch { complete(null); }
  });
  noteInboxResult(Array.isArray(data?.publications));
  return data;
}
function saveInboxSeen(data) {
  const rows = Array.isArray(data?.publications) ? data.publications.filter(row =>
    validInboxId(row?.id) && (row.course || row.courseId || row.workId)) : null;
  if (!rows) return;
  const start = termStart(zhDate());
  const cache = readAcademicCache(learningInboxKey);
  const known = new Set(cache?.start === start && Array.isArray(cache.ids) ? cache.ids.filter(validInboxId) : []);
  try {
    localStorage.setItem(learningInboxKey, JSON.stringify({
      start, ids: [...new Set([...rows.map(row => row.id), ...known])].slice(0, 200)
    }));
  } catch {}
}
async function checkLearningOnOpen(bridge, sweepDue, inboxIsDue) {
  const epoch = learningSessionEpoch;
  if (sweepDue) {
    // Full sweep must not wait for the inbox; read it afterwards only to mark notices seen.
    if (!await runAccount("chaoxing", null, true)) return;
    if (inboxIsDue && epoch === learningSessionEpoch) {
      const data = await readInboxData(bridge);
      if (epoch === learningSessionEpoch) saveInboxSeen(data);
    }
    return;
  }
  if (!inboxIsDue) return;
  const data = await readInboxData(bridge);
  if (epoch !== learningSessionEpoch || !autoSync || document.hidden || connection || loggingOut ||
      !learningConnected || loginRequired.has("learning")) return;
  const rows = Array.isArray(data?.publications) ? data.publications.filter(row =>
    validInboxId(row?.id) && typeof row.course === "string" && row.course.length > 0 && row.course.length <= 170) : null;
  const cache = readAcademicCache(learningInboxKey);
  const start = termStart(zhDate());
  const known = new Set(cache?.start === start && Array.isArray(cache.ids) ? cache.ids.filter(validInboxId) : []);
  const hints = [...new Set((rows || []).filter(row => !known.has(row.id)).map(row => row.course))];
  const deadlineUnknown = (rows || []).some(row => row.kind === "deadline" && !row.course);
  let handled = false;
  if (hints.length) {
    // A targeted refresh requires a current-term baseline; otherwise the normal sweep seeds it.
    if (!start || homework?.start !== start) return;
    if (!await runAccount("chaoxing", null, true, false, false, false, hints)) return;
    handled = true;
  } else if (deadlineUnknown) {
    if (!start || homework?.start !== start) return;
    // A deadline notice without a usable course: scan the user's selected courses as a fallback.
    if (!await runAccount("chaoxing", null, true)) return;
    handled = true;
  } else {
    handled = true;
  }
  if (handled && rows && epoch === learningSessionEpoch) saveInboxSeen(data);
}
function refreshVisibleData() {
  const bridge = window.CampusAccount;
  if (tab === "schoolLogin" || schoolLoginFlow.busy || bridge?.restoringAfterRendererExit?.()) return;
  if (tab === "grid" && !document.hidden && !$("dialog").open && timetableDay !== zhDate()) {
    cancelPageSwipe();
    selectCurrentTimetableWeek();
    render();
  }
  if (tab === "home" && !document.hidden && !$("dialog").open) {
    // 首页只读缓存，喝水/洗衣等数据由各卡片的刷新按钮手动触发。
  }
  if (!autoSync || !liveWork || document.hidden || connection || loggingOut || $("dialog").open ||
      !learningConnected || loginRequired.has("learning")) return;
  const lastSweep = homework?.sweepAt ?? homework?.synced ?? 0;
  if (nativeApp) {
    const openedAt = bridge?.homeworkForegroundOpenedAt?.();
    if (Number.isFinite(openedAt) && openedAt > 0 && !inboxResult) {
      const sweepDue = !lastSweep || homework?.start !== termStart(zhDate()) ||
        openedAt - lastSweep >= homeworkSweepIntervalMs;
      const inboxIsDue = typeof bridge.checkLearningInbox === "function" && inboxDue();
      if ((inboxIsDue || sweepDue) && bridge.claimHomeworkSweepForOpen(openedAt)) {
        if (typeof bridge.checkLearningInbox === "function") void checkLearningOnOpen(bridge, sweepDue, inboxIsDue);
        else if (sweepDue) runAccount("chaoxing", null, true);
      }
    }
    return;
  }
  const lastAttempt = lastSyncAttempt.get("chaoxing") || 0;
  if (["home", "tasks"].includes(tab) &&
      Date.now() - Math.max(lastAttempt, lastSweep) >= homeworkSweepIntervalMs) {
    runAccount("chaoxing", null, true);
  }
}
window.refreshVisibleData = refreshVisibleData;
document.addEventListener("visibilitychange", refreshVisibleData);
window.addEventListener("focus", refreshVisibleData);
setInterval(refreshVisibleData, 60000);
queueMicrotask(refreshVisibleData);
// 上次同步如果因会话失效失败，启动时提前提示，而不是等下次撞上。
queueMicrotask(() => {
  try {
    if (!validSchoolAccount(activeSchoolAccount) || connection || loggingOut) return;
    if (!syncHistory.account?.needsLogin) return;
    notice("学校登录状态可能已过期，下次刷新会自动重登", 5000);
  } catch (error) {}
});

(() => {
  const LONG_PRESS = 450;
  let timer = 0, pending = null, drag = null, startX = 0, startY = 0, startScrollY = 0, suppressClickUntil = 0;

  function cancelPending() {
    clearTimeout(timer);
    timer = 0;
    if (pending?.pointerType === "touch") document.removeEventListener("touchmove", moveTouch);
    pending = null;
  }

  function beginDrag() {
    if (!pending) return;
    const {card, list} = pending;
    if (!card.isConnected) { cancelPending(); return; }
    const rect = card.getBoundingClientRect();
    const placeholder = document.createElement("div");
    placeholder.className = "today-card-placeholder";
    placeholder.style.width = rect.width + "px";
    placeholder.style.height = rect.height + "px";
    list.insertBefore(placeholder, card);
    Object.assign(card.style, {
      position: "fixed", left: rect.left + "px", top: rect.top + "px",
      width: rect.width + "px", height: rect.height + "px", margin: "0",
      zIndex: "20", pointerEvents: "none"
    });
    drag = {
      ...pending, placeholder,
      originLeft: rect.left, originTop: rect.top,
      startIndex: [...list.querySelectorAll("[data-card]")].indexOf(card),
      transform: "translate3d(0,0,0) scale(1.02)"
    };
    card.style.transform = drag.transform;
    card.classList.add("dragging");
    list.classList.add("card-dragging");
    document.body.classList.add("card-dragging");
    if (navigator.vibrate) navigator.vibrate(10);
  }

  function finishDrag(event) {
    cancelPending();
    if (drag) {
      const active = drag;
      const slot = active.placeholder.getBoundingClientRect();
      const dx = slot.left - active.originLeft;
      const dy = slot.top - active.originTop;
      suppressClickUntil = Date.now() + 650;
      active.card.style.transition = "transform 180ms cubic-bezier(.2,.7,.3,1)";
      active.card.style.transform = "translate3d(" + dx + "px," + dy + "px,0) scale(1)";
      drag = null;
      setTimeout(() => {
        document.body.classList.remove("card-dragging");
        if (!active.card.isConnected || !active.placeholder.isConnected) return;
        active.list.insertBefore(active.card, active.placeholder);
        active.placeholder.remove();
        active.card.classList.remove("dragging");
        active.card.style.cssText = "";
        active.list.classList.remove("card-dragging");
        saveHomeCardOrder(active.list);
      }, 190);
      if (event?.cancelable) event.preventDefault();
    }
  }

  function armDrag(target, clientX, clientY, pointerId, pointerType) {
    const card = target.closest?.(".today-sidecards > [data-card]");
    if (drag || !card || target.closest("input, select, textarea")) return;
    cancelPending();
    startX = clientX; startY = clientY;
    startScrollY = window.scrollY;
    pending = {card, list: card.parentElement, pointerId, pointerType};
    if (pointerType === "touch") {
      // Register before movement so WebView lets the first vertical move prevent scrolling.
      document.addEventListener("touchmove", moveTouch, {passive:false});
    }
    timer = setTimeout(() => {
      timer = 0;
      beginDrag();
    }, LONG_PRESS);
  }

  function moveDrag(clientX, clientY) {
    if (!drag) {
      if (Math.hypot(clientX - startX, clientY - startY) > 8) cancelPending();
      return;
    }
    const dx = clientX - startX;
    const dy = clientY - startY;
    drag.transform = "translate3d(" + dx + "px," + dy + "px,0) scale(1.02)";
    drag.card.style.transform = drag.transform;
    const dragged = drag.card.getBoundingClientRect();
    const cards = [...drag.list.querySelectorAll("[data-card]")].filter(card => card !== drag.card);
    const cx = dragged.left + dragged.width / 2;
    const cy = dragged.top + dragged.height / 2;
    let target = null, bestScore = -1;
    const mouse = drag.pointerType === "mouse";
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      const overlapW = Math.max(0, Math.min(dragged.right, rect.right) - Math.max(dragged.left, rect.left));
      const overlapH = Math.max(0, Math.min(dragged.bottom, rect.bottom) - Math.max(dragged.top, rect.top));
      const overlap = overlapW * overlapH;
      const area = Math.min(dragged.width * dragged.height, rect.width * rect.height);
      const centerInside = cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom;
      const pointerInside = clientX >= rect.left && clientX <= rect.right &&
        clientY >= rect.top && clientY <= rect.bottom;
      if (mouse) {
        if (!pointerInside && overlap <= 0) continue;
      } else if (!centerInside && overlap < area * 0.55) continue;
      const score = mouse
        ? (pointerInside ? area * 3 : 0) + overlap
        : (centerInside ? area * 2 : 0) + overlap;
      if (score > bestScore) { bestScore = score; target = card; }
    }
    if (!target) {
      target = cards.find(card => {
        const rect = card.getBoundingClientRect();
        return clientX >= rect.left && clientX <= rect.right &&
          clientY >= rect.top && clientY <= rect.bottom;
      });
    }
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const targetCx = rect.left + rect.width / 2;
    const targetCy = rect.top + rect.height / 2;
    const centerDx = cx - targetCx;
    const centerDy = cy - targetCy;
    const nearCenter = Math.abs(centerDx) < 10 && Math.abs(centerDy) < 10;
    const targetIndex = cards.indexOf(target);
    const after = nearCenter
      ? drag.startIndex < targetIndex
      : (Math.abs(centerDx) > Math.abs(centerDy) ? centerDx > 0 : centerDy > 0);
    if ((!after && drag.placeholder.nextSibling === target) ||
        (after && target.nextSibling === drag.placeholder)) return;
    drag.list.insertBefore(drag.placeholder, after ? target.nextSibling : target);
  }

  function activeTouch(event) {
    if (pending?.pointerType !== "touch") return;
    return Array.from(event.changedTouches).find(touch => touch.identifier === pending.pointerId);
  }
  function moveTouch(event) {
    const touch = activeTouch(event);
    if (!touch) return;
    if (drag && event.cancelable) event.preventDefault();
    moveDrag(touch.clientX, touch.clientY);
  }
  function finishTouch(event) {
    if (activeTouch(event)) finishDrag(event);
  }
  document.addEventListener("touchstart", event => {
    if (event.touches.length !== 1) {
      if (pending?.pointerType === "touch") finishDrag();
      return;
    }
    const touch = event.changedTouches[0];
    armDrag(event.target, touch.clientX, touch.clientY, touch.identifier, "touch");
  }, {passive:true});
  document.addEventListener("touchend", finishTouch, {passive:false});
  document.addEventListener("touchcancel", finishTouch);

  const activePointer = event => event.pointerType !== "touch" && pending?.pointerType !== "touch" &&
    pending?.pointerId === event.pointerId;
  document.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.pointerType === "touch" || event.button !== 0) return;
    armDrag(event.target, event.clientX, event.clientY, event.pointerId, event.pointerType || "mouse");
  }, {passive:true});
  document.addEventListener("pointermove", event => {
    if (activePointer(event)) moveDrag(event.clientX, event.clientY);
  }, {passive:true});
  function finishPointer(event) {
    if (activePointer(event)) finishDrag(event);
  }
  document.addEventListener("pointerup", finishPointer);
  document.addEventListener("pointercancel", finishPointer);
  document.addEventListener("scroll", () => {
    if (pending && !drag && Math.abs(window.scrollY - startScrollY) > 6) cancelPending();
  }, {capture:true, passive:true});
  document.addEventListener("click", event => {
    if (Date.now() >= suppressClickUntil) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  document.addEventListener("contextmenu", event => {
    if (drag || Date.now() < suppressClickUntil) event.preventDefault();
  }, true);
})();
