// 渲染与底部导航：render / updateDock / 主题刷新 / 滚动状态，从 app.js 拆出。

window.refreshSystemTheme = () => {
  if (themeMode === "system" && resolvedTheme() !== document.documentElement.dataset.theme) applyTheme();
};
themeMedia.addEventListener("change", window.refreshSystemTheme);
let lastHomeScroll = -Infinity;
let homeRenderTimer = 0;
window.addEventListener("scroll", () => {
  if (tab === "home") lastHomeScroll = performance.now();
}, {passive:true});

function render() {
  if (deferRenderDuringSwipe()) return;
  const main = $("main");
  const homeScrollQuiet = performance.now() - lastHomeScroll;
  if (tab === "home" && homeScrollQuiet < 160 && main.querySelector(".today-sidecards")) {
    clearTimeout(homeRenderTimer);
    homeRenderTimer = setTimeout(() => {
      if (tab === "home") render();
    }, Math.ceil(160 - homeScrollQuiet));
    return;
  }
  clearTimeout(homeRenderTimer);
  const homeScroll = tab === "home" && window.scrollY > 0 ? window.scrollY : 0;
  const homeAnchor = homeScroll ? [...main.querySelectorAll(".today-sidecards > [data-card]")]
    .find(card => card.getBoundingClientRect().bottom > 0) : null;
  const anchorTop = homeAnchor?.getBoundingClientRect().top;
  document.querySelector('meta[name="theme-color"]').content =
    document.documentElement.dataset.theme === "light" ? "#e7edf7" : "#2b3036";
  document.body.classList.toggle("schedule-page", tab === "grid");
  document.body.classList.toggle("school-login-screen", tab === "schoolLogin");
  document.body.classList.toggle("today-page", tab === "home");
  document.body.classList.toggle("ac-full-page", tab === "ac");
  const pages = { home, grid: schedule, tasks, profile, schoolLogin: schoolLoginPage, grades: gradesPage, exams: examsPage, water: water.page, ujing: ujing.page,
    power: dormPower.page, library: library.page, libraryDetail: library.detailPage, libraryPersonal: libraryPersonal.page,
    trajectory: trajectory.page, curriculum: curriculum.page, classroom: classrooms.page, cats: catsPage, ac: window.acPage };
  const dockTab = tab === "exams" ? "grid" : tab;
  const selectedTab = tabs.some(([name]) => name === dockTab) ? dockTab : "home";
  const content = pages[tab]();
  const pills = tab === "ujing" || tab === "grid" || tab === "curriculum" ? captureOptionPills(main) : null;
  // Keep the mounted remote during periodic home refreshes and theme updates.
  const mountedRemote = tab === "home" && main.querySelector('[data-card="ac"]');
  if (tab === "ac") {
    if (main.firstElementChild !== content) main.replaceChildren(content);
  } else if (mountedRemote) {
    const fragment = document.createElement("template");
    fragment.innerHTML = content;
    fragment.content.querySelector('[data-card="ac"]')?.replaceWith(mountedRemote);
    main.replaceChildren(fragment.content);
  } else main.innerHTML = content;
  if (homeScroll) {
    const replacement = homeAnchor && [...main.querySelectorAll(".today-sidecards > [data-card]")]
      .find(card => card.dataset.card === homeAnchor.dataset.card);
    const nextScroll = replacement ? window.scrollY + replacement.getBoundingClientRect().top - anchorTop : homeScroll;
    if (Math.abs(nextScroll - window.scrollY) > 1) window.scrollTo(0, nextScroll);
  }
  if (pills) placeOptionPills(main, pills);
  else if (tab === "home" || tab === "ac") placeOptionPills(main, new Map());
  if (tab === "library") library.queueMore();
  queueSwipePreparation();
  updateSyncClocks();
  updateDock(selectedTab);
}
function updateDock(selected) {
  const nav = $("nav");
  if (nav.dataset.currentTab === selected) return;
  if (!nav.firstElementChild) {
    nav.style.setProperty("--tab-count", tabs.length);
    nav.innerHTML = '<span class="dock-pill" aria-hidden="true"></span>' +
      tabs.map(([key, label]) => '<button class="navitem" data-act="go-' +
        key + '">' + icon(key) + label + '</button>').join("");
  }
  nav.dataset.currentTab = selected;
  nav.style.setProperty("--nav-index", tabs.findIndex(([key]) => key === selected));
  nav.querySelectorAll(".navitem").forEach(button => {
    const active = button.dataset.act === "go-" + selected;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}
