const classrooms = (() => {
  const days = ["一", "二", "三", "四", "五", "六", "日"];
  const catalogKey = "nynu-classroom-catalog-v2";
  const numbers = n => Array.from({length:n}, (_, i) => [String(i + 1), String(i + 1)]);
  let account, criteria, result, issue, requested;
  const catalogs = {...classroomCatalogSeed, ...readAcademicCache(catalogKey)};
  const latestTerm = () => Object.keys(catalogs).sort().at(-1) || "";
  let needsLogin = false;
  const catalog = () => catalogs[criteria.term];
  const filterOptions = () => catalog() || catalogs[latestTerm()];
  const campusCatalog = () => catalog()?.campuses[criteria.campus];
  const roomCatalog = () => campusCatalog()?.roomCatalog;
  const roomBuilding = () => roomCatalog()?.buildings.find(item => item.id === criteria.building);
  const defaultCampus = options => options?.find(([id]) => id === "1")?.[0] || options?.[0]?.[0] || "";
  const canSearch = () => !!criteria.campus && (criteria.mode === "room" ?
    !!criteria.room : !!campusCatalog()?.timeCatalog);

  function reset() {
    account = activeSchoolAccount;
    const term = latestTerm();
    const campus = defaultCampus(catalogs[term]?.campusOptions);
    const maxWeek = Number(catalogs[term]?.campuses[campus]?.roomCatalog?.termWeeks || 30);
    criteria = {
      mode:"time", term, campus, building:"", room:"", type:"",
      week:String(Math.min(semesterWeek(zhDate()) || 1, maxWeek)),
      day:String(new Date(dayNumber(zhDate()) * DAY).getUTCDay() || 7), from:"1", to:"2",
    };
    result = requested = null;
    issue = "";
    needsLogin = false;
  }
  const supported = () => nativeApp && typeof window.CampusAccount?.connect === "function";
  const card = () => supported() ? todayUtilityCard("空教室", "pin",
    '<p class="today-mini-empty">按时间找教室，或查看指定教室的空闲节次</p>',
    "go-classroom", "查询教室", "", "classroom") : "";

  function request(op) {
    if (connection) return;
    if (!validSchoolAccount(activeSchoolAccount) || (needsLogin && op !== "catalog")) { openSchoolLogin(); return; }
    if (op === "search" && !canSearch()) return;
    if (op === "search" && criteria.mode === "time" && Number(criteria.from) > Number(criteria.to)) {
      issue = "结束节次须大于或等于起始节次";
      render();
      return;
    }
    issue = "";
    result = null;
    requested = op === "catalog" ? {op, mode:"room", term:criteria.term} : {op, ...criteria};
    if (op === "search" && criteria.mode === "room") {
      requested.termWeeks = roomCatalog()?.termWeeks;
    }
    void runAccount("classroom", null, true, false, false, false, null, requested);
  }
  function accept(data) {
    if (data?.schoolAccount !== account || !requested) throw new Error("空教室查询账号已变更，请重试");
    const returned = data.classroom;
    if (requested.op === "catalog" && returned?.catalog &&
        (!requested.term || returned.catalog.term === requested.term)) {
      saveCatalog(returned.catalog);
    } else if (requested.op === "search" &&
        (Array.isArray(returned?.available) || Array.isArray(returned?.schedule))) {
      result = returned;
    } else throw new Error("学校返回的查询结果格式有变化");
    needsLogin = false;
  }
  function saveCatalog({term, terms, campusOptions, campuses:incoming}) {
    if (!terms?.some(([id]) => id === term) || !campusOptions?.length) {
      throw new Error("学校未返回完整的学期和校区选项");
    }
    const byCampus = {};
    let confirmedBuildings = 0, roomCount = 0, unconfirmedBuildings = 0, incompleteCampuses = 0;
    for (const [id] of campusOptions) {
      const previous = catalogs[term]?.campuses[id];
      const incomingCampus = incoming?.[id];
      const room = incomingCampus?.roomCatalog;
      const time = incomingCampus?.timeCatalog;
      if (!room || !time) incompleteCampuses++;
      if (room) {
        const previousBuildings = new Map(previous?.roomCatalog?.buildings.map(item => [item.id, item.rooms]));
        for (const item of room.buildings) {
          if (Array.isArray(item.rooms)) {
            confirmedBuildings++;
            roomCount += item.rooms.length;
          } else {
            unconfirmedBuildings++;
            item.rooms = previousBuildings.get(item.id) ?? null;
          }
        }
      }
      byCampus[id] = {roomCatalog:room || previous?.roomCatalog, timeCatalog:time || previous?.timeCatalog};
    }
    const updated = {...catalogs, [term]:{terms, campusOptions, campuses:byCampus}};
    try { localStorage.setItem(catalogKey, JSON.stringify(updated)); }
    catch { throw new Error("教室目录未能保存，请检查应用存储后重试"); }
    catalogs[term] = updated[term];
    criteria.term = term;
    if (criteria.mode === "time" && !labelFor(campusOptions, criteria.campus)) criteria.campus = defaultCampus(campusOptions);
    criteria.week = String(Math.min(Number(criteria.week), Number(roomCatalog()?.termWeeks || 30)));
    for (const [, name, values] of fields()) {
      if (criteria[name] && !labelFor(values, criteria[name])) criteria[name] = name === "week" ? "1" : "";
    }
    issue = "本次确认 " + confirmedBuildings + " 栋、收录 " + roomCount + " 间教室" +
      (unconfirmedBuildings ? "，" + unconfirmedBuildings + " 栋未确认" : "") +
      (incompleteCampuses ? "，" + incompleteCampuses + " 个校区的筛选项更新不完整" : "");
  }
  function fail(message, auth) {
    issue = message;
    needsLogin = auth;
  }
  const canEdit = () => !connection;
  function change(field, value) {
    if (!canEdit() || !Object.hasOwn(criteria, field)) return;
    criteria[field] = value;
    issue = "";
    result = null;
    if (field === "campus" || field === "term") {
      criteria.building = criteria.room = criteria.type = "";
      criteria.week = String(Math.min(Number(criteria.week), Number(roomCatalog()?.termWeeks || 30)));
    } else if (field === "building") criteria.room = "";
    render();
  }
  function action(key) {
    if (key.startsWith("open-")) { openPicker(key.slice(5)); return; }
    if (/^pick-\d+$/.test(key)) { pick(Number(key.slice(5))); return; }
    if (connection) return;
    if (key === "catalog") { request("catalog"); return; }
    if (key === "login") { openSchoolLogin(); return; }
    if (key !== "time" && key !== "room") return;
    if (criteria.mode === key) return;
    criteria.mode = key;
    if (key === "room") criteria.campus = "";
    else if (!criteria.campus) criteria.campus = defaultCampus(filterOptions()?.campusOptions);
    criteria.building = criteria.room = "";
    result = requested = null;
    issue = "";
    render();
  }
  function labelFor(list, key) {
    return list?.find(([id]) => id === key)?.[1] || "";
  }
  function fields() {
    const byRoom = criteria.mode === "room";
    const room = roomCatalog();
    const time = campusCatalog()?.timeCatalog;
    const roomList = roomBuilding()?.rooms;
    const schoolTerms = filterOptions()?.terms || [];
    const schoolCampuses = filterOptions()?.campusOptions || [];
    const schoolBuildings = byRoom ? room?.buildings.map(item => [item.id, item.name]) : time?.buildings;
    let roomPlaceholder = "请先选择教学楼";
    if (criteria.building) {
      roomPlaceholder = !room ? "请先准备目录" : !roomList ? "此楼教室尚未确认" :
        roomList.length ? "请选择教室" : "此楼暂无可查教室";
    }
    const common = [
      ["学期", "term", schoolTerms, "学校当前学期"],
      ["校区", "campus", schoolCampuses, schoolCampuses.length ? "请选择校区" : "请先准备目录"],
      ["教学楼", "building", schoolBuildings || [],
        !criteria.campus ? "请先选择校区" : schoolBuildings ? byRoom ? "请选择教学楼" : "全部教学楼" : "目录尚未收录"],
      ["周次", "week", numbers(Number(room?.termWeeks || 30))]
    ];
    return byRoom ?
      [...common, ["教室", "room", roomList || [], roomPlaceholder]] :
      [...common, ["星期", "day", days.map((day, i) => [String(i + 1), "星期" + day])],
        ["教室类型", "type", time?.types || [], time ? "所有类型" : "目录尚未收录"], ["起始节次", "from", numbers(12)],
        ["结束节次", "to", numbers(12)]];
  }
  function fieldButton([label, name, values, empty]) {
    return '<button type="button" class="classroom-field" data-act="classroom-open-' + name +
      '" aria-haspopup="dialog"' + (!canEdit() || !choices([label, name, values, empty]).length ? " disabled" : "") +
      '><span class="classroom-field-label">' + esc(label) + '</span><span class="classroom-field-value">' +
      '<span>' + esc(labelFor(values, criteria[name]) || empty || "请选择") + '</span>' +
      icon("arrow") + '</span></button>';
  }
  function choices([, name, values, empty]) {
    const optional = name === "type" || (name === "building" && criteria.mode === "time");
    return optional ? [["", empty], ...values] : values;
  }
  function openPicker(name) {
    const field = fields().find(([, key]) => key === name);
    if (!field || !canEdit()) return;
    const list = choices(field);
    if (!list.length) return;
    const items = list.map(([id, label], index) => {
      const selected = criteria[name] === id;
      return '<button type="button" class="classroom-option" data-act="classroom-pick-' + index +
        '" aria-pressed="' + selected + '"><span>' + esc(label) + '</span>' +
        (selected ? '<span aria-hidden="true">✓</span>' : '') + '</button>';
    }).join("");
    $("sheet").innerHTML = '<section class="classroom-picker" data-field="' + name +
      '"><div class="classroom-picker-head"><h2>' + esc(field[0]) + '</h2>' +
      '<button type="button" class="sheet-close" aria-label="关闭" data-act="close">×</button></div>' +
      '<div class="classroom-options" role="group" aria-label="' + esc(field[0]) + '">' + items + '</div></section>';
    showSheetDialog($("dialog"), "classroom-" + name);
    const listNode = $("sheet").querySelector(".classroom-options");
    const selected = listNode.querySelector('[aria-pressed="true"]');
    if (selected && selected.offsetTop + selected.offsetHeight > listNode.clientHeight) {
      listNode.scrollTop = selected.offsetTop - (listNode.clientHeight - selected.offsetHeight) / 2;
    }
  }
  function pick(index) {
    if (!$("dialog").open) return;
    const name = $("sheet").querySelector(".classroom-picker")?.dataset.field;
    const field = fields().find(([, key]) => key === name);
    const option = field && choices(field)[index];
    if (!option || !canEdit()) return;
    closeSheet();
    if (option[0] !== criteria[name]) change(name, option[0]);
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
    const room = labelFor(roomBuilding()?.rooms, criteria.room).replace(/\[.*$/, "");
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
    const waiting = connection === "classroom";
    const byRoom = criteria.mode === "room";
    const head = btn("‹ 返回今天", "go-home", "tinybtn academic-back") + title("空教室", "学校教务平台");
    if (!validSchoolAccount(account)) return head + '<section class="card"><p>' +
      esc(issue || "登录校园账号后可以查询空教室。") + '</p>' + btn("登录校园账号", "classroom-login") + '</section>';
    const modes = '<div class="curriculum-tabs classroom-modes" role="group" aria-label="查询方式">' +
      [["time", "按时间找教室"], ["room", "按教室看空闲"]].map(([key, label]) =>
        '<button type="button" class="tinybtn" data-act="classroom-' + key + '" aria-pressed="' +
        (criteria.mode === key) + '"' + (connection ? " disabled" : "") + '>' + label + '</button>').join("") + '</div>';
    const collecting = waiting && requested?.op === "catalog";
    const querying = waiting && requested?.op === "search";
    const status = collecting ? "正在收录所选学期的楼栋与教室…" : issue ||
      (!catalog() || (criteria.campus && (byRoom ? !roomCatalog() : !campusCatalog()?.timeCatalog))
        ? "准备目录后，可直接选择学校返回的筛选项。" : "");
    const statusHtml = status ? '<p role="status" class="foot">' + esc(status) + '</p>' : "";
    const disabled = !!connection || !canSearch();
    return head + modes + '<form class="card classroom-form">' + fields().map(fieldButton).join("") +
      '<div class="classroom-submit">' + statusHtml +
      '<button type="submit" class="primary classroom-search"' + (disabled ? " disabled" : "") +
      (querying ? ' aria-busy="true" aria-label="正在查询"' : "") +
      '>' + (querying ? icon("refresh") : "") + '查询</button>' +
      '<button type="button" class="tinybtn" data-act="classroom-catalog"' + (connection ? " disabled" : "") +
      (collecting ? ' aria-busy="true"' : "") + '>' +
      (collecting ? "正在准备目录" : catalog() ? "更新教室目录" : "准备教室目录") + '</button>' +
      (needsLogin ? btn("登录校园账号", "classroom-login", "tinybtn") : "") +
      '</div></form>' + renderResult();
  }
  function enter() {
    if (!criteria || account !== activeSchoolAccount) reset();
    if (!loginRequired.has("school")) needsLogin = false;
  }
  return {card, page, enter, request, accept, fail, action, reset};
})();
