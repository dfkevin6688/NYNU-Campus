"use strict";
// 图书馆检索的回归：第二次检索必须带新关键词（0.6.1 维护）。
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
  w.localStorage.setItem("nynu-school-account", JSON.stringify(id));
  const calls = [];
  w.CampusAccount = {
    confirmedSchoolAccount: () => id,
    serviceConfigured: () => false,
    libraryCall: (callId, op, params) => {
      const parsed = JSON.parse(params);
      calls.push({op, params: parsed});
      const data = {
        searchResult: [{title: "结果-" + parsed.searchFieldContent, recordId: "r-" + calls.length}],
        numFound: 1,
      };
      setTimeout(() => w.libraryResult?.(callId, {success: true, data}, ""), 0);
    },
  };
  const context = dom.getInternalVMContext();
  for (const script of w.document.scripts) {
    const src = script.getAttribute("src");
    vm.runInContext(src ? read(src) : script.textContent, context, {filename: src || "index.html"});
  }
  return {w, calls};
}

test("图书馆第二次检索带的是新关键词", async (t) => {
  const {w, calls} = boot(t);
  await new Promise((resolve) => setTimeout(resolve, 100));
  w.openShortcutPage("library");
  await new Promise((resolve) => setTimeout(resolve, 100));

  const input = () => w.document.querySelector("#lib-q");
  input().value = "数学";
  w.document.querySelector("[data-lib-search] button").click();
  await new Promise((resolve) => setTimeout(resolve, 150));

  // 第一次检索后页面会重绘，重新取输入框再改关键词
  input().value = "语文";
  w.document.querySelector("[data-lib-search] button").click();
  await new Promise((resolve) => setTimeout(resolve, 150));

  const keywords = calls.filter((call) => call.op === "search").map((call) => call.params.searchFieldContent);
  assert.deepEqual(keywords, ["数学", "语文"]);
  assert.match(w.document.querySelector(".lib-results").textContent, /结果-语文/);
});
