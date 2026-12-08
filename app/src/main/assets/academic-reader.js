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

  function academicPrefix() {
    const jw = frames(window).find(w => { try { return w.document.querySelector(".left-menu .menu-item"); } catch { return false; } });
    if (!jw) return "";
    const match = jw.location.pathname.match(/^\/http\/[0-9a-f]+\//);
    return (match ? match[0] : jw.location.pathname.replace(/frame\/.*$/, "")) + "nysfjw/";
  }

  // KINGOSOFT pages are GBK; decode explicitly instead of trusting fetch().text().
  async function academicPage(relative) {
    const base = academicPrefix();
    if (!base) return null;
    const buffer = await new Promise(resolve => {
      const request = new XMLHttpRequest();
      request.open("GET", base + relative);
      request.responseType = "arraybuffer";
      request.timeout = 4500;
      request.onload = () => resolve(request.status === 200 ? request.response : null);
      request.onerror = request.ontimeout = () => resolve(null);
      request.send();
    });
    if (!buffer) return null;
    let html;
    try { html = new TextDecoder("gbk").decode(buffer); }
    catch { html = new TextDecoder("utf-8").decode(buffer); }
    return new DOMParser().parseFromString(html, "text/html");
  }

  function fieldValue(doc, label) {
    const pattern = new RegExp(label + "\\s*[：:]\\s*([^\\s，,；;|]{1,40})");
    const match = (doc.body ? doc.body.textContent : "").match(pattern);
    return match ? match[1] : "";
  }

  async function readIdentityDirect(account) {
    const doc = await academicPage("student/stu.xsxj.xjda.jbxx.html?menucode=S10101");
    if (!doc) return null;
    const name = fieldValue(doc, "姓名");
    const college = fieldValue(doc, "院\\(系\\)/部") || fieldValue(doc, "学院");
    const major = fieldValue(doc, "专业");
    const klass = fieldValue(doc, "班级");
    if (!name && !college) return null;
    return {schoolAccount: account, schoolName: name || college, college, major, klass};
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
  async function curriculumTable(page, allowEmpty = false) {
    return waitFor(() => frames(page).map(w => w.document.querySelector("table#keywords"))
      .find(t => t && t.rows.length >= (allowEmpty ? 1 : 2) && t.ownerDocument.readyState === "complete"),
      "培养方案未返回课程");
  }
  function curriculumRows(table, practice = false) {
    const keys = columns(table.rows[0], {term:"学年学期", course:practice ? "环节" : "课程", credits:"学分", method:"考核方式"});
    if (!keys) throw new Error("培养方案表头有变化");
    const header = [...table.rows[0].cells].map(cell => clean(text(cell)));
    const categoryColumn = header.indexOf(practice ? "环节类别" : "课程类别"), hoursColumn = header.indexOf("总学时");
    let term = "";
    return [...table.rows].slice(1).flatMap(row => {
      if (!/^tr\d+$/.test(row.id) && row.cells.length < 4) return [];
      const value = key => text(row.cells[keys[key]]);
      if (value("term")) term = termKey(value("term"));
      if (!term || !value("course")) throw new Error("培养方案课程或学期缺失");
      return [{term, ...course(value("course")), credits:value("credits"), method:clean(value("method")),
        category:text(row.cells[categoryColumn]), hours:text(row.cells[hoursColumn])}];
    });
  }
  async function readPlan(currentTerm) {
    const page = await openMenu("培养方案", "/student/pyfa.llkc.html");
    const table = await curriculumTable(page);
    if (!page.document.querySelector("#rzx:checked")) throw new Error("培养方案未选中主修");
    const plan = curriculumRows(table).filter(item => item.term === currentTerm).map(({term, ...item}) => item);
    if (!plan.length) throw new Error("培养方案未返回本学期课程");
    return plan;
  }
  async function curriculumTab(label, path) {
    const tab = await waitFor(() => frames(window).flatMap(w => [...w.document.querySelectorAll("#serviceTab a")])
      .find(item => text(item) === label), "教务平台未显示「" + label + "」");
    const previous = frames(window).find(w => w.location.pathname.endsWith(path))?.document;
    tab.click();
    return waitFor(() => frames(window).find(w => w.location.pathname.endsWith(path) &&
      w.document !== previous && w.document.readyState === "complete"), "培养方案页面未加载");
  }
  async function selectCurriculum(page, year, own) {
    const doc = page.document;
    const input = await waitFor(() => doc.querySelector("#rzx:checked") && doc.querySelector("#nj_"),
      "培养方案筛选项未加载");
    const original = +(input.value || input.textContent);
    if (!Number.isSafeInteger(original) || year >= original || original - year > 6) throw new Error("无法切换到大四年级");
    const down = doc.querySelector("#btnsmartdown");
    if (down) {
      for (let n = original; n > year; n--) down.click();
    } else {
      input.value = String(year);
      input.dispatchEvent(new page.Event("input", {bubbles:true}));
      input.dispatchEvent(new page.Event("change", {bubbles:true}));
    }
    if (+(input.value || input.textContent) !== year) throw new Error("教务年级切换未生效");
    const set = async (selector, expected) => {
      const {control, option} = await waitFor(() => {
        const control = doc.querySelector(selector);
        const options = [...control?.options || []];
        const code = text(expected).match(/^\[([^\]]+)\]/)?.[1];
        const matching = options.filter(item => code
          ? text(item).match(/^\[([^\]]+)\]/)?.[1] === code
          : clean(text(item)) === clean(text(expected)));
        return matching.length === 1 && {control, option:matching[0]};
      }, "该年级未提供对应" + (selector === "#sel_yxb" ? "学院" : selector === "#sel_zy" ? "专业" : "方向") + "的培养方案", 4000);
      control.value = option.value;
      control.dispatchEvent(new page.Event("change", {bubbles:true}));
    };
    await set("#sel_yxb", own.department);
    await set("#sel_zy", own.majorOption);
    if (own.direction) await set("#sel_zyfx", own.direction);
    return queryCurriculum(page);
  }
  async function queryCurriculum(page) {
    const doc = page.document;
    const before = doc.querySelector("#frmReport")?.contentDocument;
    const button = doc.querySelector("#btnQry");
    if (!before || !button) throw new Error("教务检索按钮不可用");
    button.click();
    const result = await waitFor(() => {
      const loaded = doc.querySelector("#frmReport")?.contentDocument;
      return loaded && loaded !== before && loaded.readyState === "complete" && loaded.querySelector("#keywords");
    }, "检索未返回培养方案，请稍后重试", 12000);
    return result;
  }
  async function readCurriculum() {
    const current = termKey(document.body.innerText);
    const theory = await openMenu("培养方案", "/student/pyfa.llkc.html");
    await curriculumTable(theory);
    const field = key => theory.document.querySelector(key);
    await waitFor(() => field("#rzx:checked") && field("#sel_zy")?.value,
      "培养方案未加载本人的主修专业");
    const own = {
      year: +(field("#nj_")?.value || field("#nj_")?.textContent),
      department: field("#sel_yxb")?.selectedOptions[0],
      majorOption: field("#sel_zy")?.selectedOptions[0],
      major: text(field("#sel_zy")?.selectedOptions[0]).replace(/^\[[^\]]+\]\s*/, ""),
      direction: field("#sel_zyfx")?.value ? field("#sel_zyfx").selectedOptions[0] : null,
    };
    if (!Number.isInteger(own.year) || own.year < 2000 || own.year > 2100 || !own.department || !own.majorOption || !own.major)
      throw new Error("教务平台未确认当前年级和专业");
    const courses = curriculumRows(await queryCurriculum(theory));
    if (!courses.length || !courses.some(row => +row.term.slice(0, 4) === own.year)) throw new Error("未读取到本人的培养方案");
    let practiceIssue = "";
    try {
      const practice = await curriculumTab("实践环节", "/student/pyfa.sjhj.html");
      await curriculumTable(practice, true);
      const practiceTable = await queryCurriculum(practice);
      courses.push(...curriculumRows(practiceTable, true));
    } catch (error) { practiceIssue = error.message; }
    const seniorYear = +current.slice(0, 4) - 3;
    let senior = [], reference = [], seniorIssue = "";
    if (seniorYear === own.year) {
      senior = courses.filter(row => +row.term.slice(0, 4) === seniorYear + 3);
    } else if (seniorYear >= 2000 && seniorYear < own.year) {
      try {
        const page = await curriculumTab("理论课程", "/student/pyfa.llkc.html");
        const all = curriculumRows(await selectCurriculum(page, seniorYear, own));
        if (!all.some(row => +row.term.slice(0, 4) === seniorYear)) throw new Error("返回的培养方案年级无法确认");
        reference = all;
        senior = reference.filter(row => +row.term.slice(0, 4) === seniorYear + 3);
        if (!senior.length) throw new Error("该年级未返回大四课程");
      } catch (error) { seniorIssue = error.message; }
    } else seniorIssue = "暂无法确认同专业大四年级";
    return {curriculum:{year:own.year, major:own.major, courses, practiceIssue, seniorYear, senior, reference, seniorIssue}};
  }
  function bodyText(doc) {
    try { return doc.body.innerText || doc.body.textContent || ""; }
    catch { return ""; }
  }

  function parseReport(doc, account) {
    const body = bodyText(doc);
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
    // The form navigates the result frame without necessarily changing its src attribute.
    const result = await waitFor(() => {
      const frame = report.contentDocument;
      return frame && frame !== before && frame.readyState === "complete" &&
        frame.location.pathname.endsWith("/student/xscj.stuckcj_data.jsp") && frame;
    }, "教务成绩单未加载完成", 20000);
    const admission = bodyText(result).match(/入学(?:日期|时间|年份|学年)\s*[：:]\s*(\d{4})/);
    return {grades: parseReport(result, account), ...(admission ? {admissionYear: +admission[1]} : {})};
  }

  async function readClassrooms(query) {
    if (!["time", "room"].includes(query?.mode) ||
        !["filters", "rooms", "search"].includes(query.op)) throw new Error("空教室查询条件有误");
    const byRoom = query.mode === "room";
    const stem = byRoom ? "dykb.fjsickkxzcjc" : "dykb.fzcjcckkxjsi";
    const base = academicPrefix();
    if (!base) throw new Error("教务查询入口未加载");
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:absolute;left:-2000px;width:1200px;height:800px;border:0";
    frame.setAttribute("aria-hidden", "true");
    frame.src = base + "kbbp/" + stem + ".html?menucode=" + (byRoom ? "SB12" : "SB11");
    document.body.append(frame);
    try {
      const doc = await waitFor(() => {
        const loaded = frame.contentDocument;
        const term = loaded?.getElementById("xnxq");
        const campus = loaded?.getElementById("selXQ");
        return loaded?.readyState === "complete" && loaded.getElementById("btnQry") &&
          term?.options.length && [...(campus?.options || [])].some(o => o.value) && loaded;
      }, "学校空教室查询页面未加载");
      const get = id => doc.getElementById(id);
      const options = id => [...(get(id)?.options || [])].filter(o => o.value && text(o))
        .slice(0, 300).map(o => [o.value, text(o)]);
      function select(id, value, label) {
        const control = get(id);
        if (!control || typeof value !== "string" || ![...control.options].some(o => o.value === value)) {
          throw new Error("学校系统没有所选" + label + "，请重新选择");
        }
        if (control.value === value) return;
        control.value = value;
        control.dispatchEvent(new frame.contentWindow.Event("change", {bubbles:true}));
      }
      if (query.term) select("xnxq", query.term, "学期");
      if (query.campus) select("selXQ", query.campus, "校区");
      const buildingId = byRoom ? "selLF" : "sel_lf";
      // The school's campus selector can rebuild the building options.
      await waitFor(() => options(buildingId).length, "学校未返回该校区的教学楼");
      if (query.op === "filters") return {
        defaultTerm:get("xnxq").value,
        terms:options("xnxq"), campuses:options("selXQ"), buildings:options(buildingId), types:options("selJSLX")
      };
      if (query.building) select(buildingId, query.building, "教学楼");
      if (byRoom) {
        if (!query.building) throw new Error("请先选择教学楼");
        const rooms = await waitFor(() => {
          const list = options("selJSI");
          return list.length ? list : null;
        }, "学校未返回该教学楼的教室", 6000);
        if (query.op === "rooms") return {rooms};
        select("selJSI", query.room, "教室");
      }
      if (query.op !== "search" || !/^(?:[1-9]|[12]\d|30)$/.test(query.week)) {
        throw new Error("请选择有效周次");
      }
      get("txtZC").value = query.week;
      if (!byRoom) {
        if (!/^[1-7]$/.test(query.day) || !/^(?:[1-9]|1[0-2])$/.test(query.from) ||
            !/^(?:[1-9]|1[0-2])$/.test(query.to) || Number(query.from) > Number(query.to)) {
          throw new Error("请选择有效的星期和起止节次");
        }
        select("selZ", query.day, "起始星期");
        select("selZ2", query.day, "结束星期");
        const periods = Array.from({length:Number(query.to) - Number(query.from) + 1}, (_, i) => Number(query.from) + i);
        get("selDJ").value = periods.join(",");
        get("hidDJ").value = periods.join(",");
        if (query.type) select("selJSLX", query.type, "教室类型");
        if (get("chkBHSZWLYDJS")) get("chkBHSZWLYDJS").checked = true;
      } else {
        get("rad_xj")?.click();
        if (get("lyjc")) get("lyjc").checked = true;
      }
      const report = get("frmReport");
      if (!report) throw new Error("学校空教室结果框未加载");
      get("btnQry").click();
      const result = await waitFor(() => {
        const loaded = report.contentDocument;
        return loaded?.readyState === "complete" && loaded.location.pathname.endsWith("/" + stem + "_data.jsp") && loaded;
      }, "学校尚未返回空教室查询结果", 16000);
      return byRoom ? classroomPeriods(result) : availableClassrooms(result);
    } finally {
      frame.remove();
    }
  }

  function availableClassrooms(doc) {
    const tables = [...doc.querySelectorAll("table")].filter(t => {
      const cells = t.rows[0]?.cells;
      return text(cells?.[0]) === "教室" && text(cells?.[1]) === "容量";
    });
    const reportText = doc.body?.innerText || "";
    if (!tables.length && !/空闲教室一览表|无符合条件|没有.*空闲教室|无记录/.test(reportText)) {
      throw new Error("学校返回的空教室列表格式有变化");
    }
    const rooms = new Map();
    for (const table of tables) {
      for (const row of [...table.rows].slice(1)) {
        for (let i = 0; i + 1 < row.cells.length; i += 2) {
          const name = text(row.cells[i]).replace(/^(\S+)\s+(?=\1)/, "").replace(/\s+/g, " ");
          const capacity = text(row.cells[i + 1]);
          if (name && name.length <= 100) rooms.set(name, {name, capacity});
        }
      }
    }
    return {available:[...rooms.values()].slice(0, 1000), more:rooms.size > 1000};
  }

  function classroomPeriods(doc) {
    const table = [...doc.querySelectorAll("table")].find(t => text(t.rows[0]).includes("空闲节次"));
    if (!table) {
      if (/无符合条件|无记录|未查到/.test(doc.body?.innerText || "")) return {schedule:[]};
      throw new Error("学校返回的教室节次格式有变化");
    }
    const schedule = [];
    for (const row of [...table.rows].slice(2)) {
      const cells = [...row.cells];
      if (cells.length !== 12 && cells.length !== 8) continue;
      const period = text(cells.at(-8));
      const unavailable = cells.slice(-7).map(c => c.style.backgroundColor === "red");
      schedule.push({period, unavailable});
    }
    return {schedule};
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
    if (kind === "identity-basic") return identity;
    if (kind === "identity") {
      try {
        const direct = await readIdentityDirect(account);
        if (direct) return {...identity, ...direct};
      } catch {}
      return identity;
    }
    if (kind === "classroom") return {...identity, classroom:await readClassrooms(timetable)};
    if (kind === "curriculum") return {...identity, synced:Date.now(), ...await readCurriculum()};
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
