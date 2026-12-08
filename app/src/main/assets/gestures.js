"use strict";

const swipeEdgeInset = 28;
const swipeAxisSlop = 8;
const swipeFlickWindow = 90;
const swipeMotion = matchMedia("(prefers-reduced-motion: reduce)");
let gesture = null;
let sliding = null;
let deferredSwipeRender = false;
let suppressTap = 0;
let preparedTrack = null;
let preparedPages = new Map();

function isReviewSwipe(track) {
  return track?.parentElement.classList.contains("cat-review-swipe");
}

function adjacentSwipePage(direction, track) {
  if (isReviewSwipe(track)) return window.cats.reviewSwipePage(direction);
  if (tab === "cats") {
    const order = ["campus", "followed", "all", "adopted", "missing", "pending"];
    const target = order[order.indexOf(stateFilterForSwipe()) + direction];
    if (!target) return null;
    return {action:"cat-filter-" + target, html:catListContent(target)};
  }
  if (tab === "grid") {
    if (!canFlip(direction)) return null;
    return {action:direction > 0 ? "next" : "prev", html:scheduleGrid(week + direction, null).html};
  }
  const filters = tab === "tasks" ? ["all", "today", "later"] : ["current", "history"];
  const active = tab === "tasks" ? taskFilter : gradeFilter;
  const target = filters[filters.indexOf(active) + direction];
  if (!target) return null;
  return swipeFilterPage((tab === "tasks" ? "filter-" : "grade-filter-") + target);
}

function swipeFilterPage(action) {
  if (tab === "cats") return {action, html:catListContent(action.slice("cat-filter-".length))};
  const html = tab === "tasks" ? taskContent(action.slice("filter-".length)) :
    gradeContent(action.slice("grade-filter-".length));
  return {action, html};
}
function stateFilterForSwipe() {
  return typeof catStateFilter === "function" ? catStateFilter() : "campus";
}

function swipeViewport(content, scoped = false, extraClass = "") {
  return '<div class="swipe-viewport' + (scoped ? ' swipe-scoped' : '') + extraClass +
    '"><div class="swipe-track"><div class="swipe-current">' + content + '</div></div></div>';
}
function pillOffset(index) {
  return "translate3d(calc(" + (index * 100) + "% + " + (index * 2) + "px), 0, 0)";
}
function swipeFilters(filters, active, prefix, extraClass = "") {
  const selected = filters.findIndex(([id]) => id === active);
  return '<div class="filters swipe-filters ' + extraClass + '" style="--filters:' + filters.length + '">' +
    '<span class="swipe-pill" aria-hidden="true" style="transform:' + pillOffset(selected) + '"></span>' +
    filters.map(([id, label]) => '<button aria-pressed="' + (id === active) +
      '" data-act="' + prefix + id + '">' + label + '</button>').join("") + '</div>';
}
function measureSwipeRegion(track) {
  if (track.parentElement.classList.contains("swipe-scoped")) {
    track.parentElement.style.setProperty("--swipe-top",
      Math.round(track.getBoundingClientRect().top + window.scrollY) + "px");
  }
}
function mountSwipePage(track, direction, next) {
  const panel = document.createElement("div");
  panel.className = "swipe-adjacent";
  panel.style.insetInlineStart = (direction * 100) + "%";
  panel.inert = true;
  panel.setAttribute("aria-hidden", "true");
  panel.innerHTML = next.html;
  track.append(panel);
  const page = {panel, action:next.action, direction};
  preparedPages.set(direction, page);
  return page;
}

function prepareSwipe(track) {
  if (!track?.isConnected || sliding) return;
  if (track !== preparedTrack) {
    preparedTrack = track;
    preparedPages = new Map();
    measureSwipeRegion(track);
  }
  for (const direction of [-1, 1]) {
    if (preparedPages.has(direction)) continue;
    const next = adjacentSwipePage(direction, track);
    if (!next) continue;
    mountSwipePage(track, direction, next);
  }
}
function queueSwipePreparation() {
  const track = $("main").querySelector(".swipe-track");
  if (!track) {
    document.removeEventListener("touchmove", moveSwipe);
    preparedTrack = null;
    preparedPages.clear();
    return;
  }
  document.addEventListener("touchmove", moveSwipe, {passive:false});
  // Mount the first pair in the same render as the timetable, before any touch.
  if ((tab === "grid" || isReviewSwipe(track)) && track !== preparedTrack) {
    prepareSwipe(track);
    return;
  }
  const warm = () => prepareSwipe(track);
  if (window.requestIdleCallback) window.requestIdleCallback(warm, {timeout:120});
  else requestAnimationFrame(warm);
}
function deferRenderDuringSwipe() {
  if (!sliding) return false;
  deferredSwipeRender = true;
  return true;
}

function swipeTranslate(offset) {
  return "translate3d(" + offset + "px, 0, 0)";
}
function updateSwipeFrame(drag) {
  if (drag.frame) return;
  drag.frame = requestAnimationFrame(() => {
    drag.frame = 0;
    if (sliding !== drag) return;
    drag.track.style.transform = swipeTranslate(drag.distance);
    if (drag.pill) drag.pill.style.transform = pillOffset(drag.index - drag.distance / drag.width);
  });
}

function applySwipeFilter(action) {
  if (tab === "cats") setCatFilter(action.slice("cat-filter-".length));
  else if (tab === "grades") gradeFilter = action.slice("grade-filter-".length);
  else taskFilter = action.slice("filter-".length);
}

function clearSwipe(drag, action, page) {
  if (drag.frame) cancelAnimationFrame(drag.frame);
  drag.animation?.cancel();
  drag.pillAnimation?.cancel();
  drag.track.style.transform = "";
  drag.track.classList.remove("swipe-moving");
  if (drag.pill) drag.pill.style.transform = pillOffset(drag.index);
  sliding = null;
  const rerender = deferredSwipeRender;
  deferredSwipeRender = false;
  if (action && isReviewSwipe(drag.track)) {
    if (!window.cats.commitReviewSwipe(action) || rerender) {
      render();
    } else {
      drag.track.querySelector(".swipe-current").remove();
      for (const neighbor of drag.pages.values()) {
        if (neighbor !== page) neighbor.panel.remove();
      }
      page.panel.className = "swipe-current";
      page.panel.removeAttribute("style");
      page.panel.removeAttribute("aria-hidden");
      page.panel.inert = false;
      preparedTrack = null;
      queueSwipePreparation();
    }
    window.scrollTo(0, 0);
    return;
  }
  if (action && page && !rerender) {
    // Promote the already rendered page rather than rebuilding it on release.
    for (const neighbor of drag.pages.values()) {
      if (neighbor !== page) neighbor.panel.remove();
    }
    const outgoing = drag.track.querySelector(".swipe-current");
    const reverse = -page.direction;
    const targetIndex = drag.buttons.findIndex(button => button.dataset.act === action);
    const reverseAction = tab === "grid" ? (reverse > 0 ? "next" : "prev") :
      Math.abs(targetIndex - drag.index) === 1 ? drag.buttons[drag.index]?.dataset.act : "";
    preparedTrack = drag.track;
    preparedPages = new Map();
    if (reverseAction && (tab !== "grid" || selectedColumn === null)) {
      outgoing.className = "swipe-adjacent";
      outgoing.style.insetInlineStart = (reverse * 100) + "%";
      outgoing.setAttribute("aria-hidden", "true");
      outgoing.inert = true;
      preparedPages.set(reverse, {panel:outgoing, action:reverseAction, direction:reverse});
    } else {
      outgoing.remove();
    }
    page.panel.className = "swipe-current";
    page.panel.removeAttribute("style");
    page.panel.removeAttribute("aria-hidden");
    page.panel.inert = false;
    if (tab === "grid") {
      week += action === "next" ? 1 : -1;
      selectedColumn = null;
      updateScheduleToolbar(drag.track);
    } else {
      applySwipeFilter(action);
      drag.buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.act === action)));
      drag.pill.style.transform = pillOffset(targetIndex);
      window.scrollTo(0, 0);
    }
    queueSwipePreparation();
  } else if (action && tab === "grid") {
    act(action);
  } else if (action) {
    applySwipeFilter(action);
    render();
    window.scrollTo(0, 0);
  } else if (rerender) render();
}

function cancelPageSwipe() {
  gesture = null;
  if (sliding) clearSwipe(sliding);
}

function startSwipeMotion(drag) {
  drag.width = drag.track.clientWidth;
  if (!drag.width) return false;
  sliding = drag;
  if (tab !== "grid") drag.track.classList.add("swipe-moving");
  if (drag.pill || isReviewSwipe(drag.track)) {
    const top = Math.max(0, -drag.track.getBoundingClientRect().top);
    for (const page of drag.pages.values()) page.panel.style.insetBlockStart = top + "px";
  }
  return true;
}

function selectSwipeFilter(action) {
  if (sliding?.finish) sliding.finish();
  else if (sliding) cancelPageSwipe();
  const main = $("main");
  const track = main.querySelector(".swipe-track");
  const filters = main.querySelector(".swipe-filters");
  if (!track?.clientWidth || !filters) return false;
  const buttons = [...filters.querySelectorAll("button")];
  const index = buttons.findIndex(button => button.getAttribute("aria-pressed") === "true");
  const target = buttons.findIndex(button => button.dataset.act === action);
  if (index < 0 || target < 0) return false;
  if (target === index) return true;
  gesture = null;
  prepareSwipe(track);
  const direction = Math.sign(target - index);
  let page = preparedPages.get(direction);
  if (page?.action !== action) {
    page?.panel.remove();
    page = mountSwipePage(track, direction, swipeFilterPage(action));
  }
  const drag = {track, pill:filters.querySelector(".swipe-pill"), buttons, index, distance:0, pages:preparedPages};
  if (!startSwipeMotion(drag)) return false;
  settleSwipe(drag, page);
  return true;
}

function selectReviewSwipe(direction) {
  if (sliding || gesture) return false;
  const track = $("main").querySelector(".cat-review-swipe .swipe-track");
  if (!track?.clientWidth) return false;
  prepareSwipe(track);
  const page = preparedPages.get(direction);
  if (!page) return false;
  const drag = {track, distance: 0, pages: preparedPages};
  if (!startSwipeMotion(drag)) return false;
  settleSwipe(drag, page);
  return true;
}

document.addEventListener("touchstart", event => {
  if (event.touches.length !== 1 || $("dialog").open) return;
  const point = event.touches[0];
  let target = event.target;
  if (sliding) {
    if (!sliding.finish) return;
    sliding.finish();
    target = document.elementFromPoint(point.clientX, point.clientY);
  }
  gesture = null;
  suppressTap = 0;
  if (!target || target.closest("nav, input, textarea, select")) return;
  if (point.clientX < swipeEdgeInset || point.clientX > innerWidth - swipeEdgeInset) return;
  const content = target.closest(".swipe-current");
  const track = content?.parentElement;
  if (!track) return;
  if (isReviewSwipe(track)) {
    const rail = target.closest(".cat-review-reference-grid");
    if (rail && rail.scrollWidth > rail.clientWidth + 2) return;
  }
  prepareSwipe(track);
  if (!preparedPages.size) return;
  const filters = track.closest("main").querySelector(".swipe-filters");
  const buttons = filters ? [...filters.querySelectorAll("button")] : [];
  gesture = {x:point.clientX, y:point.clientY, track, axis:"", distance:0,
    pill:filters?.querySelector(".swipe-pill"),
    buttons, index:buttons.findIndex(button => button.getAttribute("aria-pressed") === "true"),
    samples:[{x:point.clientX, time:event.timeStamp}], pages:preparedPages};
}, {passive:true});

function moveSwipe(event) {
  const drag = gesture;
  if (!drag || $("dialog").open || event.touches.length !== 1) return;
  const point = event.touches[0];
  const dx = point.clientX - drag.x, dy = point.clientY - drag.y;
  if (!drag.axis) {
    if (Math.abs(dx) > swipeAxisSlop && Math.abs(dx) > 1.18 * Math.abs(dy)) drag.axis = "x";
    else if (Math.abs(dy) > swipeAxisSlop && Math.abs(dy) > 1.18 * Math.abs(dx)) drag.axis = "y";
  }
  if (drag.axis !== "x" || !drag.track?.isConnected || !event.cancelable) return;
  event.preventDefault();
  if (!sliding && !startSwipeMotion(drag)) { gesture = null; return; }
  const direction = dx < 0 ? 1 : -1;
  drag.distance = drag.pages.get(direction)?.action ? Math.max(-drag.width, Math.min(drag.width, dx)) : 0;
  while (drag.samples.length > 1 && event.timeStamp - drag.samples[0].time > swipeFlickWindow) drag.samples.shift();
  drag.samples.push({x:point.clientX, time:event.timeStamp});
  updateSwipeFrame(drag);
}

document.addEventListener("click", event => {
  if (performance.now() < suppressTap && event.detail) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

function endSwipe(event) {
  const drag = gesture;
  gesture = null;
  if (!drag || sliding !== drag) return;
  suppressTap = performance.now() + 220;
  const sample = drag.samples.find(point => event.timeStamp - point.time <= swipeFlickWindow);
  const x = event.changedTouches[0]?.clientX ?? (drag.x + drag.distance);
  const speed = sample ? Math.abs(x - sample.x) / Math.max(1, event.timeStamp - sample.time) : 0;
  const distance = Math.abs(drag.distance);
  const releaseDirection = Math.sign(x - drag.x);
  const direction = -Math.sign(drag.distance);
  const flick = distance >= 18 && speed >= .36 && releaseDirection === -direction;
  const enoughTravel = distance >= Math.min(64, Math.max(36, drag.width * .15));
  const page = drag.pages.get(direction);
  const commit = event.type === "touchend" && page?.action && (flick || enoughTravel);
  settleSwipe(drag, commit ? page : null);
}

const swipeEasing = "cubic-bezier(.24,.63,.32,1)";

function optionPillBounds(group, element) {
  const box = group.getBoundingClientRect();
  const bounds = element.getBoundingClientRect();
  return {x:bounds.left - box.left - group.clientLeft, y:bounds.top - box.top - group.clientTop,
    width:bounds.width, height:bounds.height};
}

function captureOptionPills(root) {
  const previous = new Map();
  for (const group of root.querySelectorAll("[data-option-group]")) {
    const pill = group.querySelector(".option-pill:not([hidden])");
    if (!pill) continue;
    const active = group.querySelector('button[aria-pressed="true"]');
    const motion = pill.getAnimations()[0];
    const remaining = motion ? Math.max(0, motion.effect.getComputedTiming().endTime - motion.currentTime) : 0;
    previous.set(group.dataset.optionGroup, {bounds:optionPillBounds(group, pill), active:active?.dataset.act, remaining});
  }
  return previous;
}

function placeOptionPills(root, previous, changeDuration = 245) {
  for (const group of root.querySelectorAll("[data-option-group]")) {
    const pill = group.querySelector(".option-pill");
    const active = group.querySelector('button[aria-pressed="true"]');
    if (!active) continue;
    const to = optionPillBounds(group, active);
    if (!to.width || !to.height) continue;
    const end = "translate3d(" + to.x + "px," + to.y + "px,0)";
    pill.hidden = false;
    pill.style.width = to.width + "px";
    pill.style.height = to.height + "px";
    pill.style.transform = end;
    const from = previous.get(group.dataset.optionGroup);
    if (!from || swipeMotion.matches) continue;
    const changed = from.active !== active.dataset.act;
    const duration = changed ? changeDuration : from.remaining;
    if (duration < 16) continue;
    const {x, y, width, height} = from.bounds;
    pill.animate([
      {transform:"translate3d(" + x + "px," + y + "px,0) scale(" + width / to.width + "," + height / to.height + ")"},
      {transform:end}
    ], {duration, easing:swipeEasing});
  }
}

function settleSwipe(drag, page) {
  const destination = page ? -page.direction * drag.width : 0;
  if (drag.frame) {
    cancelAnimationFrame(drag.frame);
    drag.frame = 0;
  }
  if (swipeMotion.matches || drag.distance === destination) {
    clearSwipe(drag, page?.action, page);
    return;
  }
  const timing = {duration:page ? Math.round(205 + 85 * (1 - Math.abs(drag.distance) / drag.width)) : 195,
    easing:swipeEasing, fill:"forwards"};
  drag.animation = drag.track.animate(
    [{transform:swipeTranslate(drag.distance)}, {transform:swipeTranslate(destination)}], timing);
  if (drag.pill) {
    const targetIndex = page ? drag.buttons.findIndex(button => button.dataset.act === page.action) : drag.index;
    drag.pillAnimation = drag.pill.animate([
      {transform:pillOffset(drag.index - drag.distance / drag.width)},
      {transform:pillOffset(targetIndex)}
    ], timing);
  }
  drag.finish = () => {
    if (sliding === drag) clearSwipe(drag, page?.action, page);
  };
  drag.animation.onfinish = drag.finish;
}
document.addEventListener("touchend", endSwipe, {passive:true});
document.addEventListener("touchcancel", endSwipe, {passive:true});
window.addEventListener("resize", () => {
  cancelPageSwipe();
  if (preparedTrack?.isConnected) measureSwipeRegion(preparedTrack);
});

