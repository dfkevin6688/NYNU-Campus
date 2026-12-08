const classrooms = (() => {
  const days = ["一", "二", "三", "四", "五", "六", "日"];
  const numbers = n => Array.from({length:n}, (_, i) => [String(i + 1), String(i + 1)]);
  const defaultQuery = () => ({
    mode:"time", term:"", campus:"1", building:"", room:"", type:"",
    week:String(semesterWeek(zhDate()) || 1), day:String(new Date(dayNumber(zhDate()) * DAY).getUTCDay() || 7),
    from:"1", to:"2"
  });
  let account, criteria, filters, rooms, result, issue, requested;
  let needsLogin = false;

  function reset() {
    account = activeSchoolAccount;
    criteria = defaultQuery();
    filters = rooms = result = requested = null;
    issue = "";
    needsLogin = false;
  }
  const supported = () => nativeApp && typeof window.CampusAccount?.connect === "function";
  const card = () => supported() ? todayUtilityCard("空教室", "pin",
    '<p class="today-mini-empty">按时间找教室，或查看指定教室的空闲节次</p>',
    "go-classroom", "查询教室", "", "classroom") : "";

  function request(op) {
    if (connection) return;
    if (!validSchoolAccount(activeSchoolAccount) || needsLogin) { openSchoolLogin(); return; }
    if (op === "search" && criteria.mode === "time" && Number(criteria.from) > Number(criteria.to)) {
      issue = "结束节次须大于或等于起始节次";
      render();
      return;
    }
    issue = "";
    result = null;
    requested = {op, ...criteria};
    void runAccount("classroom", null, true, false, false, false, null, requested);
  }
  function accept(data) {
    if (data?.schoolAccount !== account || !requested) throw new Error("空教室查询账号已变更，请重试");
    const returned = data.classroom;
    if (requested.op === "filters" && Array.isArray(returned?.terms) && Array.isArray(returned?.buildings)) {
      filters = returned;
      if (!filters.terms.some(([id]) => id === criteria.term)) criteria.term = filters.defaultTerm;
    } else if (requested.op === "rooms" && Array.isArray(returned?.rooms)) {
      rooms = returned.rooms;
    } else if (requested.op === "search" &&
        (Array.isArray(returned?.available) || Array.isArray(returned?.schedule))) {
      result = returned;
    } else throw new Error("学校返回的查询结果格式有变化");
  }
  function fail(message, auth) {
    issue = message;
    needsLogin = auth;
  }
  function change(field, value) {
    if (connection || !Object.hasOwn(criteria, field)) return;
    criteria[field] = value;
    issue = "";
    result = null;
    if (field === "campus" || field === "term") {
      criteria.building = criteria.room = "";
      rooms = filters = null;
      request("filters");
    } else if (field === "building" && criteria.mode === "room") {
      criteria.room = "";
      rooms = null;
      if (value) request("rooms");
      else render();
    } else render();
  }
  function action(key) {
    if (connection) return;
    if (key === "refresh") {
      request(requested?.op || "filters");
      return;
    }
    if (key !== "time" && key !== "room") return;
    if (criteria.mode === key) return;
    criteria.mode = key;
    criteria.building = criteria.room = "";
    filters = rooms = null;
    request("filters");
  }
  function labelFor(list, key) {
    return list?.find(([id]) => id === key)?.[1] || "";
  }
  function select(label, name, values, empty) {
    return '<label>' + esc(label) + '<select name="' + name + '"' +
      (connection ? ' disabled' : '') + '>' +
      (empty == null ? "" : '<option value="">' + esc(empty) + '</option>') +
      values.map(([id, label]) => '<option value="' + esc(id) + '"' +
        (criteria[name] === id ? ' selected' : '') + '>' + esc(label) + '</option>').join("") + '</select></label>';
  }
  function renderResult() {
    if (!result) return "";
    if (result.available) {
      return '<section class="card classroom-results"><h2>找到 ' + result.available.length +
        (result.more ? "＋" : "") + ' 间空教室</h2>' + (result.available.length
          ? '<ul class="lib-personal-list">' + result.available.map(row => '<li><strong>' +
            esc(row.name) + '</strong>' + (/^\d+$/.test(row.capacity) ? '<small>' +
            esc(row.capacity) + ' 座</small>' : '') + '</li>').join("") + '</ul>'
          : '<p>这个时段没有符合条件的教室。</p>') + '</section>';
    }
    const room = labelFor(rooms, criteria.room)?.replace(/\[.*$/, "");
    return '<section class="card classroom-results"><h2>' + esc(room || "教室空闲节次") +
      '</h2><p>第 ' + esc(criteria.week) + ' 周 · ✓ 空闲 · — 不可用</p>' + (result.schedule.length
        ? '<table class="classroom-timetable"><thead><tr><th scope="col">节次</th>' +
          days.map(day => '<th scope="col">' + day + '</th>').join("") + '</tr></thead><tbody>' +
          result.schedule.map(row => '<tr><th scope="row">' + esc(row.period) + '</th>' +
            row.unavailable.map(blocked => blocked
              ? '<td aria-label="不可用">—</td>' : '<td class="classroom-free" aria-label="空闲">✓</td>').join("") +
            '</tr>').join("") + '</tbody></table>' : '<p>学校没有返回该周的节次记录。</p>') + '</section>';
  }
  function page() {
    if (!criteria || account !== activeSchoolAccount) reset();
    const loggedIn = validSchoolAccount(account) && !needsLogin;
    const waiting = connection === "classroom";
    const byRoom = criteria.mode === "room";
    const head = btn("‹ 返回今天", "go-home", "tinybtn academic-back") + title("空教室", "学校教务平台");
    if (!loggedIn) return head + '<section class="card"><p>' +
      esc(issue || "登录校园账号后可以查询空教室。") + '</p>' + btn("登录校园账号", "classroom-refresh") + '</section>';
    const modes = '<div class="curriculum-tabs classroom-modes" role="group" aria-label="查询方式">' +
      [["time", "按时间找教室"], ["room", "按教室看空闲"]].map(([key, label]) =>
        '<button type="button" class="tinybtn" data-act="classroom-' + key + '" aria-pressed="' +
        (criteria.mode === key) + '"' + (connection ? " disabled" : "") + '>' + label + '</button>').join("") + '</div>';
    const status = waiting ? "正在查询学校教务…" : issue;
    const statusHtml = status ? '<p role="status" class="foot">' + esc(status) + '</p>' : "";
    if (!filters) return head + modes + '<section class="card">' + statusHtml +
      (waiting ? "" : btn("加载查询条件", "classroom-refresh")) + '</section>';
    const fields = select("学期","term",filters.terms) + select("校区","campus",filters.campuses) +
      select("教学楼","building",filters.buildings,byRoom ? "请选择教学楼" : "全部教学楼") +
      select("周次","week",numbers(30)) + (byRoom ? select("教室","room",rooms || [],
        criteria.building ? "请选择教室" : "请先选择教学楼") :
      select("星期","day",days.map((day,i) => [String(i + 1), "星期" + day])) +
      select("教室类型","type",filters.types,"所有类型") + select("起始节次","from",numbers(12)) +
      select("结束节次","to",numbers(12)));
    return head + modes + '<form class="card classroom-form">' + fields +
      '<div class="classroom-submit">' + statusHtml +
      '<button type="submit" class="primary"' + (connection || (byRoom && !criteria.room) ? " disabled" : "") +
      '>查询</button>' + (issue && requested?.op !== "search" ? btn("重试", "classroom-refresh", "tinybtn") : "") +
      '</div></form>' + renderResult();
  }
  function enter() {
    if (!criteria || account !== activeSchoolAccount) reset();
    if (!loginRequired.has("school")) needsLogin = false;
    if (validSchoolAccount(account) && !filters) request("filters");
  }
  return {card, page, enter, change, request, accept, fail, action, reset};
})();
