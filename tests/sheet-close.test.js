"use strict";
// 弹层关闭的兜底：WebView 不派发 animation finish 时，关闭动画结束后仍必须把 dialog 关掉（0.6.1 维护）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {randomUUID} = require("node:crypto");
const {JSDOM, VirtualConsole} = require("jsdom");

const assets = path.join(__dirname, "../app/src/main/assets");
const read = (name) => fs.readFileSync(path.join(assets, name), "utf8");

test("关闭动画不回调 finish 时，弹层仍会被兜底关闭", async (t) => {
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
  // 模拟「animate 存在但永远不触发 onfinish」的 WebView
  w.Element.prototype.animate = function () {
    return {cancel() {}, onfinish: null};
  };
  const id = randomUUID();
  w.localStorage.setItem("nynu-school-account", JSON.stringify(id));
  w.CampusAccount = {confirmedSchoolAccount: () => id, serviceConfigured: () => false};
  const context = dom.getInternalVMContext();
  for (const script of w.document.scripts) {
    const src = script.getAttribute("src");
    vm.runInContext(src ? read(src) : script.textContent, context, {filename: src || "index.html"});
  }

  // 打开排行榜弹层（真实存在的 sheet 入口）
  const go = w.document.querySelector('#nav [data-act="go-cats"]');
  go.click();
  w.cats.action("cat-ranking");
  const dialog = w.document.getElementById("dialog");
  assert.equal(dialog.open, true, "排行榜弹层应已打开");

  // 点「关闭」按钮：关闭动画不会 finish，靠超时兜底关闭
  const closeButton = w.document.querySelector('#sheet [data-act="close"]');
  assert.ok(closeButton, "弹层里应有关闭按钮");
  closeButton.click();
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(dialog.open, false, "弹层没有被兜底关闭");
});
