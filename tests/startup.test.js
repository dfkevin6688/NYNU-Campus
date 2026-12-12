"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {randomUUID} = require("node:crypto");
const {JSDOM, VirtualConsole} = require("jsdom");

const assets = path.join(__dirname, "../app/src/main/assets");
const read = name => fs.readFileSync(path.join(assets, name), "utf8");

function boot(t, {cached = false, confirmed = false, missNameOnce = false} = {}) {
  // 保留 Android 的路径，使用独立的非透明源让 jsdom 能使用 localStorage。
  const virtualConsole = new VirtualConsole();
  const errors = [];
  virtualConsole.on("jsdomError", error => errors.push(error.type));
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
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  const id = randomUUID();
  const nameKey = "nynu-school-name:" + id;
  w.CampusAccount = {
    confirmedSchoolAccount: () => confirmed ? id : "",
    serviceConfigured: () => false,
  };
  if (cached) w.localStorage.setItem("nynu-school-account", JSON.stringify(id));
  if (cached || confirmed) w.localStorage.setItem(nameKey, JSON.stringify("测试"));
  if (missNameOnce) {
    const get = w.Storage.prototype.getItem;
    w.Storage.prototype.getItem = function (key) {
      if (key === nameKey) {
        w.Storage.prototype.getItem = get;
        throw new Error("模拟一次缓存读取失败");
      }
      return get.call(this, key);
    };
  }

  // 每个普通脚本在同一页面上下文中独立执行，保留真实的全局声明和加载顺序。
  const context = dom.getInternalVMContext();
  const sources = new Set();
  for (const script of w.document.scripts) {
    const src = script.getAttribute("src");
    if (src) {
      assert.ok(!sources.has(src), "重复加载 " + src);
      sources.add(src);
    }
    vm.runInContext(src ? read(src) : script.textContent, context, {filename: src || "index.html"});
  }
  const find = selector => w.document.querySelector(selector);
  function go(page) {
    const button = find('#nav [data-act="go-' + page + '"]');
    assert.ok(button, "缺少导航 " + page);
    button.click();
    assert.equal(button.getAttribute("aria-current"), "page");
  }
  const hasId = () => find(".profile-identity p").textContent.includes(id);
  return {w, find, go, hasId};
}

test("未登录冷启动进入校园登录页", t => {
  const {find} = boot(t);
  assert.ok(find("#main [data-school-page]"));
});

test("本地缓存启动后可切换全部底栏页面并显示身份", t => {
  const {find, go, hasId} = boot(t, {cached: true});
  assert.ok(find(".today-sidecards"));
  go("grid");
  assert.ok(find(".tt-exam-entry"));
  go("cats");
  assert.ok(find("#cat-search"));
  go("tasks");
  assert.ok(find('#main [data-act="learning-login"]'));
  go("home");
  assert.ok(find(".today-sidecards"));
  go("profile");
  assert.ok(hasId());
  assert.equal(find(".profile-identity h2").textContent, "测试");
});

test("本地缺少当前学号时从原生桥恢复，返回前台后仍可查看", t => {
  const {w, find, go, hasId} = boot(t, {confirmed: true});
  assert.ok(find(".today-sidecards"));
  w.refreshVisibleData();
  go("profile");
  assert.ok(hasId());
  assert.equal(find(".profile-identity h2").textContent, "测试");
});

test("姓名缓存一次读取失败时保留学号，不切页即可恢复姓名", async t => {
  const {find, go, hasId} = boot(t, {cached: true, missNameOnce: true});
  go("profile");
  assert.ok(hasId());
  await Promise.resolve();
  assert.equal(find(".profile-identity h2").textContent, "测试");
});

test("冷启动确认值延迟到达时恢复，主动退出后不再回填", async t => {
  const {w, find, go} = boot(t);
  const id = randomUUID();
  w.CampusAccount.confirmedSchoolAccount = () => id;
  await new Promise(resolve => setTimeout(resolve, 720));
  assert.ok(find(".today-sidecards"));
  go("profile");
  assert.ok(find(".profile-identity p").textContent.includes(id));
  w.CampusAccount.logout = () => w.accountResult({cleared: true}, "", false);
  assert.ok(await w.logout("school"));
  w.refreshVisibleData();
  assert.ok(find("[data-school-page]"));
  assert.equal(w.recoverSchoolIdentity(), false);
  assert.equal(w.localStorage.getItem("nynu-school-account"), null);
});

test("本地身份优先，仅使用同一身份的成绩快照补姓名", t => {
  const {w, find, go, hasId} = boot(t, {cached: true});
  const key = "nynu-school-account";
  const id = JSON.parse(w.localStorage.getItem(key));
  const other = randomUUID();
  w.CampusAccount.confirmedSchoolAccount = () => other;
  w.localStorage.removeItem("nynu-school-name:" + id);
  const save = schoolAccount => w.localStorage.setItem("nynu-grades:" + id,
    JSON.stringify({schoolAccount, grades: [], schoolName: "测试"}));
  save(other);
  go("profile");
  assert.ok(hasId());
  assert.equal(find(".profile-identity h2").textContent, "姓名待同步");
  save(id);
  w.refreshVisibleData();
  assert.equal(find(".profile-identity h2").textContent, "测试");
});

test("只有可见的明确密码拒绝提示才判定凭据失效", t => {
  const dom = new JSDOM('<div id="showErrorTip"></div>', {
    url: "https://authserver.nynu.edu.cn/authserver/login", runScripts: "outside-only",
  });
  t.after(() => dom.window.close());
  const check = vm.runInContext(read("account-submit.js"), dom.getInternalVMContext());
  const tip = dom.window.document.querySelector("#showErrorTip");
  const rejected = () => check({kind:"account", checkRejection:true});
  tip.innerText = "用户名或密码错误";
  assert.equal(rejected(), false);
  tip.getClientRects = () => [{}];
  assert.equal(rejected(), true);
  for (const text of ["密码错误次数过多", "验证码错误", "请求超时", "请输入密码", ""]) {
    tip.innerText = text;
    assert.equal(rejected(), false);
  }
});

test("猫咪缓存失效时回退到网络，再回退到自带头像或占位图", async t => {
  const {w, go, find} = boot(t, {cached:true});
  const local = "https://cat-cache.invalid/" + "a".repeat(64) + ".webp";
  const cover = "https://campus.invalid/media/covers/test.webp";
  const remote = "https://campus.invalid/media/view/test.webp";
  w.CampusAccount.catCachePath = () => local;
  w.localStorage.setItem("nynu-cat-catalog-v1", JSON.stringify({cats:[
    {cat_id:"cat-040", cover, status:"campus"},
    {cat_id:"cat-extra", cover:remote, status:"campus"},
  ]}));
  go("cats");
  await new Promise(resolve => setImmediate(resolve));
  const fail = img => img.dispatchEvent(new w.Event("error"));
  const thumb = id => find('[data-act="cat-open-' + id + '"] .cat-thumb');
  const image = thumb("cat-040");
  assert.equal(image.src, local);
  fail(image);
  assert.equal(image.src, cover);
  fail(image);
  assert.match(image.getAttribute("src"), /^cats\/portraits\//);
  const extra = thumb("cat-extra");
  fail(extra);
  assert.equal(extra.src, remote);
  fail(extra);
  assert.ok(thumb("cat-extra").classList.contains("cat-letter"));
  go("home");
  go("cats");
  assert.equal(thumb("cat-extra").src, remote);
});

test("桌面快捷方式打开馆藏检索，进入个人借阅后按来源返回", t => {
  const {w, find} = boot(t, {cached: true});
  w.CampusAccount.libraryCall = () => assert.fail("进入页面时不应发起联网检索");
  assert.equal(w.openShortcutPage("library"), true);
  assert.ok(find("[data-lib-search]"));
  find('[data-act="go-library-personal"]').click();
  assert.ok(find('[data-act="sync-library-personal"]'));
  assert.equal(w.dismissOrHome(), true);
  assert.ok(find("[data-lib-search]"));
  assert.equal(w.dismissOrHome(), true);
  assert.ok(find(".today-sidecards"));
});
