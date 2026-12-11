"use strict";

// 学期 / 课程名 / 作业倒计时的规则测试。
// app/src/main/assets/courses.js 是普通脚本（浏览器里直接定义全局函数），
// 这里用 new Function 注入 termStart，避免在测试进程里留下全局变量。

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(path.join(__dirname, "../app/src/main/assets/courses.js"), "utf8");

// 与 calendar.js 的 2026-2027 学年一致：秋季 2026-09-07，春季 2027-02-22。
function termStart(iso) {
  if (!iso) return null;
  for (const start of ["2026-09-07", "2027-02-22"]) {
    const gap = (Date.parse(iso + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000;
    if (gap >= 0 && gap < 140) return start;
  }
  return null;
}

function load() {
  const factory = new Function("termStart", SOURCE + `
    return {semesterLabel, courseNameKey, semesterAssignments, homeworkCountdown};`);
  return factory(termStart);
}

const {semesterLabel, courseNameKey, semesterAssignments, homeworkCountdown} = load();

test("semesterLabel 认学年学期写法", () => {
  assert.equal(semesterLabel("2026-2027学年第一学期"), "2026-1");
  assert.equal(semesterLabel("2026-2027 学年第 2 学期"), "2026-2");
  assert.equal(semesterLabel("作业（2026-2027-1）"), "2026-1");
  assert.equal(semesterLabel("26-27学年第1学期"), "2026-1");
});

test("semesterLabel 认春秋简写", () => {
  assert.equal(semesterLabel("2026秋季学期"), "2026-1");
  assert.equal(semesterLabel("2027年春季"), "2026-2");
});

test("semesterLabel 不可识别时返回空串", () => {
  assert.equal(semesterLabel(""), "");
  assert.equal(semesterLabel("第 3 周作业"), "");
  assert.equal(semesterLabel("2026-2028学年第一学期"), "");
});

test("courseNameKey 折掉空白、全角与学期后缀", () => {
  assert.equal(courseNameKey("大学 英语（一）"), "大学英语(一)");
  assert.equal(courseNameKey("高等数学（2026秋季学期）"), "高等数学");
  assert.equal(courseNameKey("高等数学 2026-2027-1"), "高等数学");
  assert.equal(courseNameKey("中国近现代史纲要"), "中国近代史纲要");
  assert.equal(courseNameKey("Python 程序设计"), "python程序设计");
});

test("homeworkCountdown 解析中文剩余时间", () => {
  assert.deepEqual(homeworkCountdown("剩余 3 天 2 小时"), {minutes: 4440, text: "同步时剩余 3 天 2 小时"});
  assert.deepEqual(homeworkCountdown("剩余 45 分钟"), {minutes: 45, text: "同步时剩余 45 分钟"});
  assert.equal(homeworkCountdown("剩余 0 分钟").minutes, 0);
});

test("homeworkCountdown 解析英文剩余时间", () => {
  assert.equal(homeworkCountdown("2 days 3 hours left").minutes, 3060);
  assert.equal(homeworkCountdown("15 minutes remaining").minutes, 15);
});

test("homeworkCountdown 拒绝非倒计时文本", () => {
  assert.equal(homeworkCountdown("截止 2026-12-20 23:59"), null);
  assert.equal(homeworkCountdown(""), null);
  assert.equal(homeworkCountdown(null), null);
});

const TIMETABLE = {
  version: 2,
  startOfTerm: "2026-09-07",
  courses: [{name: "高等数学"}, {name: "大学英语（一）"}],
};

test("semesterAssignments 优先用条目自带的学期", () => {
  const items = [
    {title: "2026-2027学年第一学期 作业", course: "别的课"},
    {title: "2025-2026学年第二学期 作业", course: "高等数学"},
  ];
  const kept = semesterAssignments(items, TIMETABLE, "2026-10-08");
  assert.equal(kept.length, 1);
  assert.equal(kept[0].title, "2026-2027学年第一学期 作业");
});

test("semesterAssignments 用本学期课表兜住无学期条目", () => {
  const items = [
    {title: "第三章习题", course: "高等数学"},
    {title: "第一章习题", course: "线性代数"},
  ];
  const kept = semesterAssignments(items, TIMETABLE, "2026-10-08");
  assert.deepEqual(kept.map(item => item.title), ["第三章习题"]);
});

test("semesterAssignments 没课时表也没学期时保留开始时间在本学期的条目", () => {
  const items = [
    {title: "实验报告", starts: "2026-09-20"},
    {title: "实验报告", starts: "2026-03-01"},
  ];
  const kept = semesterAssignments(items, null, "2026-10-08");
  assert.equal(kept.length, 1);
  assert.equal(kept[0].starts, "2026-09-20");
});

test("semesterAssignments 校历之外返回空数组", () => {
  assert.deepEqual(semesterAssignments([{title: "作业"}], TIMETABLE, "2030-01-01"), []);
});
