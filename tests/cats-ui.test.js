"use strict";
// 猫咪档案的 DOM 级冒烟：排行榜、公审概览、详情入口。
// 目的不是覆盖视觉细节，而是在拆分 cats.js 时能立刻发现「模块没接上」。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {randomUUID} = require("node:crypto");
const {JSDOM, VirtualConsole} = require("jsdom");

const assets = path.join(__dirname, "../app/src/main/assets");
const read = (name) => fs.readFileSync(path.join(assets, name), "utf8");

function boot(t) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(error.type));
  const dom = new JSDOM(read("index.html"), {
    url: "https://campus.invalid/android_asset/index.html",
    runScripts: "outside-only", pretendToBeVisual: true, virtualConsole,
  });
  const w = dom.window;
  t.after(() => {
    w.close();
    assert.deepEqual(errors, [], "页面脚本或事件处理出错");
  });
  w.matchMedia = () => ({matches: false, addEventListener() {}});
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const id = randomUUID();
  w.CampusAccount = {confirmedSchoolAccount: () => id, serviceConfigured: () => false};
  w.localStorage.setItem("nynu-school-account", JSON.stringify(id));

  const context = dom.getInternalVMContext();
  for (const script of w.document.scripts) {
    const src = script.getAttribute("src");
    vm.runInContext(src ? read(src) : script.textContent, context, {filename: src || "index.html"});
  }
  const find = (selector) => w.document.querySelector(selector);
  const go = (page) => {
    const button = find('#nav [data-act="go-' + page + '"]');
    assert.ok(button, "缺少导航 " + page);
    button.click();
  };
  return {w, find, go};
}

test("猫咪页暴露对外接口，且模块均加载", (t) => {
  const {w} = boot(t);
  assert.equal(typeof w.catsPage, "function");
  assert.equal(typeof w.cats?.action, "function");
  assert.equal(typeof w.CatsCache?.create, "function", "缓存模块没加载");
  assert.equal(typeof w.CatsRanking?.create, "function", "排行榜模块没加载");
  assert.equal(typeof w.CatsReview?.create, "function", "公审模块没加载");
  assert.equal(typeof w.CatsViewer?.create, "function", "查看器模块没加载");
  assert.equal(typeof w.CatsEdit?.create, "function", "投稿模块没加载");
});

test("排行榜面板能用本地缓存渲染出榜单和剩余票数", (t) => {
  const {w, find, go} = boot(t);
  go("cats");
  const today = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai"}).format(new Date());
  w.localStorage.setItem("nynu-cat-ranking-v1", JSON.stringify({
    day: today, savedAt: Date.now(), remaining: 4, voted: ["cat-008"],
    cats: [{id: "cat-008", name: "小拽", votes: 9}, {id: "cat-040", name: "虎妈", votes: 3}],
  }));
  w.cats.action("cat-ranking");
  const body = find("#cat-ranking-body");
  assert.ok(body, "排行榜面板没有渲染");
  assert.equal(body.querySelectorAll(".cat-rank-row").length, 2);
  assert.match(body.querySelector(".cat-rank-summary strong").textContent, /今日剩余 4 票/);
});

test("公审概览在无数据时显示读取态而不是崩溃", (t) => {
  const {w, find, go} = boot(t);
  go("cats");
  w.cats.action("cat-review");
  assert.ok(find(".cat-review-overview-title"), "公审概览没有渲染");
  assert.match(find(".cat-review-overview-title h1").textContent, /公审/);
});
test("公审分类与投票按钮的 action 都指向已接线的模块", (t) => {
  const {w, go} = boot(t);
  go("cats");
  // 分类按钮走 cats-review 的 open()，投票按钮走 vote()
  assert.doesNotThrow(() => w.cats.action("cat-queue-photo"));
  assert.ok(w.document.querySelector(".cat-review-swipe, .cat-review-card, .cat-empty, .cat-review-overview-title"),
    "公审分类打开后没有渲染任何内容");
  assert.doesNotThrow(() => w.cats.action("cat-vote-yes"));
  assert.doesNotThrow(() => w.cats.action("cat-vote-no"));
});
test("筛选与详情：走 cats-actions 分派后仍能切筛选、开详情", (t) => {
  const {w, go, find} = boot(t);
  go("cats");
  // 走 setCatFilter（cats-actions → cats.js 的 window.setCatFilter）
  assert.doesNotThrow(() => w.cats.action("cat-filter-all"));
  assert.ok(w.document.querySelector('[data-act="go-cats"][aria-current="page"]'), "筛选后应仍在猫咪页");
  // 打开一只种子猫的详情（走 cats-detail 的 page）
  const openButton = [...w.document.querySelectorAll('[data-act^="cat-open-"]')][0];
  assert.ok(openButton, "列表里没有可打开的猫");
  openButton.click();
  assert.ok(w.document.querySelector(".cat-detail, .cat-page"), "详情页没有渲染");
});