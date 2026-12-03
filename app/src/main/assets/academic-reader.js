async function readAcademicData(kind, timetable, expectedAccount = "") {
  const portal = "https://vpn.nynu.edu.cn";
  const clean = (value) => value.normalize("NFKC").replace(/\s+/g, "");
  const text = (node) => node?.textContent.trim() || "";
  const termPattern = /(\d{4})\s*[-–—]\s*(\d{4})\s*学年\s*第\s*([一二12])\s*学期/;
  const termKey = (value) => {
    const match = value.match(termPattern);
    return match && Number(match[2]) === Number(match[1]) + 1
      ? match[1] + "-" + ("一1".includes(match[3]) ? "1" : "2") : "";
  };
  const course = (value) => {
    const match = value.match(/^\s*[\[［]([a-z\d]+)[\]］]\s*(.+)$/i);
    if (!match) throw new Error("教务课程缺少代码或名称");
    return {code: match[1].toLowerCase(), name: match[2].trim()};
  };
  function frames(win) {
    try {
      if (win.location.origin !== portal) return [];
      return [win, ...Array.from({length: win.length}, (_, i) => win.frames[i]).flatMap(frames)];
    } catch { return []; }
  }
  async function waitFor(get, message, ms = 12000) {
    const until = Date.now() + ms;
    do {
      const value = get();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 200));
    } while (Date.now() < until);
    throw new Error(message);
  }
  async function openMenu(label, path) {
    const button = await waitFor(() => {
      const items = frames(window).flatMap(w => [...w.document.querySelectorAll(".left-menu .menu-item")]);
      return items.find(item => text(item) === label && item.getClientRects().length);
    }, "教务平台未显示「" + label + "」");
    button.click();
    return waitFor(() => frames(window).find(w => w.location.pathname.endsWith(path)),
      "教务平台未加载「" + label + "」");
  }
  function columns(row, labels) {
    const headers = [...row?.cells || []].map(cell => clean(text(cell)));
    const indices = Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, headers.indexOf(label)]));
    return Object.values(indices).every(value => value >= 0) ? indices : null;
  }
  function matchCourses(timetable, plan) {
    const digits = {一:"1", 二:"2", 三:"3", 四:"4", 五:"5", 六:"6"};
    const nameKey = (name) => clean(name)
      .replace(/^(大学英语|大学日语)\(?([一二三四五六1-6])\)?$/, (_, language, n) => language + (digits[n] || n));
    const classes = new Map();
    for (const row of timetable.courses) {
      const code = row.code?.toLowerCase() || "";
      const key = code || nameKey(row.name);
      classes.set(key, {code, name: row.name});
    }
    const exams = new Map(), matchesByCourse = [], pending = new Set();
    for (const row of classes.values()) {
      const list = plan.filter(item => row.code ? item.code === row.code : nameKey(item.name) === nameKey(row.name));
      const matches = new Map(list.map(item => [item.code + "/" + item.method, item]));
      const item = matches.size === 1 ? matches.values().next().value : null;
      if (item) matchesByCourse.push({...item, timetableName: row.name});
      if (item?.method === "考试") exams.set(item.code, item);
      else if (!["考查", "考察"].includes(item?.method)) pending.add(row.name);
    }
    return {exams: [...exams.values()], matches: matchesByCourse, pending: [...pending]};
  }
  async function readPlan(currentTerm) {
    const page = await openMenu("培养方案", "/student/pyfa.llkc.html");
    const table = await waitFor(() => frames(page).map(w => w.document.querySelector("table#keywords"))
      .find(t => t?.rows.length > 1 && t.ownerDocument.readyState === "complete"),
      "培养方案未返回理论课程");
    if (!page.document.querySelector("#rzx:checked")) throw new Error("培养方案未选中主修");
    const keys = columns(table.rows[0], {term:"学年学期", course:"课程", credits:"学分", method:"考核方式"});
    if (!keys) throw new Error("培养方案表头有变化");
    const header = [...table.rows[0].cells].map(cell => clean(text(cell)));
    const categoryColumn = header.indexOf("课程类别"), hoursColumn = header.indexOf("总学时");
    let term = "";
    const plan = [];
    for (const row of [...table.rows].slice(1)) {
      const value = key => text(row.cells[keys[key]]);
      if (value("term")) term = termKey(value("term"));
      if (!term || !value("course")) throw new Error("培养方案课程或学期缺失");
      if (term === currentTerm) {
        plan.push({...course(value("course")), credits: value("credits"), method: clean(value("method")),
          category: text(row.cells[categoryColumn]), hours: text(row.cells[hoursColumn])});
      }
    }
    if (!plan.length) throw new Error("培养方案未返回本学期课程");
    return plan;
  }
  function parseReport(doc, account) {
    const body = doc.body.innerText;
    if (body.includes("没有检索到记录")) return [];
    const owner = body.match(/学号[：:]\s*([\da-z-]+)/i);
    if (!owner || owner[1] !== account) throw new Error("成绩单学号与当前教务账号不一致");
    const pagination = [...body.matchAll(/第\s*(\d+)\s*页\s*共\s*(\d+)\s*页/g)];
    if (!pagination.length || pagination.length !== Number(pagination[0][2]) ||
        pagination.some((match, i) => +match[1] !== i + 1 || +match[2] !== pagination.length)) {
      throw new Error("教务成绩单未返回全部页面");
    }
    const labels = {course:"课程/环节", credits:"学分", category:"类别", enrollment:"修读性质",
      method:"考核方式", grade:"成绩", earned:"获得学分", points:"绩点", creditPoints:"学分绩点", notes:"备注"};
    const pages = doc.querySelectorAll("body > .framework");
    if (pages.length !== pagination.length) throw new Error("教务成绩单页面数量不一致");
    const items = [];
    let term = "";
    for (const page of pages) {
      const before = items.length;
      let summary = false;
      for (const table of page.querySelectorAll("table")) {
        const first = table.rows[0];
        const heading = first?.cells.length === 1 ? text(first.cells[0]).match(/^学年学期[：:]\s*(.+)$/) : null;
        if (heading) term = termKey(heading[1]);
        const headers = [...first?.cells || []].map(cell => clean(text(cell)));
        if (headers.includes("修读课程环节数")) summary = true;
        if (!headers.includes(labels.course) && !headers.includes(labels.grade)) continue;
        const keys = columns(first, labels);
        if (!keys) throw new Error("教务成绩单表头有变化");
        if (!term) throw new Error("成绩单课程缺少学期");
        for (const row of [...table.rows].slice(1)) {
          if (columns(row, labels)) continue;
          const values = Object.fromEntries(Object.entries(keys).map(([key, index]) => [key, text(row.cells[index])]));
          if (!values.course || row.cells.length !== first.cells.length)
            throw new Error("成绩单含有不完整的课程记录");
          const {course: printedCourse, ...rest} = values;
          items.push({term, ...course(printedCourse), ...rest});
        }
      }
      if (!summary && items.length === before) throw new Error("成绩单有页面缺少课程记录");
    }
    if (!items.length) throw new Error("成绩单未返回可读取的课程");
    return items;
  }
  async function readGrades(account) {
    const page = await openMenu("学业成绩", "/student/xscj.stuckcj.jsp");
    const options = {sjxz1:true, zxC:true, yxcj:true, xwtg:false, fxC:false, wzC:false};
    const doc = await waitFor(() => Object.keys(options).every(id => page.document.getElementById(id)) && page.document,
      "教务成绩查询选项未加载");
    for (const [id, checked] of Object.entries(options)) {
      const field = doc.getElementById(id);
      if (!field) throw new Error("教务成绩查询选项有变化");
      if (field.checked !== checked) field.click();
      if (field.checked !== checked) throw new Error("无法应用教务成绩查询选项");
    }
    const report = doc.querySelector("#frmReport"), query = doc.querySelector("#btnQry");
    if (!report || !query) throw new Error("教务成绩查询界面未加载");
    const before = report.contentDocument;
    query.click();
    const result = await waitFor(() => {
      const result = report.contentDocument;
      return result && result !== before && result.readyState === "complete" &&
        result.location.pathname.endsWith("/student/xscj.stuckcj_data.jsp") && result;
    }, "教务成绩单未加载完成", 20000);
    const admission = result.body.innerText.match(/入学(?:日期|时间|年份|学年)\s*[：:]\s*(\d{4})/);
    return {grades: parseReport(result, account), ...(admission ? {admissionYear: +admission[1]} : {})};
  }
  try {
    if (location.origin !== portal) return {code:"login_required", error:"请重新登录学校账号"};
    const header = await waitFor(() => [...document.querySelectorAll("footer .header-user label, .header-user")]
      .map(el => text(el).match(/^\[([\da-z-]+)\]\s*([^\r\n]*)/i)).find(Boolean),
      "教务平台未显示当前学号");
    const [, account, rawName] = header;
    if (expectedAccount && expectedAccount !== account)
      return {code:"login_required", error:"教务平台仍登录着另一学校账号"};
    const schoolName = rawName.trim();
    const identity = {schoolAccount: account,
      schoolName: /^[\p{L}\p{M}][\p{L}\p{M} .·•’'-]{0,59}$/u.test(schoolName) ? schoolName : ""};
    if (kind === "identity") return identity;
    if (kind === "grades") {
      const currentTerm = termKey(document.body.innerText);
      const report = await readGrades(account);
      return {...identity, currentTerm, synced: Date.now(), ...report};
    }
    const term = timetable.term;
    try {
      return {...identity, assessment: {term, ...matchCourses(timetable, await readPlan(term))}};
    } catch (error) {
      return {...identity, assessmentError: error.message || "暂时无法读取培养方案"};
    }
  } catch (error) {
    return {code:"upstream", error: error.message || "暂时无法读取教务数据"};
  }
}
