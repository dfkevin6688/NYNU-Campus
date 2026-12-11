// 行为轨迹页面：从 app.js 拆出。
// 依赖 academics.js 的缓存函数与 app.js 的渲染函数，调用发生在渲染时。

const trajectory = (() => {
  let rows = [];
  let loadedAccount, savedAt = 0, pending = null, issue = "", serial = 0;
  const dayFolds = new Map();
  const supported = () => nativeApp && typeof window.CampusAccount?.syncTrajectory === "function";
  const timePattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const cacheKey = account => "nynu-trajectory-v2:" + account.toLowerCase();
  const oldCacheKey = account => "nynu-trajectory-v1:" + account.toLowerCase();
  const eventKey = row => row.time + "\n" + row.place;
  function clean(records) {
    if (!Array.isArray(records)) return [];
    const seen = new Set();
    return records.filter(record => {
      if (typeof record?.time !== "string" || !timePattern.test(record.time) ||
          typeof record.place !== "string" || !record.place.trim() || record.place.length > 120) return false;
      if (record.direction !== undefined && record.direction !== "" &&
          record.direction !== "in" && record.direction !== "out") return false;
      if (record.gate !== undefined && (typeof record.gate !== "string" || record.gate.length > 40)) return false;
      const key = eventKey(record) + "\n" + (record.direction || "") + "\n" + (record.gate || "");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => b.time.localeCompare(a.time)).slice(0, 500);
  }
  const label = row => (row.direction === "in" ? "进 " : row.direction === "out" ? "出 " : "") +
    (row.place || "") + (row.gate ? " · " + row.gate : "");
  function loadCache() {
    const account = validSchoolAccount(activeSchoolAccount) ? activeSchoolAccount : null;
    if (account === loadedAccount) return;
    loadedAccount = account;
    const cached = account ? readAcademicCache(cacheKey(account)) || readAcademicCache(oldCacheKey(account)) : null;
    rows = clean(cached?.rows);
    savedAt = Number.isSafeInteger(cached?.at) && cached.at > 0 && cached.at <= Date.now() ? cached.at : 0;
  }
  window.trajectoryResult = (id, raw, error) => {
    if (pending?.id !== id) return;
    const {account, timer} = pending;
    pending = null;
    clearTimeout(timer);
    if (account !== activeSchoolAccount) return;
    let incoming = null;
    if (!error && typeof raw === "string" && raw.length <= 120000) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = clean(parsed);
          if (!parsed.length || valid.length) incoming = valid;
        }
      } catch {}
    }
    if (incoming) {
      const combined = [...incoming, ...rows];
      const detailed = new Set(combined.filter(row => row.direction || row.gate).map(eventKey));
      rows = clean(combined.filter(row => row.direction || row.gate || !detailed.has(eventKey(row))));
      savedAt = Date.now();
      try {
        localStorage.setItem(cacheKey(account), JSON.stringify({at:savedAt, rows}));
        localStorage.removeItem(oldCacheKey(account));
      } catch { issue = "已读取，暂时无法保存到本机"; }
    } else issue = error || "暂时未能读取轨迹，请重试";
    if (tab === "home" || tab === "trajectory") render();
  };
  function card() {
    if (!supported()) return "";
    loadCache();
    const content = rows.length ? '<div class="today-summary today-trajectory">' + rows.slice(0, 2).map(row =>
      '<div><strong title="' + esc(label(row)) + '">' + esc(label(row)) +
      '</strong><small>' + esc(row.time.slice(5, 16)) + '</small></div>').join("") + '</div>' :
      '<p class="today-mini-empty">' + (savedAt ? "暂无轨迹记录" : "查看校园地点和时间") + '</p>';
    const refresh = refreshButton("刷新行为轨迹", "trajectory-read",
      {loading:!!pending, style:"tinybtn today-refresh"});
    return todayUtilityCard("行为轨迹", "pin", content, "go-trajectory", "查看轨迹", refresh, "trajectory");
  }
  function page() {
    loadCache();
    const byDate = new Map();
    for (const row of rows) {
      const day = row.time.slice(0, 10);
      if (!byDate.has(day)) byDate.set(day, []);
      byDate.get(day).push(row);
    }
    const list = [...byDate].map(([day, events], index) => {
      const open = dayFolds.get(day) ?? index === 0;
      return '<section class="card dorm-fold trajectory-day"><h2>' +
        '<button type="button" class="dorm-fold-head" data-act="trajectory-toggle-' + esc(day) +
        '" aria-expanded="' + open + '" aria-controls="trajectory-day-' + esc(day) + '">' +
        '<strong>' + esc(day) + '</strong><span class="dorm-tag">' + events.length + ' 条</span>' +
        '<span class="dorm-chevron">' + icon("arrow") + '</span></button></h2>' +
        '<div id="trajectory-day-' + esc(day) + '" class="dorm-fold-body' + (open ? " expanded" : "") + '"' +
        (open ? "" : ' inert aria-hidden="true"') + '><div class="dorm-fold-inner"><ol class="trajectory-events">' +
        events.map(row => '<li><time datetime="' + esc(row.time.replace(" ", "T")) + '">' +
          esc(row.time.slice(11)) + '</time><strong>' + esc(label(row)) + '</strong></li>').join("") +
        '</ol></div></div></section>';
    }).join("");
    const last = savedAt ? new Date(savedAt) : null;
    const timestamp = last ? new Intl.DateTimeFormat("sv-SE", {
      timeZone:"Asia/Shanghai", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit"
    }).format(last) : "";
    const lastSync = last ? '<div class="trajectory-last-sync"><span>上次同步</span><time datetime="' +
      last.toISOString() + '">' + esc(timestamp) + '</time></div>' : "";
    const status = pending ? "正在读取轨迹…" : issue || (savedAt ? rows.length ? "" : "暂无轨迹记录" : "尚未读取轨迹");
    const refresh = refreshButton(rows.length ? "刷新行为轨迹" : "读取行为轨迹", "trajectory-read", {loading:!!pending});
    const controls = '<div class="trajectory-heading-actions">' + lastSync + refresh + '</div>';
    const sync = status ? '<p class="foot trajectory-status" role="status">' + esc(status) + '</p>' : "";
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("行为轨迹", "学校门户记录", controls) + sync + list;
  }
  function open() {
    if (!supported() || pending) return;
    const account = activeSchoolAccount;
    if (!validSchoolAccount(account)) { openSchoolLogin(); return; }
    loadCache();
    const id = "trajectory-" + Date.now() + "-" + (++serial);
    const timer = setTimeout(() => {
      window.CampusAccount?.cancelTrajectorySync?.(id);
      window.trajectoryResult(id, null, "读取轨迹超时，请重试");
    }, 48000);
    pending = {id, account, timer};
    issue = "";
    render();
    try { window.CampusAccount.syncTrajectory(id, account); }
    catch { window.trajectoryResult(id, null, "无法开始读取轨迹，请重试"); }
  }
  function toggle(day) {
    const body = $("trajectory-day-" + day);
    const button = body?.previousElementSibling?.querySelector("button");
    if (!button) return;
    const expanded = button.getAttribute("aria-expanded") !== "true";
    dayFolds.set(day, expanded);
    setFoldExpanded(button, body, expanded);
  }
  function clear() {
    if (pending) {
      clearTimeout(pending.timer);
      window.CampusAccount?.cancelTrajectorySync?.(pending.id);
      pending = null;
    }
    loadedAccount = undefined;
    rows = [];
    savedAt = 0;
    issue = "";
    dayFolds.clear();
  }
  function forget(account) {
    localStorage.removeItem(cacheKey(account));
    localStorage.removeItem(oldCacheKey(account));
  }
  return {card, page, open, toggle, clear, forget};
})();

