// 弹层与页面切换动画：showSheetDialog / openSheet / closeSheet / got，从 app.js 拆出。

let pageEntrance = null;
function animatePageEntry(name, {target, direction = 0} = {}) {
  pageEntrance?.cancel();
  pageEntrance = null;
  if (swipeMotion.matches) return;
  // Leave the paged timetable itself fully painted and ready for a drag.
  target ??= name === "grid" ? $("main").querySelector(".tt-toolbar") : $("main");
  if (!target?.animate) return;
  const offset = name === "grid" ? 2 : 5;
  const from = direction ? `translate3d(${direction * 18}px,0,0)` : `translate3d(0,${offset}px,0)`;
  pageEntrance = target.animate([
    {opacity:.86, transform:from},
    {opacity:1, transform:"translate3d(0,0,0)"}
  ], {duration:175, easing:"cubic-bezier(.22,.7,.34,1)"});
}
let sheetMotion = null, sheetView = "", sheetClosing = false, sheetToken = 0;
function showSheetDialog(d, view) {
  if ($("required-update").open) return;
  const opening = !d.open;
  const switching = sheetView !== view || sheetClosing;
  if (opening || switching) {
    sheetToken++;
    sheetMotion?.cancel();
    sheetMotion = null;
    sheetClosing = false;
    d.scrollTop = 0;
  }
  sheetView = view;
  if (opening) d.showModal();
  if ((!opening && !switching) || swipeMotion.matches || !d.animate) return;
  const target = opening ? d : $("sheet");
  sheetMotion = target.animate([
    {opacity:opening ? 0 : .72, transform:"translateY(" + (opening ? 14 : 5) + "px)"},
    {opacity:1, transform:"translateY(0)"}
  ], {duration:opening ? 210 : 160, easing:"cubic-bezier(.22,.7,.34,1)"});
}
function closeSheet() {
  const d = $("dialog");
  if (!d.open || sheetClosing) return;
  const token = ++sheetToken;
  sheetMotion?.cancel();
  if (swipeMotion.matches || !d.animate) { d.close(); return; }
  sheetClosing = true;
  const animation = d.animate([
    {opacity:1, transform:"translateY(0)"},
    {opacity:0, transform:"translateY(10px)"}
  ], {duration:130, easing:"ease-in", fill:"forwards"});
  sheetMotion = animation;
  let settled = false;
  const finish = () => {
    if (settled || token !== sheetToken) return;
    settled = true;
    sheetMotion = null;
    sheetClosing = false;
    animation.cancel();
    if (d.open) d.close();
  };
  animation.onfinish = finish;
  // 兜底：部分 WebView 在 <dialog> 上不派发 finish，否则 sheetClosing 卡在 true，之后什么都关不掉。
  setTimeout(finish, 350);
}
function openSheet(label, body, actions = "", includeClose = true) {
  if ($("required-update").open) return;
  const d = $("dialog");
  $("sheet").innerHTML =
    '<span class="demo">' +
    (label === "冬夏作息"
      ? "学校校历"
      : label === "导入我的课表" || tab === "grid"
        ? "课表"
        : "南师一览") +
    "</span><h2>" +
    label +
    "</h2><div class=\"sheet-body\">" +
    body +
    '</div><div class="actions">' +
    actions +
    (includeClose ? btn("关闭", "close") : "") +
    "</div>";
  showSheetDialog(d, label);
}
window.nynuOpenSheet = openSheet;
function got(name, refreshOnArrival = true) {
  if (tab === "schoolLogin" && name !== tab &&
      (schoolLoginFlow.busy || (nativeApp && !validSchoolAccount(activeSchoolAccount)))) return;
  if (tab === "libraryDetail" && name !== tab) library.clearDetail();
  if (name !== "profile" && tab === "profile" && $("dialog").open &&
      ($("sheet").querySelector('[data-provider="account"]') ||
       ($("sheet").querySelector("#sync-log") && syncProgressProfileOnly(detailsKind)))) $("dialog").close();
  const changedPage = name !== tab;
  if (changedPage) {
    cancelPageSwipe();
    if (name !== "libraryDetail") trackUsage("module", name);
  }
  tab = name;
  if (name === "grid") {
    if (!changedPage) cancelPageSwipe();
    selectCurrentTimetableWeek();
  }
  if (name === "grid" || name === "exams") refreshRules();
  if (name === "water" && changedPage) water.init();
  if (name === "ujing" && changedPage) ujing.init();
  render();
  window.scrollTo(0, 0);
  if (changedPage) animatePageEntry(name);
  if (refreshOnArrival) queueMicrotask(refreshVisibleData);
}
