// 慧生活积分：余额、任务进度、每日签到（只做签到，不代替看广告）
const points = (() => {
  const TERMS = "nynu-points-terms-v1";
  let stage = "terms";   // terms | guest | ready
  let busy = false;
  let message = "";
  let data = null;       // {tasks, signAdId, signScore, weekday}
  let score = null;

  const accepted = () => localStorage.getItem(TERMS) === "1";

  const pending = new Map();
  const previousResult = window.ilifeResult;
  window.ilifeResult = (id, data, error) => {
    const handler = pending.get(id);
    if (handler) { pending.delete(id); clearTimeout(handler.timer); handler.finish(data || {}, error); return; }
    if (typeof previousResult === "function") previousResult(id, data, error);
  };

  function call(op, params, done, failure) {
    const id = "points-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
    const timer = setTimeout(() => window.ilifeResult(id, null, "请求超时"), 38000);
    pending.set(id, {timer, finish(result, error) {
      busy = false;
      if (error) {
        if (failure) failure(error); else { message = error; render(); }
        return;
      }
      done(result || {});
    }});
    try { window.CampusAccount.ilifeCall(id, op, JSON.stringify(params || {})); }
    catch { window.ilifeResult(id, null, "调用失败"); }
  }

  function terms() {
    return btn("‹ 返回", "go-home", "tinybtn academic-back") +
      title("慧生活积分", "先看一遍") +
      '<section class="card"><h2>说明</h2>' +
      "<p><strong>这里做什么</strong><br>显示积分余额、任务进度；可以一键完成「每日签到」。</p>" +
      "<p><strong>这里不做什么</strong><br>不代替你看广告、不替你浏览页面——那些任务需要你自己去做。</p>" +
      "<p><strong>账号</strong><br>用接水那套登录，同一个慧生活账号。</p>" +
      "</section>" +
      '<div class="water-actions">' + btn("我知道了", "points-accept", "tinybtn") + "</div>";
  }

  function guest() {
    return btn("‹ 返回", "go-home", "tinybtn academic-back") +
      title("慧生活积分", "") +
      '<section class="card"><h2>还没登录</h2>' +
      '<p class="foot">积分和接水用同一个账号，请先到「接水」里登录。</p>' +
      '<div class="water-actions">' + btn("去接水页登录", "go-water", "tinybtn") + "</div></section>";
  }

  function ready() {
    const tasks = data?.tasks || [];
    const counts = data?.counts || {};
    const list = tasks.length
      ? '<section class="card"><h2>任务</h2><ul class="points-tasks">' + tasks.map((task, index) => {
          const done = Number(counts[task.refId] || 0);
          const limit = Number(task.limit || 0);
          const progress = limit > 0 ? done + "/" + limit : (done ? done + " 次" : "");
          const action = task.url
            ? '<button type="button" class="tinybtn" data-act="points-open-' + index + '">打开官方页面</button>'
            : '<small>需在官方 App 完成</small>';
          return "<li><div><strong>" + esc(task.name) + "</strong><small>" +
            (progress ? esc(progress) + " · " : "") + esc(task.score + " 分") +
            "</small></div>" + action + "</li>";
        }).join("") + "</ul>" +
        '<p class="foot">按钮只负责打开官方页面；积分由平台确认后自动到账，回到这里会自动刷新。</p></section>'
      : "";
    return btn("‹ 返回", "go-home", "tinybtn academic-back") +
      title("慧生活积分", "") +
      '<section class="card"><h2>余额</h2>' +
      (score != null ? '<p class="water-flow">' + score + " 分</p>" : '<p class="foot">暂未读取</p>') +
      '<div class="water-actions">' + btn("查积分", "points-load", "tinybtn ghost") +
      btn("每日签到", "points-signin", "tinybtn") + "</div>" +
      '<p class="foot" role="status">' + esc(message) + "</p></section>" + list;
  }

  function page() {
    if (!accepted()) { stage = "terms"; return terms(); }
    if (stage === "guest") return guest();
    return ready();
  }

  function action(a) {
    if (a === "points-accept") { localStorage.setItem(TERMS, "1"); init(); return; }
    if (a === "points-load") { load(); return; }
    if (a === "points-signin") { signIn(); return; }
    const open = /^points-open-(\d+)$/.exec(a);
    if (open) {
      const task = data?.tasks?.[Number(open[1])];
      if (!task?.url) { message = "这个任务没有链接"; render(); return; }
      const href = task.url.startsWith("http") ? task.url : "https://" + task.url;
      message = "已打开官方页面，完成后回到这里";
      render();
      call("openUrl", { url: href }, () => {}, error => { message = error; render(); });
      return;
    }
  }

  function load() {
    busy = true; message = "正在读取…"; render();
    call("points", { action: "load" }, result => {
      data = result;
      message = "";
      score = Number.isFinite(result.score) ? result.score : score;
      render();
    });
  }

  function signIn() {
    if (!data?.signAdId) { message = "先点「查积分」"; render(); return; }
    busy = true; message = "正在签到…"; render();
    call("points", { action: "signin", weekday: data.weekday, adId: data.signAdId, score: data.signScore }, () => {
      message = "签到完成";
      load();
    });
  }

  function init() {
    message = "";
    if (!accepted()) { stage = "terms"; render(); return; }
    call("session", {}, info => {
      stage = info.loggedIn ? "ready" : "guest";
      render();
      if (info.loggedIn) load();
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || tab !== "points" || stage !== "ready") return;
    load();
  });

  return { page, action, init };
})();
