"use strict";

function dueTimestamp(item) {
  const pattern = /^(?:截止(?:时间)?[：:]?\s*)?(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
  const exact = (typeof item?.deadline === "string" && item.deadline.trim().match(pattern)) || (typeof item?.due === "string" && item.due.trim().match(pattern));
  if (!exact) return null;
  const [year, month, day, hour, minute, second = "00"] = exact.slice(1);
  const pad = n => n.padStart(2, "0");
  if (Number(hour) > 23) return null;
  const date = year + "-" + pad(month) + "-" + pad(day);
  const millis = Date.parse(date + "T" + pad(hour) + ":" + minute + ":" + second + "+08:00");
  return Number.isFinite(millis) && zhDate(new Date(millis)) === date ? millis : null;
}

function validSchoolAccount(account) {
  return typeof account === "string" && /^[\da-z-]{4,40}$/i.test(account);
}
function readAcademicCache(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}
const schoolAccountKey = "nynu-school-account";
const schoolAccountsKey = "nynu-saved-school-accounts";
function readCurrentSchoolAccount() {
  const cached = readAcademicCache(schoolAccountKey);
  if (validSchoolAccount(cached)) return cached;
  if (location.pathname !== "/android_asset/index.html") return null;
  let confirmed;
  try {
    confirmed = window.CampusAccount?.confirmedSchoolAccount?.();
  } catch { return null; }
  if (!validSchoolAccount(confirmed)) return null;
  try { localStorage.setItem(schoolAccountKey, JSON.stringify(confirmed)); }
  catch { /* 存储暂时不可写时仍保留本次原生确认的身份。 */ }
  return confirmed;
}
let activeSchoolAccount = readCurrentSchoolAccount();
const storedSchoolAccounts = readAcademicCache(schoolAccountsKey);
const savedSchoolAccounts = new Set([
  ...(Array.isArray(storedSchoolAccounts) ? storedSchoolAccounts : []),
  activeSchoolAccount,
].filter(validSchoolAccount));
let gradeFilter = "current";
let expandedGradeTerm = "";
let gradeError = "";
const schoolNameKey = account => "nynu-school-name:" + account;
function activeSchoolName() {
  if (!validSchoolAccount(activeSchoolAccount)) return "";
  const name = readAcademicCache(schoolNameKey(activeSchoolAccount));
  if (typeof name === "string" && name.trim()) return name;
  // 仅从已校验属于当前账号的快照补显示，不能从历史账号推断登录状态。
  const fromWeek = personal?.schoolLogin && personal.schoolAccount === activeSchoolAccount
    ? personal.schoolName : "";
  const fallback = fromWeek || cachedGrades()?.schoolName;
  return typeof fallback === "string" ? fallback : "";
}
function setSchoolAccount(account, name = "") {
  if (validSchoolAccount(activeSchoolAccount) && validSchoolAccount(account) &&
      activeSchoolAccount.toLowerCase() === account.toLowerCase()) account = activeSchoolAccount;
  if (validSchoolAccount(account) && !readAcademicCache(schoolNameKey(account)) && typeof name === "string" &&
      /^[\p{L}\p{M}][\p{L}\p{M} .·•’'-]{0,59}$/u.test(name.trim())) {
    try { localStorage.setItem(schoolNameKey(account), JSON.stringify(name.trim())); } catch {}
  }
  if (validSchoolAccount(account) && !savedSchoolAccounts.has(account)) {
    localStorage.setItem(schoolAccountsKey, JSON.stringify([...savedSchoolAccounts, account]));
    savedSchoolAccounts.add(account);
  }
  if (account === activeSchoolAccount) return;
  localStorage.setItem(schoolAccountKey, JSON.stringify(account));
  dormPower.clear();
  libraryPersonal.clear();
  trajectory.clear();
  activeSchoolAccount = account;
  clearSyncResults("grades");
  gradeFilter = "current";
  expandedGradeTerm = "";
  if (personal?.schoolLogin && personal.schoolAccount !== account) {
    personal = null;
    usePersonal = false;
    week = semesterWeek(zhDate()) || 1;
    saveWidgets();
  }
}
const validTermKey = term => typeof term === "string" && /^\d{4}-[12]$/.test(term);
const gradeKey = account => "nynu-grades:" + account;
function cachedGrades() {
  if (!validSchoolAccount(activeSchoolAccount)) return null;
  const snapshot = readAcademicCache(gradeKey(activeSchoolAccount));
  return snapshot?.schoolAccount === activeSchoolAccount && Array.isArray(snapshot.grades) ? snapshot : null;
}
function acceptGrades(data) {
  const fields = ["code","name","credits","grade","category","enrollment","method","earned","points","creditPoints","notes"];
  if (!validSchoolAccount(data?.schoolAccount) || !Number.isFinite(data.synced) ||
      !Array.isArray(data.grades) || !data.grades.every(row =>
        validTermKey(row?.term) && fields.every(key => typeof row[key] === "string"))) {
    throw new Error("成绩单格式异常，已保留上次同步结果");
  }
  localStorage.setItem(gradeKey(data.schoolAccount), JSON.stringify(data));
  setSchoolAccount(data.schoolAccount, data.schoolName);
  notice("成绩已同步");
}
function currentAcademicTerm() {
  const start = termStart(zhDate());
  if (!start) return "";
  const autumn = start.slice(5, 7) >= "08";
  return (Number(start.slice(0, 4)) - (autumn ? 0 : 1)) + "-" + (autumn ? 1 : 2);
}
function termLabel(term) {
  const [year, part] = term.split("-");
  return year + "–" + (Number(year) + 1) + " 学年 · 第" + (part === "1" ? "一" : "二") + "学期";
}
function personalAssessment() {
  if (personal?.schoolAccount !== activeSchoolAccount) return null;
  const record = personal?.assessment;
  return record?.term === currentAcademicTerm() ? record : null;
}
function assessmentNameKey(name) {
  const digits = "一二三四五六";
  return String(name || "").normalize("NFKC").replace(/\s+/g, "")
    .replace(/^(大学英语|大学日语)\(?([一二三四五六1-6])\)?$/, (_, language, part) =>
      language + (digits.includes(part) ? digits.indexOf(part) + 1 : part));
}
function courseAssessment(name, code) {
  const key = assessmentNameKey(name);
  const assessment = personalAssessment();
  const rows = assessment?.matches || assessment?.exams || [];
  const matches = rows.filter(row => code
    ? row.code?.toLowerCase() === code.toLowerCase()
    : assessmentNameKey(row.timetableName || row.name) === key);
  const confirmed = matches.length === 1 ? matches[0] : null;
  const rule = approvedCourseRule(assessment?.term || currentAcademicTerm(), code || confirmed?.code);
  if (rule) return {...confirmed, code:rule.course, method:rule.method, note:"考核方式已审核校正"};
  if (confirmed) return confirmed;
  if (key === "传统发酵食品制作")
    return {method: "考查", category: "劳动课", note: "考核方式已手动确认"};
  return null;
}
function lessonAssessmentType(record) {
  return record?.method === "考试" ? "exam" :
    ["考查", "考察"].includes(record?.method) ? "review" : "unknown";
}
function examsPage() {
  const assessment = personalAssessment();
  const current = currentAcademicTerm();
  const ready = current && Array.isArray(assessment?.exams);
  const coursesByKey = new Map();
  if (ready) for (const course of personal.courses) {
    const outcome = courseAssessment(course.name, course.code);
    coursesByKey.set((course.code || outcome?.code || assessmentNameKey(course.name)).toLowerCase(),
      {name:outcome?.name || course.name, method:outcome?.method});
  }
  const classified = [...coursesByKey.values()];
  const exams = classified.filter(row => row.method === "考试");
  const unconfirmed = classified.filter(row => !row.method);
  const examList = ready
    ? (exams.length
      ? '<ul class="exam-list">' + exams.map(course => '<li>' + esc(course.name) + '</li>').join("") + '</ul>'
      : '<p class="foot">本学期暂无已确认的考试课</p>') +
      (unconfirmed.length ? '<p class="foot">考核方式待确认 · ' + unconfirmed.map(row => esc(row.name)).join("、") + '</p>' : "")
    : '<p class="foot">暂无考试课数据</p>';
  return btn("‹ 返回课表", "go-grid", "tinybtn academic-back") +
    title("本学期考试课", current ? termLabel(current) : "") +
    '<section class="card academic-card">' +
    panel("book", ready ? "共 " + exams.length + " 门" : "考试课名单", "") +
    examList + '</section>';
}
function gradeSections(items) {
  const terms = [...new Set(items.map(row => row.term))].sort().reverse();
  return terms.map(term =>
    '<section class="card academic-card grade-group"><h2>' + termLabel(term) + '</h2>' +
    items.filter(row => row.term === term).map(row =>
      '<button class="setting-row grade-row" data-act="grade-detail-' + row.index + '"><span><strong>' +
      esc(row.name) + '</strong><small>' + (row.credits ? esc(row.credits) + ' 学分' : "学分待确认") +
      '</small></span><b>' + esc(row.grade || "—") + '</b></button>').join("") + '</section>').join("");
}
function gradeHistory(items, snapshot) {
  const terms = [...new Set(items.map(row => row.term))].sort().reverse();
  const firstYear = Math.min(...terms.map(term => Number(term.slice(0, 4))));
  const admission = snapshot?.admissionYear;
  const baseYear = Number.isInteger(admission) && admission >= 1900 && admission <= firstYear ? admission : firstYear;
  return terms.map(term => {
    const [year, part] = term.split("-");
    const index = Number(year) - baseYear + 1;
    const label = "大" + ("一二三四五六七八九十"[index - 1] || index) + (part === "1" ? "（上）" : "（下）");
    const expanded = expandedGradeTerm === term;
    const control = 'grade-term-' + term;
    const sections = expanded ? gradeSections(items.filter(row => row.term === term)) : "";
    return `<div class="grade-term">
      <button class="card setting-row grade-term-button" data-act="${control}" aria-expanded="${expanded}" aria-controls="${control}">
        <strong>${label}</strong>${icon("arrow")}
      </button>
      <div id="${control}" ${expanded ? "" : "hidden"}>${sections}</div>
    </div>`;
  }).join("");
}
function gradesPage() {
  const snapshot = cachedGrades();
  const syncing = connection === "grades";
  const summary = snapshot ? "上次同步 " + new Date(snapshot.synced).toLocaleString("zh-CN", {hour12:false}) : "入学以来 · 主修有效成绩";
  return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
    title("成绩查询", summary) +
    (!snapshot && !validSchoolAccount(activeSchoolAccount)
      ? syncEmpty("grades") + syncCard("grades")
      : syncCard("grades") + '<div class="assignment-tools grade-tools">' +
    swipeFilters([["current","本学期成绩"],["history","历史成绩"]], gradeFilter, "grade-filter-") +
    refreshButton("刷新成绩", "sync-grades", {loading:syncing, disabled:!!connection, text:"刷新"}) + '</div>' +
    swipeViewport(gradeContent(gradeFilter, snapshot), true));
}
function gradeContent(filter, snapshot = cachedGrades()) {
  const items = (snapshot?.grades || []).map((row, index) => ({...row, index}));
  const current = currentAcademicTerm() || (validTermKey(snapshot?.currentTerm) ? snapshot.currentTerm : "");
  const history = filter === "history";
  const visible = items.filter(row => history ? !current || row.term < current : row.term === current);
  const syncing = connection === "grades";
  return (gradeError ? '<div class="card empty" role="alert">' + esc(gradeError) + '</div>' : "") +
    (history ? gradeHistory(visible, snapshot) : gradeSections(visible)) +
    (!visible.length && !gradeError ? '<div class="card empty">' +
      (syncing ? "正在读取教务成绩单…" : !snapshot ? "同步学校成绩后查看" :
        history ? "暂无历史成绩" : "本学期暂无已公布成绩") + '</div>' : "");
}
function showGrade(index) {
  const grade = cachedGrades()?.grades[index];
  if (!grade) return;
  const rows = [["成绩", grade.grade], ["学分", grade.credits], ["获得学分", grade.earned],
    ["绩点", grade.points], ["学分绩点", grade.creditPoints], ["考核方式", grade.method],
    ["修读性质", grade.enrollment], ["课程类别", grade.category], ["备注", grade.notes]];
  openSheet(esc(grade.name), termLabel(grade.term) + '<dl class="grade-details">' +
    rows.map(([label, value]) => '<dt>' + label + '</dt><dd>' + esc(value || "—") + '</dd>').join("") + '</dl>');
}
