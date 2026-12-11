// 慧生活798 扫码接水：免责声明 → 登录 → 扫码 → 授权
// 出水和结算都在饮水机上完成，这里只负责授权，不自动放水。
const water = (() => {
  const TERMS = "nynu-water-terms-v1";
  const DEVICES = "nynu-water-devices-v1";
  const TARGET = "nynu-water-target-ml";
  const BILLS = "nynu-water-bills-v1";
  let stage = "terms";      // terms | login | ready
  let busy = false;
  let phone = "";
  let phoneDraft = null;
  let seed = "";
  let did = "";
  let baseline = null;
  let baselineBeforeStart = false;
  let flowing = 0;
  let message = "";
  let bills = null;
  let online = null;
  let deviceInfo = null;   // {name, address, unit, cash, gift}
  let authorized = false;
  let peak = 0;
  let recordedPeak = 0;
  let lastChange = 0;
  let timer = 0;
  let serial = 0;
  let pollUntil = 0;
  let targetMl = Number(localStorage.getItem(TARGET)) || 0;
  let targetNotified = false;
  let score = null;
  let scoreLoading = false;
  let scoreIssue = "";
  let pointsItems = [];
  let pointsGained = 0;
  let pointsBusy = false;
  let pointsWait = 0;
  let pointsDayLocked = false;
  let pointsNote = "";
  let pointsDone = false;
  let pointsExpanded = true;
  let sessionVersion = 0;
  let todayBill = null;
  let todayBillState = "";
  let todayBillAttempt = 0;
  const pending = new Map();

  const accepted = () => localStorage.getItem(TERMS) === "1";
  function readDevices() {
    try { return JSON.parse(localStorage.getItem(DEVICES)) || {}; }
    catch { return {}; }
  }
  let devices = readDevices();

  function saveDevice(key, changes) {
    const next = {...devices, [key]: {...devices[key], ...changes}};
    try { localStorage.setItem(DEVICES, JSON.stringify(next)); }
    catch { notice("无法保存到本机"); return false; }
    devices = next;
    return true;
  }

  window.ilifeResult = (id, data, error) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timer);
    request.finish(data || {}, error);
  };

  function call(op, params, done, failure, timeout = 38000) {
    const id = "water-" + Date.now() + "-" + (++serial);
    const timer = setTimeout(() => window.ilifeResult(id, null, "请求超时，请稍后重试"), timeout);
    const foreground = ["sendCode", "login", "start", "bills", "logout"].includes(op);
    pending.set(id, {timer, finish(data, error) {
      if (foreground) busy = false;
      if (error) {
        if (failure) failure(error, data);
        else { message = error; if (tab === "water") render(); }
        return;
      }
      done(data);
    }});
    try { window.CampusAccount.ilifeCall(id, op, JSON.stringify(params || {})); }
    catch { window.ilifeResult(id, null, "调用失败"); }
  }

  // Java 侧领取积分时逐条推送；这个页面只展示接水页里的进度。
  window.waterPointsProgress = item => {
    if (!item || typeof item !== "object") return;
    pointsItems.push(item);
    if (item.status === "ok") pointsGained += Number(item.score) || 0;
    if (tab === "water") render();
  };

  function terms() {
    const text = [
      ["这是什么", "扫码授权是在慧生活798 的服务器上把你当前账户绑定到这台饮水机，代替「打开慧生活798 → 扫一扫」这一步。"],
      ["出水和结算在哪", "都在饮水机上：按机器上的「启动」出水，按「结算」结束并扣款。本应用不发起任何放水指令。"],
      ["费用", "按实际用量计费，走你的支付宝免密协议或钱包余额；积分抵扣按慧生活798 的账户设置执行。"],
      ["账号", "登录需要手机号 + 图形码 + 短信码，登录凭证加密保存在本机。这是非官方实现，账号风险自负。"],
    ];
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("喝水", "扫码代替打开慧生活798") +
      '<section class="card"><h2>使用前请读一遍</h2>' +
      text.map(([h, p]) => "<p><strong>" + esc(h) + "</strong><br>" + esc(p) + "</p>").join("") +
      "</section>" +
      '<div class="water-actions">' + btn("同意并继续", "water-accept", "tinybtn") +
      btn("不同意", "go-home", "tinybtn ghost") + "</div>";
  }

  function loginPage() {
    const disabled = busy ? " disabled" : "";
    const captcha = seed
      ? '<img class="water-captcha" src="https://i.ilife798.com/api/v1/captcha/?s=' + encodeURIComponent(seed) + '" alt="图形验证码">' +
        '<span class="water-captcha-caption">换一张</span>'
      : '<span>获取图形码</span>';
    return '<div class="water-login-page">' + btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      '<section class="card water-login-card" aria-labelledby="water-login-title">' +
      '<div class="water-login-heading"><span class="account-icon">' + icon("drop") + '</span>' +
      '<div><h1 id="water-login-title">登录慧生活798</h1>' +
      '<p class="water-login-sub">只需一次，凭证存在本机</p></div></div>' +
      '<form class="account-form water-login-form" novalidate>' +
      '<div class="water-field"><label for="water-phone">手机号</label><input id="water-phone" ' +
      'type="tel" autocomplete="tel-national" inputmode="numeric" maxlength="11" value="' + esc(phoneDraft ?? phone) +
      '" placeholder="请输入手机号"></div>' +
      '<div class="water-field"><label for="water-captcha">图形验证码</label>' +
      '<div class="water-field-row"><input id="water-captcha" inputmode="numeric" maxlength="6" placeholder="输入图形码">' +
      '<button type="button" class="water-field-button water-captcha-button" data-act="water-seed"' +
      (seed ? ' aria-label="更换图形验证码"' : "") + disabled + '>' + captcha + '</button></div></div>' +
      '<div class="water-field"><label for="water-sms">短信验证码</label>' +
      '<div class="water-field-row"><input id="water-sms" autocomplete="one-time-code" inputmode="numeric" maxlength="6" placeholder="输入 6 位验证码">' +
      '<button type="button" class="water-field-button" data-act="water-send"' + disabled + '>发送短信</button></div></div>' +
      '<p id="water-login-status" class="water-login-status" role="status"' + (message ? '' : ' hidden') + '>' + esc(message) + '</p>' +
      '<button type="submit" class="account-submit"' + disabled + '>登录</button></form>' +
      "</section></div>";
  }

  function showLoginMessage(text) {
    message = text;
    const status = $("water-login-status");
    if (status) {
      status.textContent = text;
      status.hidden = false;
    }
  }

  function billLocation(bill) {
    return /水控\s*[/／]\s*直饮机设备[（(]([^()（）]{1,60})[）)]/.exec(String(bill?.msg || ""))?.[1]?.trim() || "";
  }

  function deviceName(key) {
    if (deviceInfo && did === key && deviceInfo.name) return deviceInfo.name;
    return bills?.filter(bill => String(bill.did) === key).map(billLocation).find(Boolean) ||
      devices[key]?.label || "";
  }

  function billTime(bill, compact = false) {
    const value = Number(bill.time);
    return value > 0 && Number.isFinite(value)
      ? new Date(value < 1e11 ? value * 1000 : value).toLocaleString("zh-CN", compact
        ? {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}
        : {hour12: false})
      : "时间未提供";
  }

  function money(value) {
    return Number.isFinite(value) && value >= 0 ? "¥" + value.toFixed(2) : "未提供";
  }

  function todayWaterRecord() {
    let record = null;
    try { record = JSON.parse(localStorage.getItem("nynu-water-today-v1") || "null"); } catch {}
    if (!record || record.date !== zhDate()) record = {date: zhDate(), liters: 0};
    return record;
  }

  function todayWaterLiters() {
    return Number(todayWaterRecord().liters) || 0;
  }

  function addTodayWater(liters) {
    if (!Number.isFinite(liters) || liters <= 0) return;
    const record = todayWaterRecord();
    record.liters = (Number(record.liters) || 0) + liters;
    try { localStorage.setItem("nynu-water-today-v1", JSON.stringify(record)); } catch {}
  }

  function saveWaterSession(did, liters) {
    if (!did || !Number.isFinite(liters) || liters <= 0) return;
    let rows = [];
    try { rows = JSON.parse(localStorage.getItem("nynu-water-sessions-v1") || "[]"); } catch {}
    if (!Array.isArray(rows)) rows = [];
    rows.push({at: Date.now(), did: String(did), liters});
    try { localStorage.setItem("nynu-water-sessions-v1", JSON.stringify(rows.slice(-80))); } catch {}
  }

  function billTimestamp(bill) {
    const value = Number(bill?.time);
    if (!Number.isFinite(value) || value <= 0) return 0;
    return value < 1000000000000 ? value * 1000 : value;
  }

  function sessionForBill(bill) {
    const at = billTimestamp(bill);
    if (!at) return null;
    let rows = [];
    try { rows = JSON.parse(localStorage.getItem("nynu-water-sessions-v1") || "[]"); } catch {}
    if (!Array.isArray(rows)) return null;
    const did = String(bill?.did || "");
    return rows.filter(row => {
      if (!row || !Number.isFinite(Number(row.liters)) || Number(row.liters) <= 0) return false;
      if (did && String(row.did) !== did) return false;
      return Math.abs(Number(row.at) - at) <= 15 * 60 * 1000;
    }).sort((a, b) => Math.abs(Number(a.at) - at) - Math.abs(Number(b.at) - at))[0] || null;
  }

  function todaySummary() {
    return '<div class="today-summary water-today"><strong>今日已接</strong>' +
      '<span class="water-today-value">' + todayWaterLiters().toFixed(2) +
      ' <small>L</small></span><small>本机累计 · 按每次接水</small></div>';
  }

  function refreshToday(manual = false) {
    if (typeof window.CampusAccount?.ilifeCall !== "function" || todayBillState === "loading") return;
    if (!accepted()) {
      if (manual) notice("请先在喝水页登录");
      return;
    }
    if (!manual && Date.now() - todayBillAttempt < 300000) return;
    const version = sessionVersion;
    todayBillAttempt = Date.now();
    todayBillState = "loading";
    if (tab === "home") render();
    const finish = (data, error) => {
      if (version !== sessionVersion) return;
      if (data?.loggedIn === false) {
        todayBill = null;
        todayBillState = "";
      } else if (error || !Number.isSafeInteger(data?.cents) || data.cents < 0 || data.date !== zhDate()) {
        todayBillState = "error";
      } else {
        todayBill = {date: data.date, cents: data.cents};
        todayBillState = "";
      }
      if (tab === "home") {
        render();
        if (manual) notice(data?.loggedIn === false ? "请先在喝水页登录" :
          todayBillState === "error" ? "账单刷新失败，请重试" : "账单已刷新");
      }
    };
    call("todaySpend", {}, finish, (error, data) => finish(data, error), 90000);
  }

  function showBill(index) {
    const bill = bills?.[index];
    if (!bill) return;
    if (bill.id && !bill.detail) {
      openSheet("账单明细", '<p id="water-bill-loading" class="foot" role="status">正在读取…</p>',
        btn("返回近期消费", "water-recent-list", "tinybtn ghost"));
      const loading = $("water-bill-loading");
      const showWhenOpen = () => {
        if (loading.isConnected && $("dialog").open && !sheetClosing) showBillDetails(bill);
      };
      call("billDetail", {id: String(bill.id)}, detail => {
        bill.detail = detail;
        showWhenOpen();
      }, showWhenOpen);
      return;
    }
    showBillDetails(bill);
  }

  function showBillDetails(bill) {
    const back = btn("返回近期消费", "water-recent-list", "tinybtn ghost");
    if (bill.detail) {
      const d = bill.detail;
      const paid = Number(d.payment);
      const off = Number(d.discount);
      const original = Number.isFinite(paid) && Number.isFinite(off) ? paid + off : null;
      const rows = [["时间", billTime(bill)], ["设备", d.deviceName || billLocation(bill) || "未提供"],
        ["型号", [d.deviceBrand, d.deviceModel].filter(Boolean).join(" ") || "未提供"],
        ["本次接水量", sessionForBill(bill) ? sessionForBill(bill).liters.toFixed(2) + " L" : "本机未记录"],
        ["原价", original != null ? money(original) : "未提供"],
        ["优惠", Number.isFinite(off) ? money(off) : "未提供"],
        ["实付", money(paid)]];
      if (d.oid) rows.push(["支付单号", String(d.oid)]);
      openSheet("账单明细", '<dl class="water-detail-list">' + rows.map(([k, v]) =>
        "<dt>" + k + "</dt><dd>" + esc(v) + "</dd>").join("") + "</dl>" +
        '<p class="foot">金额以支付记录为准。</p>', back);
      return;
    }
    const discount = Array.isArray(bill.scoreDiscount) && bill.scoreDiscount.length
      ? bill.scoreDiscount.reduce((sum, value) => sum + value, 0) : null;
    const paid = Number(bill.payment);
    const original = discount != null && Number.isFinite(paid) && paid >= 0 ? paid + discount : null;
    const entries = [["账单时间", billTime(bill)], ["设备位置", billLocation(bill) || "未提供"],
      ["本次接水量", sessionForBill(bill) ? sessionForBill(bill).liters.toFixed(2) + " L" : "本机未记录"],
      ["原价", original != null ? money(original) : "明细暂未提供"],
      ["积分抵扣", money(discount)], ["账单实付", money(bill.payment)]];
    openSheet("账单明细", '<dl class="water-detail-list">' + entries.map(([label, value]) =>
      "<dt>" + label + "</dt><dd>" + esc(value) + "</dd>").join("") + "</dl>" +
      '<p class="foot">扣款金额以支付记录为准。</p>', back);
  }

  function favoriteKeys() {
    return Object.keys(devices).filter(key => /^\d{6,24}$/.test(key) && devices[key]?.favorite);
  }

  function showFavorites() {
    const favorites = favoriteKeys();
    const body = favorites.length
      ? '<ul class="water-favorites">' + favorites.map(key => {
        const name = esc(deviceName(key) || key);
        const current = key === did;
        return '<li><strong>' + name + '</strong>' +
          (current ? '<span class="water-current-device">当前设备</span>' :
            '<button type="button" class="water-text-button" data-act="water-select-' + key +
            '" aria-label="选择 ' + name + '"' + (busy || authorized ? " disabled" : "") + '>选择</button>') +
          '<button type="button" class="water-icon-button" data-act="water-options-' + key +
          '" aria-haspopup="dialog" aria-label="' + name + ' 的收藏选项">' + icon("more") + '</button></li>';
      }).join("") + '</ul>'
      : '<p class="foot">还没有收藏，扫一扫后可以收藏这台设备。</p>';
    openSheet("我的收藏", body);
  }

  function flowMarkup() {
    if (!authorized) return "";
    if (baseline == null) return '<p class="foot">正在读取初始流量…</p>';
    if (flowing <= 0) return '<p class="foot">等待出水…</p>';
    if (!baselineBeforeStart) return '<p class="foot">流量增量 ' + flowing.toFixed(3) + ' · 授权后的部分读数</p>';
    return '<p class="water-flow">已接 ' + flowing.toFixed(2) + ' L</p>';
  }

  function deviceMarkup() {
    if (!did) {
      return '<section class="card water-device-card water-scan-card">' +
        '<span class="water-device-icon">' + icon("drop") + '</span>' +
        '<p id="water-scan-hint" class="water-scan-hint">对准饮水机屏幕上的二维码</p>' +
        '<button type="button" class="account-submit water-primary" data-act="water-scan" aria-describedby="water-scan-hint"' +
        (busy ? " disabled" : "") + '>' + icon("scan") + '扫一扫</button>' +
        (message ? '<p class="water-scan-hint" role="status">' + esc(message) + '</p>' : "") + '</section>';
    }
    const name = deviceName(did);
    const favorite = !!devices[did]?.favorite;
    return '<section class="card water-device-card">' +
      '<div class="water-device-heading"><span class="water-device-icon">' + icon("drop") + '</span>' +
      '<h2>' + esc(name || "饮水机") + '</h2>' +
      (online === 1 ? '<span class="water-online">在线</span>' : '') + '</div>' +
      '<div class="water-device-meta"><p>设备编号 ' + esc(did) + '</p>' +
      (deviceInfo?.address && deviceInfo.address !== name ? '<p>' + esc(deviceInfo.address) + '</p>' : '') +
      (Number.isFinite(deviceInfo?.cash) ? '<p>钱包 ' + money(deviceInfo.cash) +
        (deviceInfo.gift > 0 ? ' · 礼品金 ' + money(deviceInfo.gift) : '') + '</p>' : '') + '</div>' +
      (authorized ? '' : '<button type="button" class="account-submit water-primary" data-act="water-start" aria-describedby="water-device-status"' +
        (busy ? " disabled" : "") + '>授权这台饮水机</button>') +
      '<div class="water-device-status">' + flowMarkup() +
      '<p id="water-device-status" class="water-scan-hint" role="status">' +
      esc(message || "授权后，请在饮水机上按启动。") + '</p></div>' +
      '<div class="water-device-tools"><button type="button" class="water-text-button" data-act="water-favorite"' +
      ' aria-label="收藏设备" aria-pressed="' + favorite + '">' + icon("star") + (favorite ? "已收藏" : "收藏设备") + '</button>' +
      '<button type="button" class="water-text-button" data-act="water-target">' + icon("bell") +
      (targetMl ? "提醒 " + targetMl + " mL" : "设置提醒") + '</button></div></section>';
  }

  function billScoreDiscount(bill) {
    const values = bill?.scoreDiscount;
    if (!Array.isArray(values) || !values.length) return 0;
    return values.reduce((sum, value) => sum + (Number(value) || 0), 0);
  }

  function billTag(bill, compact = false) {
    const discount = billScoreDiscount(bill);
    if (discount <= 0) return "";
    if (Number(bill.payment) <= 0) return compact ? "纯积分" : "纯积分 · 抵扣 " + money(discount);
    return "积分抵扣 " + money(discount);
  }

  function showRecentBills() {
    const scoreTotal = (bills || []).reduce((sum, bill) => sum + billScoreDiscount(bill), 0);
    const scoreCount = (bills || []).filter(bill => billScoreDiscount(bill) > 0).length;
    const pureCount = (bills || []).filter(bill => billScoreDiscount(bill) > 0 && Number(bill.payment) <= 0).length;
    const summary = scoreTotal > 0
      ? '<p class="foot water-bill-score-summary">近期积分抵扣 ' + money(scoreTotal) + ' · ' + scoreCount +
        ' 笔' + (pureCount ? '，其中纯积分 ' + pureCount + ' 笔' : '') + '</p>'
      : "";
    const body = bills?.length ? bills.map((bill, index) => {
      const tag = billTag(bill);
      return '<button type="button" class="water-bill" data-act="water-bill-' + index +
        '"><span><strong>' + esc(billLocation(bill) || "饮水消费") + '</strong><small>' + esc(billTime(bill)) +
        (tag ? ' · ' + esc(tag) : '') + '</small></span><span class="water-bill-amount">' +
        esc(money(bill.payment)) + icon("arrow") + '</span></button>';
    }).join("")
      : '<p class="foot">' + (bills ? '还没有消费记录。' : '尚未读取消费记录，可返回后刷新账单。') + '</p>';
    openSheet("近期消费", summary + body);
  }

  function summaryTiles() {
    const favorites = favoriteKeys();
    const featured = favorites.includes(did) ? [did, ...favorites.filter(key => key !== did)] : favorites;
    const recent = (bills || []).slice(0, 2).map(bill =>
      '<span class="water-tile-row"><span class="water-tile-transaction"><b>' +
      esc(billScoreDiscount(bill) > 0 && Number(bill.payment) <= 0 ? "纯积分" : money(bill.payment)) +
      '</b><small>' + esc(billTime(bill, true)) + '</small></span><small>' +
      esc(billLocation(bill) || "饮水消费") + '</small></span>').join("");
    const saved = featured.slice(0, 2).map(key =>
      '<span class="water-tile-row"><b>' + esc(deviceName(key) || key) + '</b>' +
      (key === did ? '<small class="water-tile-current">当前设备</small>' : '') + '</span>').join("");
    return '<div class="water-tiles">' +
      summaryTile("近期消费", "time", "water-recent-list",
        recent || '<small>' + (bills ? "暂无记录" : "尚未读取") + '</small>') +
      summaryTile("我的收藏", "star", "water-favorites-list",
        saved || '<small>暂无收藏</small>', favorites.length) + '</div>';
  }

  function summaryTile(label, symbol, action, content, count = 0) {
    return '<button type="button" class="card water-tile" data-act="' + action +
      '" aria-haspopup="dialog"><span class="water-tile-top"><span class="water-tile-icon">' +
      icon(symbol) + '</span><strong>' + label + '</strong>' + icon("arrow") +
      '</span><span class="water-tile-copy">' + content + '</span>' +
      (count ? '<small class="water-tile-count">共 ' + count + ' 台</small>' : '') + '</button>';
  }

  function pointsMarkup() {
    const waitMinutes = Math.max(1, Math.ceil(pointsWait / 60000));
    const claim = pointsBusy
      ? '<button type="button" class="tinybtn" disabled>领取中…</button>'
      : pointsDayLocked
        ? '<button type="button" class="tinybtn" disabled>今天已跑满，明天再来</button>'
        : pointsWait > 0
          ? '<button type="button" class="tinybtn" disabled>' + waitMinutes + ' 分钟后再试</button>'
          : btn("一键领取今日积分", "water-points-run", "tinybtn water-points-claim");
    const pointsList = pointsItems.length
      ? '<ul class="points-tasks">' + pointsItems.map(item => {
          const status = item.status === "ok" ? "ok" : item.status === "skipped" ? "skipped" : "failed";
          const mark = status === "ok" ? "+" + (Number(item.score) || 0) : status === "skipped" ? "跳过" : "失败";
          return "<li><div><strong>" + esc(item.name || "任务") + "</strong>" +
            (item.reason ? "<small>" + esc(item.reason) + "</small>" : "") +
            "</div><span>" + mark + "</span></li>";
        }).join("") + "</ul>"
      : "";
    return '<section class="card water-points-card"><h2><button type="button" id="water-points-toggle" class="water-points-toggle"' +
      ' data-act="water-points-toggle" aria-controls="water-points-body" aria-expanded="' + pointsExpanded + '">' +
      '<span>慧生活积分</span><span class="water-points-label"><span>' +
      (pointsExpanded ? '收起' : '查看') + '</span>' + icon("arrow") + '</span></button></h2>' +
      '<div id="water-points-body" class="water-points-body' + (pointsExpanded ? ' expanded">' : '" inert>') +
      '<div class="water-points-content">' +
      (pointsBusy ? '<p class="foot" role="status">领取中，请保持 App 在前台，不要锁屏或切到其他应用。</p>' : "") +
      (score != null ? '<p>可用积分 ' + score + "</p>" : "") +
      (pointsDone ? '<p class="water-flow">本次获得 ' + pointsGained + " 分</p>" : "") +
      pointsList +
      (pointsNote ? '<p class="foot" role="status">' + esc(pointsNote) + "</p>" : "") +
      (scoreIssue ? '<p class="foot" role="status">' + esc(scoreIssue) + "</p>" : "") +
      '<div class="water-actions">' +
      (scoreLoading ? '<button type="button" class="tinybtn" disabled>查询中…</button>' : btn("查积分", "water-score")) +
      claim + '</div><p class="foot water-points-note">非官方实现，请求成功不代表到账，以官方 App 为准。</p></div></div></section>';
  }

  function readyPage() {
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      '<div class="water-ready"><div class="water-heading"><h1>喝水</h1>' +
      (did ? '<button type="button" class="water-header-action" data-act="' +
        (authorized ? 'water-reset"' : 'water-scan"') + (busy ? " disabled" : "") + '>' +
        (authorized ? '结束查看' : icon("scan") + '扫码') + '</button>' : '') + '</div>' +
      '<input id="water-file" type="file" accept="image/*" capture="environment" hidden>' +
      deviceMarkup() + summaryTiles() + pointsMarkup() +
      '<div class="water-footer">' +
      btn("刷新账单", "water-bills", "water-text-button") + btn("退出登录", "water-logout", "water-text-button") + '</div></div>';
  }

  function page() {
    if (!accepted()) { stage = "terms"; return terms(); }
    if (stage === "login") return loginPage();
    return readyPage();
  }

  function decode(file) {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (tab !== "water" || busy || authorized) return;
      let qrData;
      try { qrData = window.readDeviceQr(img); }
      catch { message = "图片识别失败，请重新拍照"; render(); return; }
      if (!qrData) { message = "没识别出二维码，请靠近屏幕并避开反光再拍"; render(); return; }
      const match = /\/q\/\d+\/(\d{6,24})/.exec(qrData) || /(\d{10,24})/.exec(qrData);
      if (!match) { message = "未识别到饮水机二维码"; render(); return; }
      selectDevice(match[1], true);
    };
    img.onerror = () => { URL.revokeObjectURL(url); message = "图片读取失败"; render(); };
    img.src = url;
  }

  function selectDevice(target, readDetails = false) {
    did = target;
    message = "";
    online = null;
    deviceInfo = null;
    render();
    if (readDetails) {
      call("device", {did: target}, info => {
        if (did !== target) return;
        deviceInfo = info;
        if (tab === "water") render();
      }, () => {});
    }
    refreshStatus(() => { if (tab === "water") render(); },
      error => { message = error; if (tab === "water") render(); });
  }

  function refreshStatus(done, failed) {
    const target = did;
    if (!target) return;
    call("status", {did: target}, data => {
      if (did !== target) return;
      online = Number(data.online) || null;
      done(Number.isFinite(data.out) && data.out >= 0 ? data.out : null);
    }, error => { if (did === target) failed(error); });
  }

  function startWater() {
    const target = did;
    busy = true;
    message = "正在读取初始流量…";
    render();
    const authorize = reading => {
      if (tab !== "water") { busy = false; return; }
      call("start", {did: target}, () => {
        if (did !== target) return;
        message = "已授权，请在机器上按「启动」接水";
        authorized = true;
        targetNotified = false;
        peak = 0;
        recordedPeak = 0;
        baseline = reading;
        baselineBeforeStart = reading != null;
        pollUntil = Date.now() + 120000;
        if (tab === "water") render();
        poll();
      });
    };
    refreshStatus(authorize, () => authorize(null));
  }

  /** 结束一次接水后释放设备，回到扫码状态 */
  function release(next) {
    clearTimeout(timer);
    if (authorized && peak > 0) saveWaterSession(did, peak);
    pollUntil = 0; authorized = false; did = ""; baseline = null;
    baselineBeforeStart = false;
    flowing = 0; peak = 0; recordedPeak = 0; lastChange = 0; online = null; deviceInfo = null;
    message = next || "可以扫下一台设备了";
    render();
  }

  function poll() {
    clearTimeout(timer);
    if (tab !== "water" || !did || !accepted()) return;
    if (Date.now() >= pollUntil) {
      release("已停止读取流量，请在饮水机上确认结算状态");
      return;
    }
    timer = setTimeout(() => {
      if (tab !== "water" || !did || !accepted()) return;
      if (Date.now() >= pollUntil) { poll(); return; }
      refreshStatus(reading => {
        if (tab !== "water") return;
        if (reading != null && baseline == null) baseline = reading;
        if (reading != null && baseline != null && reading >= baseline) {
          flowing = reading - baseline;
          if (flowing > peak + 0.005) { peak = flowing; lastChange = Date.now(); }
          if (peak > recordedPeak) {
            addTodayWater(peak - recordedPeak);
            recordedPeak = peak;
          }
        }
        if (authorized && targetMl > 0 && !targetNotified) {
          const litersNow = flowing;
          if (litersNow * 1000 >= targetMl) { targetNotified = true; notice("已接够 " + targetMl + " mL"); }
        }
        const settled = authorized && peak > 0 && Date.now() - lastChange > 8000;
        if (settled) { release("流量已停止变化，请在饮水机上确认结算"); return; }
        render();
        poll();
      }, error => { if (tab === "water") { message = error; render(); poll(); } });
    }, 1500);
  }

  document.addEventListener("change", event => {
    if (!event.target || event.target.id !== "water-file") return;
    const file = event.target.files && event.target.files[0];
    if (file) decode(file);
  });

  function runPoints() {
    const version = sessionVersion;
    pointsBusy = true;
    pointsItems = [];
    pointsGained = 0;
    pointsDone = false;
    pointsNote = "";
    render();
    call("points", {action: "run"}, data => {
      if (version !== sessionVersion) return;
      pointsBusy = false;
      pointsGained = Number(data.gained) || 0;
      const nextScore = Number(data.score);
      if (Number.isFinite(nextScore)) score = nextScore;
      pointsDayLocked = !!data.dayLocked;
      pointsWait = Number(data.wait) || 0;
      pointsNote = typeof data.message === "string" ? data.message : "";
      if (Array.isArray(data.items) && data.items.length) pointsItems = data.items;
      pointsDone = true;
      if (tab === "water") render();
    }, error => {
      if (version !== sessionVersion) return;
      pointsBusy = false;
      pointsNote = error;
      if (error.includes("跑满")) { pointsDayLocked = true; pointsWait = 0; }
      const waitMatch = /还要等\s*(\d+)\s*分钟/.exec(error);
      if (waitMatch) pointsWait = Math.max(1, Number(waitMatch[1]) || 1) * 60000;
      if (tab === "water") render();
    }, 20 * 60 * 1000);
  }

  function action(a) {
    if (a === "water-accept") { localStorage.setItem(TERMS, "1"); stage = "login"; init(); render(); return; }
    if (a === "water-seed" || a === "water-send" || a === "water-login") {
      if (busy || stage !== "login") return;
      phoneDraft = ($("water-phone")?.value || "").trim();
    }
    if (a === "water-seed") { seed = String(Math.random()); message = ""; render(); return; }
    if (a === "water-send") {
      const captcha = ($("water-captcha")?.value || "").trim();
      if (!/^\d{11}$/.test(phoneDraft)) { showLoginMessage("请输入 11 位手机号"); return; }
      if (!seed) { showLoginMessage("先点「获取图形码」"); return; }
      if (!captcha) { showLoginMessage("请输入图形验证码"); return; }
      const recipient = phoneDraft;
      busy = true; message = "正在发送…"; render();
      call("sendCode", { phone: recipient, captcha, seed }, () => {
        phone = recipient;
        message = "短信已发送，请填写验证码";
        seed = "";
        render();
      });
      return;
    }
    if (a === "water-login") {
      const sms = ($("water-sms")?.value || "").trim();
      if (!phone || phone !== phoneDraft) { showLoginMessage("请先为当前手机号发送短信验证码"); return; }
      if (!/^\d{6}$/.test(sms)) { showLoginMessage("请输入 6 位短信验证码"); return; }
      busy = true; message = "正在登录…"; render();
      call("login", { phone, sms }, () => { phoneDraft = null; message = "登录成功"; stage = "ready"; init(); render(); });
      return;
    }
    if (a === "water-scan" && !busy && !authorized) { $("water-file")?.click(); return; }
    if (a === "water-start" && did && !busy && !authorized) { startWater(); return; }
    if (a === "water-recent-list") { showRecentBills(); return; }
    if (a === "water-favorites-list") { showFavorites(); return; }
    const bill = /^water-bill-(\d+)$/.exec(a);
    if (bill) { showBill(Number(bill[1])); return; }
    const selection = /^water-select-(\d{6,24})$/.exec(a);
    if (selection && !busy && !authorized && devices[selection[1]]?.favorite) {
      closeSheet();
      selectDevice(selection[1]);
      return;
    }
    const options = /^water-options-(\d{6,24})$/.exec(a);
    if (options && devices[options[1]]?.favorite) {
      openSheet("收藏选项", '<p>' + esc(deviceName(options[1]) || options[1]) + '</p>',
        btn("返回收藏", "water-favorites-list", "tinybtn ghost") +
        btn("移除收藏", "water-remove-" + options[1], "tinybtn ghost"));
      return;
    }
    const remove = /^water-remove-(\d{6,24})$/.exec(a);
    if (remove && saveDevice(remove[1], {favorite: false})) {
      render();
      showFavorites();
      return;
    }
    if (a === "water-favorite" && did) {
      const label = deviceName(did);
      if (devices[did]?.favorite || label) {
        if (saveDevice(did, {favorite: !devices[did]?.favorite, label})) render();
      } else {
        openSheet("收藏设备", '<div class="account-form"><label>设备名称' +
          '<input id="water-favorite-name" maxlength="40" placeholder="例如宿舍六楼饮水机">' +
          '</label></div>', btn("保存收藏", "water-save-favorite"));
      }
      return;
    }
    if (a === "water-save-favorite" && did) {
      const label = $("water-favorite-name")?.value.trim();
      if (!label) { notice("请输入设备名称"); return; }
      if (saveDevice(did, {favorite: true, label})) { closeSheet(); render(); }
      return;
    }
    if (a === "water-points-toggle") {
      pointsExpanded = !pointsExpanded;
      const toggle = $("water-points-toggle");
      const body = $("water-points-body");
      toggle.setAttribute("aria-expanded", String(pointsExpanded));
      toggle.querySelector(".water-points-label span").textContent = pointsExpanded ? "收起" : "查看";
      body.inert = !pointsExpanded;
      body.classList.toggle("expanded", pointsExpanded);
      return;
    }
    if (a === "water-score" && !scoreLoading) {
      const version = sessionVersion;
      scoreLoading = true;
      scoreIssue = "";
      render();
      const update = (value, issue) => {
        if (version !== sessionVersion) return;
        if (Number.isInteger(value) && value >= 0) score = value;
        scoreIssue = issue;
        scoreLoading = false;
        if (tab === "water") render();
      };
      call("scoreBalance", {}, data => update(data.score, ""), error => update(null, error));
      return;
    }
    if (a === "water-points-run" && !pointsBusy && pointsWait <= 0) {
      openSheet("确认领取今日积分",
        '<p>接下来会逐条请求慧生活的今日积分任务。请求成功不代表一定到账，是否继续？</p>' +
        '<p class="foot">领取过程中请保持「南师一览」在前台，不要锁屏或切到其他应用；离开可能导致任务中断。</p>',
        btn("确认领取", "water-points-confirm") + btn("取消", "close", "tinybtn ghost"));
      return;
    }
    if (a === "water-points-confirm" && !pointsBusy && pointsWait <= 0) {
      closeSheet();
      runPoints();
      return;
    }
    if (a === "water-target") {
      openSheet("接水提醒", '<div class="account-form"><label>接到多少毫升时提醒？' +
        '<input id="water-target-ml" type="number" min="0" inputmode="numeric" value="' + (targetMl || "") +
        '" placeholder="例如 500，留空关闭"></label>' +
        '<p class="foot">只在本机记录，不需要额外权限。</p></div>',
        btn("保存", "water-save-target"));
      return;
    }
    if (a === "water-save-target") {
      const value = Number($("water-target-ml")?.value);
      targetMl = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
      try { localStorage.setItem(TARGET, String(targetMl)); } catch {}
      targetNotified = false;
      closeSheet();
      render();
      return;
    }
    if (a === "water-reset" && !busy) { release("可以扫下一台设备了"); return; }
    if (a === "water-bills" && !busy) { loadBills(); return; }
    if (a === "water-logout" && !busy) {
      busy = true;
      call("logout", {}, () => {
        sessionVersion++;
        todayBill = null;
        todayBillState = "";
        todayBillAttempt = 0;
        bills = score = null;
        scoreLoading = false;
        scoreIssue = "";
        pointsItems = [];
        pointsGained = 0;
        pointsBusy = false;
        pointsWait = 0;
        pointsDayLocked = false;
        pointsNote = "";
        pointsDone = false;
        pointsExpanded = true;
        stage = "login";
        release("已退出");
      });
    }
  }

  function readBillsCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(BILLS) || "null");
      if (!raw || !Array.isArray(raw.bills)) return null;
      if (raw.phone && phone && raw.phone !== phone) return null;
      return raw.bills;
    } catch { return null; }
  }

  function saveBillsCache(list) {
    try { localStorage.setItem(BILLS, JSON.stringify({phone, at: Date.now(), bills: list})); }
    catch {}
  }

  function loadBills() {
    busy = true; message = "正在刷新账单…"; render();
    call("bills", {}, data => {
      bills = Array.isArray(data.bills) ? data.bills : [];
      todayBillAttempt = 0;
      saveBillsCache(bills);
      message = bills.length ? "" : "还没有消费记录";
      if (tab === "water") render();
    });
  }

  function loadPointsStatus() {
    call("points", {action: "status"}, data => {
      pointsDayLocked = !!data.dayLocked;
      pointsWait = Number(data.wait) || 0;
      if (tab === "water") render();
    }, () => {});
  }

  function init() {
    message = "";
    call("session", {}, data => {
      if (data.loggedIn) {
        phone = data.phone || phone;
        stage = "ready";
        // 先渲染本地缓存，网络请求只在用户点「刷新账单/查积分」时触发。
        const cached = readBillsCache();
        if (cached) bills = cached;
        render();
        if (authorized) poll();
        if (!cached) loadBills();
        if (authorized && Date.now() < pollUntil) poll();
      } else {
        stage = "login";
        render();
      }
    });
  }

  return { page, action, init, todaySummary, refreshToday, todayRefreshing: () => todayBillState === "loading" };
})();
