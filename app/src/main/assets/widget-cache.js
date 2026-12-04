"use strict";

function timetableWidgetSnapshot(source, referenceDate) {
  const lessons = [];
  const school = !!source?.startOfTerm && Array.isArray(source.courses);
  const term = school ? source.startOfTerm : "";
  const covered = school ? (source.version === 2 ? source.covered : [source.week]) : [];
  // Keep Monday through the rest of the stored term so the widgets stay useful offline.
  const ref = dayNumber(referenceDate);
  const monday = ref - ((ref + 3) % 7 + 7) % 7;
  if (school) {
    for (const course of source.courses) {
      for (const w of (source.version === 2 ? course.weeks : [source.week])) {
        const date = dateInWeek(term, w, course.day);
        if (dayNumber(date) < monday) continue;
        const range = periodRange(course.start, course.length, date, source.slots);
        const stamp = range.start ? Date.parse(date + "T" + range.start + ":00+08:00") : NaN;
        lessons.push({date, start:Number.isFinite(stamp) ? stamp : 0, time:range.label,
          from:course.start, to:course.start + course.length - 1,
          name:course.name.trim(), room:(course.room || "").trim().slice(0, 100)});
      }
    }
  }
  return {school, term, covered, lessons};
}

function saveWidgets() {
  if (!nativeApp || typeof window.CampusAccount?.saveWidgets !== "function") return;
  // Only the active account's schedule is copied. No account identifiers or homework.
  const source = usePersonal && personal?.schoolLogin && personal.schoolAccount === activeSchoolAccount ? personal : null;
  window.CampusAccount.saveWidgets(JSON.stringify(timetableWidgetSnapshot(source, zhDate())));
}
