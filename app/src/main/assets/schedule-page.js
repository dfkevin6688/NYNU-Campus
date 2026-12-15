// 课表页面（周切换、网格、工具栏、显示设置），从 app.js 拆出。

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
  return {date, html:`<div class="tt-week${dailyView ? "" : " tt-week-overview"}${days.length <= 6 ? " tt-inline-heads" : ""}" data-week-date="${date || ""}" style="--days:${days.length};--slots:${lastSlot}">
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
