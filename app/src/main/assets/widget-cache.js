"use strict";

function dueTimestamp(item) {
  const pattern = /^(?:截止(?:时间)?[：:]?\s*)?(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
  const exact = (item.deadline || "").match(pattern) || item.due.match(pattern);
  if (!exact) return null;
  const [year, month, day, hour, minute, second = "00"] = exact.slice(1);
  const pad = n => n.padStart(2, "0");
  if (Number(hour) > 23) return null;
  const date = year + "-" + pad(month) + "-" + pad(day);
  const millis = Date.parse(date + "T" + pad(hour) + ":" + minute + ":" + second + "+08:00");
  return Number.isFinite(millis) && zhDate(new Date(millis)) === date ? millis : null;
}

// Resume only when the redesigned widgets are enabled in AndroidManifest.xml.
const desktopWidgetsEnabled = false;
function saveWidgets() {
  if (!desktopWidgetsEnabled) return;
  if (!window.CampusAccount?.saveWidgets) return;
  const lessons = [];
  const today = zhDate();
  const start = personal?.startOfTerm;
  if (usePersonal && start && personal.version === 2) {
    for (const course of personal.courses) {
      for (const week of course.weeks) {
        const date = dateInWeek(start, week, course.day);
        const range = periodRange(course.start, course.length, date, personal.slots);
        lessons.push({date, time:range.label, start:range.exact ? Date.parse(date + "T" + range.start + ":00+08:00") : null,
          period:course.start, name:course.name, room:course.room});
      }
    }
    lessons.sort((a,b) => a.date.localeCompare(b.date) || a.period - b.period);
  }
  const tasks = learningConnected && homework
    ? semesterAssignments(homework.items, personal, today).map(item =>
      ({name:item.title, course:item.course, due:dueTimestamp(item)}))
      .filter(item => item.due !== null).sort((a,b) => a.due - b.due)
    : [];
  window.CampusAccount.saveWidgets(JSON.stringify({
    lessons, tasks, school:usePersonal, learning:!!homework && learningConnected,
  }));
}

