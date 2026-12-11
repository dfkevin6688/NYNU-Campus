// 通用 UI 小工具：toast、按钮、标题、面板、转义，从 app.js 拆出。

function notice(s, duration = 1800) {
  $("toast").textContent = s;
  $("toast").classList.add("show");
  clearTimeout(timer);
  if (duration) timer = setTimeout(() => $("toast").classList.remove("show"), duration);
}
const btn = (label, action, cl = "tinybtn") =>
  '<button class="' + cl + '" data-act="' + action + '">' + label + "</button>";
const title = (a, b, extra = "") =>
  '<div class="heading"><div><h1>' +
  a +
  '</h1>' + (b ? '<p class="subtitle">' + b + "</p>" : "") + "</div>" +
  extra +
  "</div>";
const panel = (name, label, extra = "") =>
  '<div class="panelhead"><div class="inline"><span class="iconbox">' +
  icon(name) +
  "</span><h2>" +
  label +
  "</h2></div>" +
  extra +
  "</div>";
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

// 首屏渲染完再做非首页的活：有 requestIdleCallback 就等空闲，否则退 200ms。
function afterPaint(task, delay = 200) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => task(), {timeout: 1200});
  else setTimeout(task, delay);
}
