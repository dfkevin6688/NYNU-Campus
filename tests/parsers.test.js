"use strict";

// 解析器单测：合成样本覆盖格式规则，tests/fixtures/ 里的真实抓包存在时再跑一遍。
// 运行：node --test tests/   （verify.py 会调用）

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {JSDOM} = require("jsdom");

const parsers = require("../app/src/main/assets/parsers.js");

const FIXTURES = path.join(__dirname, "fixtures");

function doc(html) {
  return new JSDOM(html).window.document;
}

function decoderFor(name) {
  const marker = path.join(FIXTURES, name.replace(/\.html$/, ".encoding"));
  if (fs.existsSync(marker)) return fs.readFileSync(marker, "utf8").trim() || "gbk";
  return name.startsWith("academic-") || name.startsWith("classroom-") ? "gbk" : "utf-8";
}

function fixture(name) {
  const file = path.join(FIXTURES, name);
  if (!fs.existsSync(file)) return null;
  const encoding = decoderFor(name);
  const html = new TextDecoder(encoding).decode(fs.readFileSync(file));
  return doc(html);
}

/* ---------- 基础文本 ---------- */

test("clean 统一全角空白并去掉所有空格", () => {
  assert.equal(parsers.clean(" 2026－2027 学年\t第一学期 "), "2026-2027学年第一学期");
  assert.equal(parsers.clean(null), "");
});

test("termKey 只认连续学年", () => {
  assert.equal(parsers.termKey("2026-2027学年第一学期"), "2026-1");
  assert.equal(parsers.termKey("2026—2027 学年 第 二 学期"), "2026-2");
  assert.equal(parsers.termKey("2026-2028学年第一学期"), "");
  assert.equal(parsers.termKey("随便一段话"), "");
});

test("courseLabel 解析 [代码] 名称，缺代码报 invalid_data", () => {
  assert.deepEqual(parsers.courseLabel("[B1001] 高等数学"), {code: "b1001", name: "高等数学"});
  assert.deepEqual(parsers.courseLabel("［B1002］  大学英语(一) "), {code: "b1002", name: "大学英语(一)"});
  assert.throws(() => parsers.courseLabel("高等数学"), (error) => error.code === "invalid_data");
});

/* ---------- 课表时间 ---------- */

test("lessonTime 解析连续周次与节次", () => {
  const lesson = parsers.lessonTime("[1-8周]星期一[1-2节]", 12);
  assert.equal(lesson.day, 1);
  assert.equal(lesson.start, 1);
  assert.equal(lesson.length, 2);
  assert.equal(lesson.rule, "1-8周");
  assert.deepEqual(lesson.weeks, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("lessonTime 处理单双周与逗号周次", () => {
  assert.deepEqual(parsers.lessonTime("[1-9周](单)星期三[3-4节]", 12).weeks, [1, 3, 5, 7, 9]);
  assert.deepEqual(parsers.lessonTime("[2-8周](双)星期日[5-6节]", 12).weeks, [2, 4, 6, 8]);
  const split = parsers.lessonTime("[1,3,5周] 星期二[3节]", 12);
  assert.deepEqual(split.weeks, [1, 3, 5]);
  assert.equal(split.length, 1);
  assert.equal(split.rule, "1,3,5周");
});

test("lessonTime 把「天」当星期日", () => {
  assert.equal(parsers.lessonTime("[1-4周]星期天[9-10节]", 12).day, 7);
});

test("lessonTime 拒绝越界与破损格式", () => {
  const invalid = (value) => assert.throws(() => parsers.lessonTime(value, 12), (error) => error.code === "invalid_data");
  invalid("[1-30周]星期一[1-2节]");
  invalid("[9-4周]星期一[1-2节]");
  invalid("[1-8周]星期一[1-30节]");
  invalid("周一第1节");
  invalid("[1-8周]星期一[0-1节]");
});

test("lessonTime 用校历节次数兜底", () => {
  assert.throws(() => parsers.lessonTime("[1-8周]星期五[10-12节]", 11), (error) => error.code === "invalid_data");
  assert.equal(parsers.lessonTime("[1-8周]星期五[10-11节]", 11).length, 2);
});

/* ---------- 成绩单 ---------- */

const GRADES = `<!doctype html><html><body>
<div class="framework">
  <table><tr><td colspan="10">学年学期：2026-2027学年第一学期</td></tr></table>
  <table>
    <tr><td>课程/环节</td><td>学分</td><td>类别</td><td>修读性质</td><td>考核方式</td>
        <td>成绩</td><td>获得学分</td><td>绩点</td><td>学分绩点</td><td>备注</td></tr>
    <tr><td>[B1001] 高等数学</td><td>4</td><td>必修</td><td>初修</td><td>考试</td>
        <td>92</td><td>4</td><td>4.2</td><td>16.8</td><td></td></tr>
    <tr><td>[B1002] 大学英语(一)</td><td>3</td><td>必修</td><td>初修</td><td>考试</td>
        <td>优秀</td><td>3</td><td>4.5</td><td>13.5</td><td></td></tr>
    <tr><td>[B1003] 体育</td><td>1</td><td>必修</td><td>初修</td><td>考查</td>
        <td>55</td><td>0</td><td>0</td><td>0</td><td>重修</td></tr>
  </table>
  <table><tr><td>修读课程环节数</td><td>3</td></tr></table>
  <div>第 1 页 共 1 页</div>
</div>
<div>学号：20260001 姓名：张同学</div>
</body></html>`;

test("gradeReport 解析课程、学期与成绩", () => {
  const items = parsers.gradeReport(doc(GRADES), "20260001");
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    term: "2026-1", code: "b1001", name: "高等数学", credits: "4", category: "必修",
    enrollment: "初修", method: "考试", grade: "92", earned: "4", points: "4.2",
    creditPoints: "16.8", notes: "",
  });
  assert.equal(items[1].grade, "优秀");
  assert.equal(items[2].notes, "重修");
});

test("gradeReport 核对学号", () => {
  assert.throws(() => parsers.gradeReport(doc(GRADES), "20260002"), (error) => error.code === "invalid_data");
});

test("gradeReport 空查询返回空数组", () => {
  const empty = doc("<html><body><div>没有检索到记录</div></body></html>");
  assert.deepEqual(parsers.gradeReport(empty, "20260001"), []);
});

test("gradeReport 页数与分页不一致时报错", () => {
  const broken = GRADES.replace("<div>第 1 页 共 1 页</div>", "<div>第 1 页 共 2 页</div>");
  assert.throws(() => parsers.gradeReport(doc(broken), "20260001"), (error) => error.code === "invalid_data");
});

test("gradeStats 只把数字成绩计入加权平均", () => {
  const items = parsers.gradeReport(doc(GRADES), "20260001");
  const stats = parsers.gradeStats(items);
  assert.equal(stats.count, 3);
  assert.equal(stats.credits, 8);
  assert.equal(stats.scored, 2);
  assert.equal(stats.weightedScore, 84.6);
  assert.equal(stats.gpa, 3.79);
  assert.equal(stats.failed, 1);
});

/* ---------- 培养方案 ---------- */

const CURRICULUM = `<!doctype html><html><body>
<table id="keywords">
  <tr><td>学年学期</td><td>课程</td><td>学分</td><td>考核方式</td><td>课程类别</td><td>总学时</td></tr>
  <tr id="tr1"><td>2026-2027学年第一学期</td><td>[B1001] 高等数学</td><td>4</td><td>考试</td><td>必修</td><td>64</td></tr>
  <tr id="tr2"><td></td><td>[B1002] 大学英语(一)</td><td>3</td><td>考试</td><td>必修</td><td>48</td></tr>
  <tr id="tr3"><td>2026-2027学年第二学期</td><td>[B1004] 线性代数</td><td>2</td><td>考查</td><td>选修</td><td>32</td></tr>
</table>
</body></html>`;

test("curriculumRows 继承上一行的学年学期", () => {
  const rows = parsers.curriculumRows(doc(CURRICULUM).getElementById("keywords"), false);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], {
    term: "2026-1", code: "b1001", name: "高等数学", credits: "4",
    method: "考试", category: "必修", hours: "64",
  });
  assert.equal(rows[1].term, "2026-1");
  assert.equal(rows[2].term, "2026-2");
  assert.equal(rows[2].method, "考查");
});

test("curriculumRows 表头改版时报错", () => {
  const broken = doc(CURRICULUM).getElementById("keywords");
  broken.rows[0].deleteCell(1);
  assert.throws(() => parsers.curriculumRows(broken, false), (error) => error.code === "invalid_data");
});

/* ---------- 空教室 ---------- */

const FREE_ROOMS = `<!doctype html><html><body>
<table><tr><td>教室</td><td>容量</td></tr>
  <tr><td>中区 中区101</td><td>120</td></tr>
  <tr><td>西区202</td><td>60</td></tr>
  <tr><td>东区303</td><td>未知</td></tr>
</table>
</body></html>`;

test("availableClassrooms 去重并按容量倒序", () => {
  const result = parsers.availableClassrooms(doc(FREE_ROOMS));
  assert.deepEqual(result.available.map((room) => room.name), ["中区101", "西区202", "东区303"]);
  assert.equal(result.available[0].capacity, "120");
  assert.equal(result.more, false);
});

test("availableClassrooms 认得「无记录」", () => {
  const empty = doc("<html><body><div>没有检索到记录</div></body></html>");
  assert.deepEqual(parsers.availableClassrooms(empty), {available: [], more: false});
});

test("availableClassrooms 结构变化时报错", () => {
  const broken = doc("<html><body><table><tr><td>教室编号</td><td>座位</td></tr></table></body></html>");
  assert.throws(() => parsers.availableClassrooms(broken), (error) => error.code === "invalid_data");
});

const ROOM_PERIODS = `<!doctype html><html><body>
<table>
  <tr><td colspan="12">空闲节次</td></tr>
  <tr><td colspan="12">表头</td></tr>
  <tr><td></td><td></td><td></td><td></td><td>第1-2节</td>
      <td></td><td style="background-color:red"></td><td></td><td></td>
      <td></td><td></td><td></td></tr>
</table>
</body></html>`;

test("classroomPeriods 标出被占用的节次", () => {
  const {schedule} = parsers.classroomPeriods(doc(ROOM_PERIODS));
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].period, "第1-2节");
  assert.deepEqual(schedule[0].unavailable, [false, true, false, false, false, false, false]);
});

/* ---------- 注入包装 ---------- */

test("注入包装让读者闭包拿到 NYNUParsers", () => {
  const source = fs.readFileSync(path.join(__dirname, "../app/src/main/assets/parsers.js"), "utf8");
  // 与 Java 侧 WebViewSyncBase.script() 的拼法一致：解析器在前，读者在后。
  const assembled = "(function(){" + source + "\nreturn ((value) => NYNUParsers.clean(value));\n})()";
  const reader = new Function("return " + assembled)();
  assert.equal(reader(" 2026－2027 学年 "), "2026-2027学年");
  assert.equal(parsers.clean, parsers.clean);
});

/* ---------- 真实抓包（有则跑，无则跳过） ---------- */

test("真实成绩单样本", (t) => {
  const page = fixture("academic-grades.html");
  if (!page) return t.skip("tests/fixtures/academic-grades.html 尚未抓取");
  const account = (parsers.bodyText(page).match(/学号[：:]\s*([\da-z-]+)/i) || [])[1];
  assert.ok(account, "样本里要保留「学号：」这一行（可脱敏成 20260001）");
  const items = parsers.gradeReport(page, account);
  assert.ok(items.length > 0);
  for (const item of items) {
    assert.match(item.term, /^\d{4}-[12]$/, "学期解析失败：" + item.name);
    assert.ok(item.code && item.name);
  }
});

test("真实课表样本", (t) => {
  const page = fixture("academic-timetable.html");
  if (!page) return t.skip("tests/fixtures/academic-timetable.html 尚未抓取");
  const cells = page.querySelectorAll(".weeklesson[id^=weekly]");
  assert.ok(cells.length > 0, "课表里没有 .weeklesson 单元格");
  let parsed = 0;
  for (const cell of cells) {
    for (const li of cell.querySelectorAll("li")) {
      const label = (li.textContent.split(/[：:]/, 1)[0] || "").trim();
      const value = (li.querySelector("b") || {}).textContent || "";
      if (label !== "上课时间") continue;
      const lesson = parsers.lessonTime(value, 12);
      assert.ok(lesson.day >= 1 && lesson.day <= 7);
      assert.ok(lesson.weeks.length > 0);
      parsed++;
    }
  }
  assert.ok(parsed > 0, "课表单元格里没有「上课时间」明细");
});

test("真实培养方案样本", (t) => {
  const page = fixture("academic-pyfa.html");
  if (!page) return t.skip("tests/fixtures/academic-pyfa.html 尚未抓取");
  const table = page.getElementById("keywords") || page.querySelector("table");
  assert.ok(table, "样本里没有 table#keywords");
  const rows = parsers.curriculumRows(table, false);
  assert.ok(rows.length > 0);
});

test("真实空教室样本", (t) => {
  const byTime = fixture("classroom-free-time.html");
  const byRoom = fixture("classroom-free-room.html");
  if (!byTime && !byRoom) return t.skip("空教室样本尚未抓取");
  if (byTime) assert.ok(Array.isArray(parsers.availableClassrooms(byTime).available));
  if (byRoom) assert.ok(Array.isArray(parsers.classroomPeriods(byRoom).schedule));
});
