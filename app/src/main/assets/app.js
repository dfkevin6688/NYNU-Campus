"use strict";
const $ = (id) => document.getElementById(id);
const paths = {
  profile:
    '<circle cx="12" cy="8" r="3.6"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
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
const tabs = [
  ["home", "今天"],
  ["grid", "课表"],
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
let tab = launchPage;
let week = semesterWeek(zhDate()) || 1;
let timer;
const nativeApp = location.pathname === "/android_asset/index.html";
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
window.acceptAssignments = (data, preserveSkipped = false) => {
  if (!validAssignments(data))
    throw new Error("作业格式异常，已保留上次同步结果");
  const hasCounts = Number.isSafeInteger(data.scanned) && Number.isSafeInteger(data.total) &&
    data.scanned >= 0 && data.total >= data.scanned;
  const partial = hasCounts && data.scanned < data.total;
  const start = termStart(zhDate());
  const skipped = new Set(partial && !data.manualSelection && Array.isArray(data.skippedNames) ? data.skippedNames : []);
  const retained = preserveSkipped && start && homework?.start === start
    ? homework.items.filter(item => skipped.has(item.course)) : [];
  const snapshot = {
    synced: data.synced,
    start,
    ...(hasCounts ? {scanned:data.scanned, total:data.total} : {}),
    items: [...data.items.map(({ course, title, due, deadline, status, section, starts, manuallySelected }) => ({
      section: typeof section === "string" ? section : "",
      starts: typeof starts === "string" && /^\d{4}-\d{2}-\d{2}$/.test(starts) ? starts : "",
      course,
      title,
      due,
      deadline: typeof deadline === "string" ? deadline : "",
      status,
      readAt: data.synced,
      includeUnconfirmed: hasCounts && !partial,
      selectionTerm: manuallySelected ? start : null,
    })), ...retained],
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
    if (taskTerm && taskTerm !== term) return [];
    if (item.selectionTerm === start) return [item];
    const labels = [item.section, item.course].map(s => semesterLabel(s)).filter(Boolean);
    if (labels.length && labels.some(label => label !== term)) return [];
    if (labels.length || taskTerm || names.has(courseNameKey(item.course)) ||
        (item.starts && termStart(item.starts) === start)) return [item];
    return item.includeUnconfirmed ? [{...item, unconfirmedTerm:true}] : [];
  });
}
function activeTasks() {
  if (!learningConnected || !homework) return [];
  return semesterAssignments(homework.items, personal, zhDate()).map((item, id) => {
    const m = item.due.match(
      /^剩余\s*(?:(\d+)天)?\s*(?:(\d+)小时)?\s*(?:(\d+)分钟)?$/,
    );
    const hasTime = m && m.slice(1).some(Boolean);
    const end = dueTimestamp(item) ?? (hasTime
      ? (item.readAt ?? homework.synced) +
        ((Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 60 +
          Number(m[3] || 0)) *
          60000
      : null);
    const retained = item.readAt != null && item.readAt !== homework.synced;
    const hot = end !== null && zhDate(new Date(end)) === zhDate();
    return {
      ...item,
      id,
      due: item.due
        ? (item.due.startsWith("剩余") ? "同步时" : "") + item.due
        : "未显示截止时间",
      tag: item.unconfirmedTerm ? "学期待确认" : retained ? "上次查到" : hot ? "今天截止" : item.status,
      hot,
    };
  });
}
function syncHomework(quiet = false, full = false) {
  return openAccount("chaoxing", quiet, full);
}
const homeworkSelectionKey = "nynu-learning-course-selection-v1";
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
function homeworkCourseScope(full, catalog) {
  const start = termStart(zhDate());
  const pick = savedHomeworkSelection();
  const trusted = start && personal?.version === 2 && personal.schoolLogin &&
    personal.startOfTerm === start && personal.schoolAccount === activeSchoolAccount;
  const names = !full && trusted ? [...new Set(personal.courses.map(c => c.name))] : [];
  if (!catalog && !pick && !names.length) return "";
  return JSON.stringify({start:start || "", names, full, catalog, ...(pick ? {selected:pick.selected} : {})});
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
  '</h1><p class="subtitle">' +
  b +
  "</p></div>" +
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
function taskRows() {
  return activeTasks()
    .map(
      (t) => `<button class="due-row" data-act="task-${t.id}">
    <span><small>${esc(t.course)}</small><strong>${esc(t.title)}</strong></span><time class="${t.hot ? "urgent" : ""}">${esc(t.due)}</time>
  </button>`,
    )
    .join("");
}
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
if (personal) week = personal.week;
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
  week = semesterWeek(zhDate()) || 1;
}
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
  const w = semesterWeek(zhDate());
  return personal.version === 2 && personal.covered.includes(w)
    ? w
    : personal.week;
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
function lessonStatusCard(message) {
  return '<button class="hero hero-status" data-act="go-grid">' +
    '<span class="hero-status-icon">' + icon("book") + '</span><h2>' +
    message + '</h2>' + icon("arrow") + '</button>';
}
function hero() {
  if (!usePersonal) return "";
  const today = zhDate(), w = activePersonalWeek();
  const day = new Date(today + "T00:00:00Z").getUTCDay() || 7;
  const minutes = clockMinutes();
  if (termStart(today) !== personal.startOfTerm || semesterWeek(today) !== w)
    return lessonStatusCard("今天暂无课表");
  const matches = listFor(w);
  let index = -1, nextStart = Infinity;
  let hasClass = false, inProgress = false, uncertain = false;
  matches.forEach((c, i) => {
    if (c[0] !== day) return;
    hasClass = true;
    const time = lessonTime(c, w);
    const start = time.exact && time.start ? asMinutes(time.start) : NaN;
    const end = time.end ? asMinutes(time.end) : NaN;
    if (Number.isFinite(end) && minutes >= end) return;
    if (start > minutes && start < nextStart) {
      index = i;
      nextStart = start;
    } else if (Number.isFinite(start) && Number.isFinite(end) && start <= minutes) {
      inProgress = true;
    } else if (!Number.isFinite(start) || !Number.isFinite(end)) {
      uncertain = true;
    }
  });
  if (index < 0) return lessonStatusCard(
    !hasClass ? "今天没有安排课程" : inProgress ? "正在上课" :
    uncertain ? "今天有课程时间待确认" : "今天没课了"
  );
  const chosen = matches[index], t = lessonTime(chosen, w);
  const remaining = nextStart - minutes;
  const hours = Math.floor(remaining / 60), mins = remaining % 60;
  const countdown = (hours ? hours + "小时" : "") +
    (mins ? mins + "分钟" : "") + "后上课";
  return (
    '<button class="hero" data-act="detail-' +
    w +
    "-" +
    index +
    '">' +
    '<span class="kicker">' +
    icon("book") +
    " 下一节课</span><h2>" +
    esc(chosen[3]) +
    '</h2><span class="line">' +
    icon("time") +
    " " +
    t.label +
    '</span><span class="line">' +
    icon(chosen[4] ? "pin" : "grid") +
    " " +
    (esc(chosen[4]) || "第 " + chosen[1] + " 节起") +
    '</span><span class="pill">' +
    countdown +
    "</span></button>"
  );
}
function home() {
  const today = zhDate();
  const day = new Date(today + "T00:00:00Z").getUTCDay() || 7;
  const w = usePersonal ? activePersonalWeek() : 0;
  const current = usePersonal && semesterWeek(today) === w && termStart(today) === personal.startOfTerm;
  const lessonCount = current
    ? new Set(
        listFor(w)
          .filter((c) => c[0] === day)
          .map((c) => c[1]),
      ).size
    : "—";
  const due = activeTasks().filter((t) => t.hot).length;
  const hours = Math.floor(clockMinutes() / 60);
  const greeting =
    hours < 11
      ? "早上好"
      : hours < 14
        ? "中午好"
        : hours < 18
          ? "下午好"
          : "晚上好";
  const stats = [
    [lessonCount, "今日课程", "go-grid"],
    [homework ? activeTasks().length : "—", "待做作业", "go-tasks"],
    [homework ? due : "—", "今天截止", "due-today"],
  ];
  return (
    title(
      greeting + "，南师同学",
      today + " · 南师一览",
    ) +
    '<div class="metrics">' +
    stats
      .map(
        ([n, label, action]) =>
          `<button data-act="${action}"><b>${n}</b><span>${label}</span></button>`,
      )
      .join("") +
    "</div>" +
    hero() +
    '<section class="card deadlines">' +
    panel("tasks", "学习通待办", btn("全部 " + icon("arrow"), "go-tasks")) +
    taskRows() +
    '<div class="foot">' +
    (homework ? "" : syncEmpty("chaoxing")) +
    "</div></section>" +
    academicCards()
  );
}
function timetableDate(day, selectedWeek = week) {
  const reference = usePersonal
    ? zhDate(new Date(personal.importDate))
    : "2026-11-30";
  const start = (usePersonal && personal.startOfTerm) || termStart(reference);
  return start ? dateInWeek(start, selectedWeek, day) : null;
}

let selectedColumn = null;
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
function schedule() {
  if (!usePersonal) return title("课表", "") + '<div class="empty data-empty"><p>暂无课表</p></div>';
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
      return `<button class="dayhead" aria-label="${iso || ""} ${weekday(day)}" aria-pressed="${day === selected}" data-act="day-${day}">
      <span>${weekday(day)}</span><b>${iso ? Number(iso.slice(-2)) : "·"}</b></button>`;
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
  return {date, html:`<div class="tt-week" data-week-date="${date || ""}" style="--days:${days.length};--slots:${lastSlot}">
    <div class="tt-days"><span class="month-label">${date ? Number(date.slice(5, 7)) + "月" : "节次"}</span>${headers}</div>
    <div class="tt-scroll" tabindex="0" aria-label="课表"><div class="tt-body" style="--days:${bodyDays.length}">${axis}${cards}</div></div></div>`};
}
function scheduleCaption(targetWeek, date) {
  const source = personal.version === 1 ? "" : Math.min(...personal.covered) + "–" + Math.max(...personal.covered) + " 周";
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
    <div class="tt-actions"><div class="switch-group" aria-label="课表视图"><button aria-pressed="${dailyView}" data-act="view-day">日</button><button aria-pressed="${!dailyView}" data-act="view-week">周</button></div>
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
    '<button class="theme-switch" aria-label="刷新作业" title="刷新作业" data-act="sync" ' +
    (connection ? "disabled" : "") +
    ">" +
    icon("refresh") +
    "</button></div>" +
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
        (nativeApp && !homework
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
function profile() {
  const linked = validSchoolAccount(activeSchoolAccount);
  const schoolName = activeSchoolName();
  const schoolStatus = connection === "account" ? accountStatus : personal?.schoolLogin
    ? "上次同步 " + new Date(personal.importDate).toLocaleString("zh-CN", {hour12:false})
    : "读取本学期课表及考核方式";
  const learningStatus = homeworkBusy ? accountStatus : homework ? workSummary() :
    learningConnected ? "已连接 · 等待同步作业" : "读取本学期待做作业";
  const loginRows =
    (!linked ? profileRow("school-login", "grid", "blue", "登录学校账号", "使用学号和学校统一认证密码", !!connection || loggingOut) + syncCard("account", true) : "") +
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
        <span class="profile-row-text"><strong id="auto-sync-label">自动同步作业</strong><small>只自动刷新学习通作业；课表和成绩手动更新</small></span>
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
      profileRow("login-settings", "profile", "teal", "登录设置", "本机密码与 Cookie"))}
    ${profileGroup("账号与教务",
      profileRow("account-manager", "profile", "blue", "账号管理", "已保存 " + savedSchoolAccounts.size + " 个学校账号", loggingOut) +
      profileRow("confirm-logout", "swap", "amber", "退出登录",
        "退出本机学校与学习通会话",
        !nativeApp || !!connection || loggingOut))}
    ${profileGroup("设置",
      profileRow("appearance-settings", "type", "blue", "外观", "主题、字体大小") +
      profileRow("launch-settings", "home", "violet", "启动首屏",
        launchPages.find(([page]) => page === launchPage)[1] + " · 下次打开时显示") +
      profileRow("check-update", "refresh", "teal", "检查更新", versionLabel()))}
    ${nativeApp ? profileGroup("隐私",
      '<label class="setting-row profile-row profile-toggle"><span class="profile-icon tint-teal">' +
      icon("grid") + '</span><span class="profile-row-text"><strong id="stats-label">自愿使用统计</strong>' +
      '<small>仅统计已同意参与的安装及使用次数</small></span><input id="usage-stats" type="checkbox" ' +
      'role="switch" aria-labelledby="stats-label" ' + (consent ? 'checked' : '') + '></label>') : ""}
    ${profileGroup("关于",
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
  openSheet("关于南师一览", '<div class="about-app"><p class="about-version">版本 ' + esc(versionLabel()) +
    '</p><p>为南阳师范学院同学做的个人校园工具，集中查看课表、考试、成绩和学习通作业。' +
    '本应用不是学校或学习通官方应用，教务与作业信息以官方平台为准。</p>' +
    '<h3>安全与隐私</h3><ul>' +
    '<li><strong>密码保存在本机。</strong> 只有你开启记住密码，才会在密码登录成功后加密保存。密钥由 Android Keystore 管理，密码不进入系统备份，关闭保存可清除已记住的密码。</li>' +
    '<li><strong>按需同步。</strong> 登录和同步通过 HTTPS 连接学校或学习通。密码、登录凭证、课表、成绩和作业内容不会上传到使用统计服务。</li>' +
    '<li><strong>使用统计由你选择。</strong> 未同意前不会开启。启用后只统计随机安装编号、版本和功能使用次数等，不用学号统计人数。可在「我的」中随时关闭。</li>' +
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
function render() {
  if (deferRenderDuringSwipe()) return;
  document.querySelector('meta[name="theme-color"]').content =
    document.documentElement.dataset.theme === "light" ? "#e7edf7" : "#2b3036";
  document.body.classList.toggle("schedule-page", tab === "grid");
  const pages = { home, grid: schedule, tasks, profile, grades: gradesPage, exams: examsPage };
  const selectedTab = tab === "grades" || tab === "exams" ? "home" : tab;
  const content = pages[tab]();
  $("main").innerHTML = content;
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
function animatePageEntry(name) {
  pageEntrance?.cancel();
  pageEntrance = null;
  if (swipeMotion.matches) return;
  // Leave the paged timetable itself fully painted and ready for a drag.
  const target = name === "grid" ? $("main").querySelector(".tt-toolbar") : $("main");
  if (!target?.animate) return;
  const offset = name === "grid" ? 2 : 5;
  pageEntrance = target.animate([
    {opacity:.86, transform:"translate3d(0," + offset + "px,0)"},
    {opacity:1, transform:"translate3d(0,0,0)"}
  ], {duration:175, easing:"cubic-bezier(.22,.7,.34,1)"});
}
let sheetMotion = null, sheetView = "", sheetClosing = false;
function showSheetDialog(d, view) {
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
function got(name) {
  if (name !== "profile" && tab === "profile" && $("dialog").open &&
      ($("sheet").querySelector('[data-provider="account"]') ||
       ($("sheet").querySelector("#sync-log") && syncProgressProfileOnly(detailsKind)))) $("dialog").close();
  const changedPage = name !== tab;
  if (changedPage) {
    cancelPageSwipe();
    trackUsage("module", name);
  }
  tab = name;
  if (name === "grid" || name === "exams") refreshRules();
  render();
  window.scrollTo(0, 0);
  if (changedPage) animatePageEntry(name);
  queueMicrotask(refreshVisibleData);
}
let schoolBusy = false;
function schoolLogin() { return openAccount("account"); }

let connection = "";
let accountStatus = "";
let accountAuthenticated = false;
let accountSubmitted = false;
let accountQuiet = false;
let nativeResult;
const providers = {
  account: {label: "学校账号", user: "学号", icon: "grid", purpose: "同步本学期课表", progress: "正在同步课表…", success: "课表已同步"},
  grades: {label: "学校账号", user: "学号", icon: "book", purpose: "查询入学以来的本人有效成绩", progress: "正在同步成绩…", success: "成绩已同步"},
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
    resume(school, "恢复学校续登", "resume-school-login") : "";
  openSheet("登录设置", vaultOptions + '<h3>登录会话（Cookie）</h3>' +
    profileRow("school-cookie", "grid", "blue", "更新学校 Cookie", "检查学校统一认证会话", !enabled) +
    profileRow("learning-cookie", "book", "teal", "更新学习通 Cookie", "检查学习通会话", !enabled) +
    syncCard("school-cookie", true) + syncCard("learning-cookie", true));
}
function accountForm(kind, issue = "", savedAccount = "", full = false, catalog = false) {
  const remember = (kind === "account" ? schoolCredentialStatus() : learningCredentialStatus()) & 5;
  if (kind === "account" && tab !== "profile") return;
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
    <button type="submit" class="account-submit">登录并同步</button>
    ${kind === "chaoxing" && (learningCredentialStatus() & 1)
      ? '<button type="button" class="tinybtn" data-act="learning-use-saved">用已保存凭据重新登录</button>' : ''}
    ${kind === "account" && (schoolCredentialStatus() & 1)
      ? '<button type="button" class="tinybtn" data-act="school-use-saved">用已保存凭据登录学校</button>' : ''}
    </form>`;
  showSheetDialog(d, "login-" + kind);
}
document.addEventListener("submit", event => {
  const form = event.target;
  if (!form.matches(".account-form")) return;
  event.preventDefault();
  const data = {account: form.elements.account.value.trim(), password: form.elements.password.value};
  if (!data.account || !data.password) return;
  if (form.elements.rememberLearning?.checked) data.remember = true;
  form.reset();
  $("dialog").close();
  runAccount(form.dataset.provider, data, false, form.dataset.full === "1", false, form.dataset.catalog === "1");
});

async function openAccount(kind, quiet = false, full = false) {
  if (!nativeApp || !window.CampusAccount || (kind === "account" && tab !== "profile")) return;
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
    accountForm(formKind, needsLogin && linked ? "会话已失效，请重新登录" : "", learning ? "" : activeSchoolAccount || "", full);
    return;
  }
  return runAccount(kind, null, quiet, full);
}

window.accountProgress = identity => {
  if (!connection || accountAuthenticated) return;
  if (learningKind(connection)) {
    learningConnected = true;
    try { localStorage.setItem("nynu-learning-connected", "true"); } catch {}
  } else if (validSchoolAccount(identity?.schoolAccount)) {
    setSchoolAccount(identity.schoolAccount, identity.schoolName);
  }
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
async function runAccount(kind, credentials, quiet, full = false, manualSaved = false, catalog = false) {
  if (!nativeApp || !window.CampusAccount || connection || loggingOut || (kind === "account" && tab !== "profile")) return;
  connection = kind;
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
    const data = await new Promise((resolve, reject) => {
      nativeResult = {resolve, reject};
      const expected = schoolBusy && validSchoolAccount(activeSchoolAccount) ? activeSchoolAccount : "";
      window.CampusAccount.connect(kind, credentials?.account || expected, credentials?.password || "",
        kind === "chaoxing" ? homeworkCourseScope(full, catalog) : "", !!credentials?.remember, manualSaved);
    });
    window.accountStage("save");
    if (kind === "account") {
      if (!window.acceptPortalWeek(data, true, true)) throw new Error("课表未保存，请重试");
    } else if (kind === "grades") acceptGrades(data);
    else if (kind === "chaoxing") {
      if (catalog || Array.isArray(data.courseCatalog)) receiveLearningCatalog(data.courseCatalog);
      if (!catalog) window.acceptAssignments(data, !credentials);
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
    if (credentials && !accountAuthenticated) trackUsage("login_ok", kind);
    trackUsage("sync_ok", kind);
    finishSync("");
    if (catalog && tab === "profile" && !$("dialog").open) showLearningCourses();
    if (data?.remembered === false && tab === "profile") {
      const status = kind === "account" ? schoolCredentialStatus() : learningCredentialStatus();
      notice(status & 4 ? "已开启保存。本次没存成功，可在下次输密码登录后查看状态。" : "无法开启密码保存，请重试");
    }
    if (typeof data?.remembered === "boolean" && tab === "profile" && !$("dialog").open) showLoginSettings();
    saveWidgets();
    if (!quiet && !syncProgressProfileOnly(kind)) notice((credentials ? "登录成功 · " : "") + providers[kind].success, 4200);
  } catch (err) {
    nativeResult = null;
    const message = err.name === "TimeoutError" ? "读取超过响应时间，请重试" :
      err.name === "TypeError" ? "网络连接失败，请重试" : err.message;
    const needsLogin = err.auth && !/超时|超过响应时间|取消/.test(message);
    trackUsage("sync_fail", kind);
    if (credentials && !accountAuthenticated) trackUsage("login_fail", kind);
    finishSync(message, needsLogin);
    if (!quiet && !syncProgressProfileOnly(kind)) $("toast").classList.remove("show");
    if (needsLogin) loginRequired.add(service);
    const issue = accountAuthenticated && !err.auth ? "已登录，" + message : message;
    if (!quiet && needsLogin && kind === "account" && tab === "profile") manualSyncExpanded = true;
    if (!quiet && needsLogin && kind === "chaoxing") {
      accountForm(kind, issue === "请登录学习通" ? "" : issue, "", full, catalog);
    } else if (!quiet && needsLogin) {
      const formKind = kind === "learning-cookie" ? "chaoxing" : kind;
      accountForm(formKind, credentials || kind.endsWith("-cookie") ? err.message : "",
        schoolBusy ? credentials?.account || activeSchoolAccount || "" : "");
    }
    else if (kind === "grades") gradeError = issue;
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
  localStorage.removeItem("nynu-homework");
  localStorage.removeItem("nynu-learning-connected");
  homework = null;
  learningConnected = false;
  loginRequired.add("learning");
  clearSyncResults("chaoxing", "learning-cookie");
}
async function logout(scope) {
  if (!nativeApp || !window.CampusAccount || connection || loggingOut) return false;
  loggingOut = true;
  $("dialog").close();
  render();
  notice("正在退出登录…", 0);
  try {
    const data = await new Promise((resolve, reject) => {
      nativeResult = {resolve, reject};
      window.CampusAccount.logout(scope);
    });
    if (!data.cleared) throw new Error("登录会话未清除，请重试");
    clearSchoolData();
    if (scope === "all") clearLearningData();
    saveWidgets();
    notice("已退出登录", 4200);
    return true;
  } catch (error) {
    nativeResult = null;
    notice(error.message || "退出登录失败，请重试", 4200);
    return false;
  } finally {
    loggingOut = false;
    render();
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
    localStorage.setItem(schoolAccountsKey, JSON.stringify(next));
    savedSchoolAccounts.delete(account);
    render();
    showAccountManager();
    notice("已移除学校账号");
  } catch { notice("无法移除本机记录，请重试"); }
}
function act(a) {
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
    trigger?.setAttribute("aria-expanded", String(manualSyncExpanded));
    if (options) {
      options.classList.toggle("expanded", manualSyncExpanded);
      options.toggleAttribute("inert", !manualSyncExpanded);
      if (manualSyncExpanded) options.removeAttribute("aria-hidden");
      else options.setAttribute("aria-hidden", "true");
    }
    updateSyncClocks();
    return;
  }
  if (a === "login-settings" && tab === "profile") { showLoginSettings(); return; }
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
  if (a === "stats-enable" || a === "stats-disable") { setStatsConsent(a === "stats-enable"); return; }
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
    if (validSchoolAccount(activeSchoolAccount) && !cachedGrades()) openAccount("grades");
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
      if (nativeApp) accountForm("account");
    }
    return;
  }
  if (a.startsWith("grade-filter-")) {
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
  if (a === "this-week" || a === "view-day" || a === "view-week") {
    if (a === "this-week") {
      week = usePersonal ? activePersonalWeek() : semesterWeek(zhDate()) || 1;
      selectedColumn = null;
    } else dailyView = a === "view-day";
    render();
    return;
  }
  if (a === "due-today" || a.startsWith("filter-")) {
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
  if (button) act(button.dataset.act);
});
document.addEventListener("input", event => {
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
      if (!window.CampusAccount?.enableCredentialRemember?.(school ? "school" : "learning"))
        notice("无法开启密码保存，请重试");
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
  sheetMotion?.cancel();
  sheetMotion = null;
  sheetView = "";
  sheetClosing = false;
});
window.dismissOrHome = () => {
  if ($("dialog").open) {
    closeSheet();
    return true;
  }
  if (tab !== "home") {
    got("home");
    return true;
  }
  return false;
};
setInterval(() => {
  if (tab === "home" && usePersonal && !$("dialog").open)
    render();
}, 30000);
applyTheme();
window.openWidgetPage = page => {
  if (page === "grid" && usePersonal) { week = activePersonalWeek(); selectedColumn = null; }
  if (page === "tasks") taskFilter = "all";
  if (page === "grid" || page === "tasks") got(page);
};
saveWidgets();
beginOptionalServices();

window.accountRendererRecovered = kind => {
  const now = Date.now();
  for (const provider of Object.keys(providers)) lastSyncAttempt.set(provider, now);
  if (!Object.hasOwn(providers, kind)) return;
  beginSync(kind, false);
  finishSync("页面已中断，本次同步未完成，已保留已有数据");
  if (tab !== "profile") got("profile");
  else render();
};
function refreshVisibleData() {
  if (window.CampusAccount?.restoringAfterRendererExit?.()) return;
  if (!autoSync || !nativeApp || document.hidden || connection || loggingOut || $("dialog").open) return;
  const due = (kind, synced, interval) => Date.now() - Math.max(lastSyncAttempt.get(kind) || 0, synced || 0) >= interval;
  if (learningConnected && !loginRequired.has("learning") &&
      ["home", "tasks"].includes(tab) && due("chaoxing", homework?.synced, 5 * 60000)) {
    runAccount("chaoxing", null, true);
  }
}
window.refreshVisibleData = refreshVisibleData;
document.addEventListener("visibilitychange", refreshVisibleData);
window.addEventListener("focus", refreshVisibleData);
setInterval(refreshVisibleData, 60000);
queueMicrotask(refreshVisibleData);
