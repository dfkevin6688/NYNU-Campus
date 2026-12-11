// 学期与作业条目的文字规则。
//
// 这些函数原先都堆在 app.js 顶部，改一次正则要滚 4000 行；抽出来以后
// tests/courses.test.js 能直接喂样本，改版时先看到红色再改。
//
// 依赖：termStart（calendar.js）。浏览器里按 <script> 顺序加载，Node 里由测试注入。

/** 「2026-2027学年第一学期」「2026秋」→「2026-1」；认不出返回空串。 */
function semesterLabel(text = "") {
  const label = (typeof text === "string" ? text : "").normalize("NFKC").replace(/[—–－]/g, "-");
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

/** 课程名归一化：去空白与学年学期后缀，教材写法差异折成一个 key。 */
function courseNameKey(text) {
  return (typeof text === "string" ? text : "").normalize("NFKC").replace(/\s+/g, "")
    .replace(/中国近现代史纲要/g, "中国近代史纲要")
    .replace(/[—–]/g, "-").toLowerCase()
    .replace(/[-_:]?\(?(?:20\d{2}年?[春秋](?:季学期|学期|季|期)?|(?:20\d{2}|\d{2})[-/](?:20\d{2}|\d{2})(?:[-/(]|学年第?)[12一二](?:学期)?)\)?$/, "");
}

/**
 * 只保留属于当前学期的作业条目。
 * 条目自带的学期优先；没有时依次看「是否本机记录的学期」「班级/课程名里的学期」
 * 「课程名是否在本学期课表里」「开始时间是否落在本学期」。
 */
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
    const key = item.course ? courseNameKey(item.course) : "";
    if (labels.length || (key && names.has(key)) ||
        (item.starts && termStart(item.starts) === start)) return [item];
    return [];
  });
}

/** 「剩余 3 天 2 小时」/「2 days left」→ {minutes, text}；认不出返回 null。 */
function homeworkCountdown(value) {
  const text = typeof value === "string" ? value.normalize("NFKC").trim() : "";
  const match = text.match(/^剩余\s*(?:(\d{1,4})\s*天)?\s*(?:(\d{1,4})\s*小时)?\s*(?:(\d{1,4})\s*分钟)?$/) ||
    text.match(/^(?:(\d{1,4})\s*days?\s*)?(?:(\d{1,4})\s*hours?\s*)?(?:(\d{1,4})\s*minutes?\s*)?(?:left|remaining)$/i);
  if (!match || !match.slice(1).some(Boolean)) return null;
  const [days, hours, minutes] = match.slice(1).map(n => Number(n || 0));
  const label = [days && days + " 天", hours && hours + " 小时", minutes && minutes + " 分钟"].filter(Boolean).join(" ");
  return {minutes: (days * 24 + hours) * 60 + minutes, text: "同步时剩余 " + (label || "0 分钟")};
}

if (typeof module === "object" && module && module.exports) {
  module.exports = {semesterLabel, courseNameKey, semesterAssignments, homeworkCountdown};
}
