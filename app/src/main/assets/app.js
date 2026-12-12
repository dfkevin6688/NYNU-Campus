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
const liveWork = nativeApp;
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
// 图书馆入口是否从首页卡片进入（library / libraryPersonal 共用）。
let libraryPersonalFromHome = false;

const HOME_CARD_ORDER_KEY = "nynu-home-card-order-v1";
const HOME_CARD_DEFAULT = ["power", "homework", "water", "ujing", "library", "grades", "trajectory", "curriculum", "classroom"];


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
// 恢复同一份本机缓存，不走 setSchoolAccount 的切号清理路径。
function recoverSchoolIdentity() {
  if (!nativeApp || validSchoolAccount(activeSchoolAccount) || loginRequired.has("school") ||
      schoolLoginFlow.busy || connection || loggingOut) return false;
  const account = readCurrentSchoolAccount();
  if (!account) return false;
  activeSchoolAccount = account;
  savedSchoolAccounts.add(account);
  const cached = readSavedWeek();
  if (checkedWeek(cached) && cached.schoolLogin && cached.schoolAccount === account) {
    personal = cached;
    usePersonal = true;
    week = activePersonalWeek();
  }
  return true;
}

function refreshVisibleData() {
  const bridge = window.CampusAccount;
  if (!document.hidden && !loggingOut && !connection && !$("dialog").open) {
    if (tab === "home" || tab === "profile") {
      if (recoverSchoolIdentity()) render();
      else if (tab === "profile") refreshProfileName();
    }
  }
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
// 首屏先出，会话检查与收件箱扫描推迟到空闲时再跑。
afterPaint(() => refreshVisibleData(), 300);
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
