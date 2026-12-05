// U净洗衣：登录、扫码选档、下单、支付宝付款及订单状态。
const ujing = (() => {
  const TERMS = "nynu-ujing-terms-v1";
  const SAVED_STORES = "nynu-ujing-stores-v1";
  const SAVED_WASHERS = "nynu-ujing-washers-v1";
  const RECENT_WASHERS = "nynu-ujing-recent-washers-v1";
  const areas = ["", "东区", "中区", "西区"];
  const eastOther = "东区 其他";
  const buildingKey = /^([东中西]区) ([1-9]\d{0,2})(?:([AB])|号楼)$/;
  const dormBuildings = {
    "东区": ["4号楼", "6号楼", "7号楼", "8号楼", "其他"],
    "中区": ["7A", "7B"],
    "西区": ["7B", "8A", "8B", "9A", "9B", "10A", "10B", "11号楼"],
  };
  const moduleNames = ["2G", "蓝牙（Nordic）", "NB-IoT", "2G + 蓝牙", "NB-IoT + 蓝牙", "蓝牙（Cypress）", "Wi-Fi Mesh", "4G"];
  const orderStatus = {
    10: "待支付", 17: "支付确认中", 20: "已支付，待启动", 21: "启动中",
    22: "筒自洁启动中", 24: "正在投放洗涤剂", 29: "平台保护中，请查看官方 App",
    30: "筒自洁中", 35: "筒自洁完成", 40: "洗衣中", 50: "已完成",
    51: "支付超时", 52: "启动失败", 53: "已取消", 54: "超时未启动",
    60: "设备故障", 61: "设备故障",
  };
  let stage = "terms";
  let phone = "";
  let checkoutEnabled = false;
  let sentPhone = "";
  let resendAt = 0;
  let message = "";
  let serviceClosed = false;
  function closedHours() {
    const fields = new Intl.DateTimeFormat("en-GB", {
      timeZone:"Asia/Shanghai", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
    }).formatToParts(new Date());
    const part = name => Number(fields.find(entry => entry.type === name)?.value || 0);
    const minutes = part("hour") * 60 + part("minute");
    return minutes >= 22 * 60 + 30 || minutes < 6 * 60;
  }
  const isStopped = () => serviceClosed || closedHours();
  let busy = false;
  let device = null;
  let programs = [];
  let warmTip = "";
  let picked = -1;
  let order = null;
  let subjectId = "";
  let temperature = 1;
  let createPending = false;
  let paymentConfirmed = false;
  let payDeadline = 0;
  let payTimer = 0;
  let remainUntil = 0;
  let requestId = 0;
  let pending = null;
  let initTimer = 0;
  let initRetry = 0;
  let bleBusy = false;
  let bleStarted = false;
  let pendingBle = null;
  let nearbyStores = [];
  const nearbyWasherStatus = new Map();
  let nearbyUpdated = 0;
  let queriedBuilding = "";
  let area = 0;
  let selectedBuilding = "";
  let selectedFloor = "";
  let activeStore = null;
  let storeOrigin = "nearby";
  let nearbyOrigin = "ready";
  let storeModels = [];
  let storeUpdated = 0;
  let savedStores = readSaved(SAVED_STORES);
  let savedWashers = readSaved(SAVED_WASHERS);
  let recentWashers = readSaved(RECENT_WASHERS);
  const previewRequests = new Map(), previewStatuses = new Map();
  let previewKey = "", previewAttempt = 0, previewLoading = false, previewSession = 0;

  const accepted = () => localStorage.getItem(TERMS) === "1";
  const enabled = value => [true, 1, "1", "true"].includes(value);
  function display() {
    if (tab !== "ujing") return;
    const focusedTabs = document.activeElement?.closest(".ujing-areas, .ujing-building-tabs");
    render();
    if (focusedTabs) $(focusedTabs.id)?.querySelector('[aria-pressed="true"]')?.focus({preventScroll: true});
  }

  function readSaved(key) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(saved) ? saved.filter(item => item && typeof item.id === "string" &&
        typeof item.name === "string" && (key === SAVED_STORES || typeof item.qrCode === "string")) : [];
    } catch {
      return [];
    }
  }

  function toggleSaved(key, items, item) {
    const saved = items.some(current => current.id === item.id)
      ? items.filter(current => current.id !== item.id) : [...items, item];
    try {
      localStorage.setItem(key, JSON.stringify(saved));
      return saved;
    } catch {
      message = "收藏保存失败，请重试";
      return items;
    }
  }

  function clearDevice() {
    device = null;
    programs = [];
    warmTip = "";
    picked = -1;
    order = null;
    temperature = 1;
    paymentConfirmed = false;
    payDeadline = 0;
    clearTimeout(payTimer);
    remainUntil = 0;
    bleBusy = false;
    bleStarted = false;
    if (pendingBle?.timer) clearTimeout(pendingBle.timer);
    pendingBle = null;
  }

  function stoppedError(value) {
    return /2005|已停用|22:30/.test(String(value || ""));
  }

  function stoppedContent() {
    return '<div class="ujing-closed" role="status"><div class="ujing-closed-mark">停</div>' +
      '<h2>洗衣机已停用</h2><p>每日 22:30–次日 06:00 停止服务，请 06:00 后再使用。</p></div>';
  }

  window.ujingResult = (id, data, error) => {
    clearTimeout(initTimer);
    if (error && stoppedError(error)) serviceClosed = true;
    const preview = previewRequests.get(id);
    if (preview) {
      previewRequests.delete(id);
      clearTimeout(preview.timer);
      if (!error) serviceClosed = false;
      preview.resolve({data, error});
      return;
    }
    if (pending?.id !== id) return;
    const request = pending;
    clearTimeout(request.timer);
    pending = null;
    busy = false;
    if (error) {
      if (data?.loggedIn === false) {
        clearDevice();
        sentPhone = "";
        stage = "login";
        message = pendingDeviceMessage(request.op, error);
      } else if (request.failed) {
        request.failed();
      } else {
        message = pendingDeviceMessage(request.op, error);
      }
    } else {
      serviceClosed = false;
      request.done(data || {});
    }
    display();
    schedulePayCheck();
  };

  function call(op, params, done, failed) {
    const id = "ujing-" + Date.now() + "-" + (++requestId);
    busy = true;
    pending = {id, op, done, failed, timer: setTimeout(() => window.ujingResult(id, null, "U净请求超时，请稍后重试"), op === "session" ? 8000 : 38000)};
    display();
    try { window.CampusAccount.ujingCall(id, op, JSON.stringify(params)); }
    catch { window.ujingResult(id, null, "无法连接 U净，请检查当前应用版本"); }
  }

  window.ujingBleResult = (id, data, error) => {
    if (pendingBle?.id !== id) return;
    const request = pendingBle;
    clearTimeout(request.timer);
    pendingBle = null;
    bleBusy = false;
    if (error) {
      if (stoppedError(error)) serviceClosed = true;
      message = error;
      display();
      return;
    }
    bleStarted = true;
    message = "启动指令已发送，等待机器启动…";
    display();
    setTimeout(loadOrder, 1500);
    setTimeout(loadOrder, 4000);
  };

  function pendingDeviceMessage(op, error) {
    if (op === "programs" && device?.reason) return device.reason + "。设备资料读取失败";
    if (op === "createOrder" && !error.includes("重新扫码")) return error + "。请重新扫码查询已有订单";
    return error;
  }

  function terms() {
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("洗衣", "") +
      '<section class="card"><h2>使用说明</h2>' +
      '<p>按宿舍楼和楼层查洗衣房空闲台数，也可扫码查单台机器的状态和档位。</p>' +
      '<p class="foot">U净登录凭证加密保存在本机。</p></section>' +
      '<div class="water-actions">' + btn("同意并继续", "ujing-accept") +
      btn("返回", "go-home", "tinybtn ghost") + "</div>";
  }

  function loginPage() {
    const disabled = busy ? " disabled" : "";
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      '<section class="card login-card">' +
      '<div class="login-head"><span class="login-badge">' + icon("refresh") + "</span><h2>登录 U净</h2></div>" +
      '<label class="login-field"><span>手机号</span>' +
      '<input id="ujing-phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="11" value="' +
      esc(phone) + '" placeholder="请输入手机号"' + disabled + '></label>' +
      '<div class="login-field"><label for="ujing-code">短信验证码</label><div class="login-row">' +
      '<input id="ujing-code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="请输入短信验证码"' + disabled + '>' +
      '<button type="button" class="login-pill" data-act="ujing-send"' + disabled + ">" +
      (sentPhone ? "重新发送" : "发送短信") + "</button></div></div>" +
      '<button type="button" class="login-submit" data-act="ujing-login"' + disabled + '>登录</button>' +
      '<p id="ujing-login-note" class="login-note" role="status">' + esc(message || "登录凭证加密保存在本机") + "</p>" +
      "</section>";
  }

  function loginNote(text) {
    message = text;
    const note = $("ujing-login-note");
    if (note) note.textContent = text;
  }

  function scanControl(primary = false) {
    return '<input id="ujing-file" type="file" accept="image/*" capture="environment" hidden>' +
      '<button type="button" class="' + (primary ? "account-submit water-primary" : "tinybtn") + '" data-act="ujing-scan"' +
      (primary ? ' aria-describedby="ujing-scan-hint"' : '') + (busy ? " disabled" : "") +
      ">" + icon("scan") + (primary ? "扫一扫" : "拍照扫一扫") + "</button>";
  }

  function ready() {
    const count = savedStores.length + savedWashers.length;
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("洗衣", "") +
      '<div class="ujing-ready"><section class="card water-scan-card">' +
      '<span class="water-device-icon">' + icon("scan") + '</span>' +
      '<p id="ujing-scan-hint" class="water-scan-hint">对准洗衣机上的二维码</p>' +
      scanControl(true) + '</section><div class="water-tiles">' +
      homeTile("附近洗衣机", "按楼栋和楼层查空闲", "pin", "ujing-nearby") +
      homeTile("收藏设备", count ? "已收藏 " + count + " 项" : "暂无收藏", "star", "ujing-favorites") +
      '</div>' +
      '<p class="foot ujing-query-note" role="status">' + esc(message) + '</p>' +
      (busy ? "" : '<div class="water-footer">' + btn("退出 U净登录", "ujing-logout", "water-text-button") + '</div>') + '</div>';
  }

  function homeTile(label, description, glyph, action) {
    return '<button type="button" class="card water-tile ujing-home-tile" data-act="' + action + '">' +
      '<span class="water-tile-top"><span class="water-tile-icon">' + icon(glyph) + '</span>' +
      '<strong>' + esc(label) + '</strong>' + icon("arrow") + '</span><span class="water-tile-copy"><small>' +
      esc(description) + '</small></span></button>';
  }

  function favorites() {
    const rows = favoriteItems().map(item => {
      const status = previewStatuses.get(item.key) || (previewLoading ? "查询中…" : "待查询");
      return queryRow(item.label, item.detail, item.action, status);
    }).join("");
    return btn("‹ 返回 U净", "ujing-query-back", "tinybtn academic-back") + title("收藏设备", "") +
      '<section class="card">' + (rows ? '<div class="ujing-programs">' + rows + '</div>' :
        '<p class="foot">暂无收藏，可在洗衣点或设备详情里收藏。</p>') + '</section>' +
      '<p class="foot ujing-query-note" role="status">' + esc(message) + '</p>';
  }

  function queryRow(name, detail, action, statusMarkup = "", favorite = false) {
    return '<button type="button" class="ujing-program ujing-query-row' + (favorite ? " ujing-query-favorite" : "") +
      '" data-act="' + action + '">' + '<strong>' + esc(name) + '</strong><small>' + esc(detail) +
      statusMarkup + '</small></button>';
  }

  function washerStatusMarkup(status, count) {
    if (isStopped()) {
      return '<span class="ujing-status stopped"><span class="ujing-status-mark" aria-hidden="true"></span>已停用</span>';
    }
    const tone = status === "空闲" ? "free" : status === "占用" ? "busy" : "";
    if (!tone) return esc(status);
    return '<span class="ujing-status ' + tone + '"><span class="ujing-status-mark" aria-hidden="true"></span>' +
      status + (count === undefined ? "" : " " + count) + '</span>';
  }

  function asCount(value) {
    if (value == null || value === "") return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }

  function washerStatus(free) {
    if (free === 1) return "空闲";
    if (free === 0) return "占用";
    return "状态待确认";
  }

  function availabilityMarkup(free, total) {
    if (total === 1) return washerStatusMarkup(washerStatus(free));
    if (total === 0) return "暂无可查设备";
    if (free == null || total == null || free > total) return "空闲数待确认";
    return '<span class="ujing-status-pair">' + washerStatusMarkup("空闲", free) + " " +
      washerStatusMarkup("占用", total - free) + '</span>';
  }

  function favoriteItems() {
    const washers = savedWashers.map((washer, index) => ({
      key: "washer-" + washer.id,
      label: washerPlaceLabel(washer.store) || "洗衣机",
      detail: "",
      action: "ujing-saved-washer-" + index,
      washer,
    }));
    const stores = savedStores.flatMap((store, index) => favoriteWasherForStore(store) ? [] : [{
      key: "store-" + store.id,
      label: washerPlaceLabel(store.name) || "洗衣房",
      detail: "",
      action: "ujing-saved-store-" + index,
      store,
    }]);
    return washers.concat(stores);
  }

  function previewFavorites() {
    return favoriteItems().slice(0, 2);
  }

  function washerStatusFromReply(washer, result) {
    return String(result?.deviceId ?? "") === washer.id ? scannedWasherStatus(result, result.hasOrder) : washerStatus(null);
  }

  function availabilityModels(result) {
    if (!Array.isArray(result?.devices)) return [];
    return result.devices.flatMap(entry => {
      const model = entry?.device;
      if (!model?.deviceTypeName || /烘干机|干衣机|洗鞋|吹风/.test(model.deviceTypeName)) return [];
      return [{name: model.deviceTypeName, free: asCount(model.free), total: asCount(model.total), wait: asCount(model.waitTime)}];
    });
  }

  function queryFavorite(op, args) {
    return new Promise(resolve => {
      const id = "ujing-today-" + Date.now() + "-" + (++requestId);
      const timer = setTimeout(() => window.ujingResult(id, null, "timeout"), 38000);
      previewRequests.set(id, {timer, resolve});
      try { window.CampusAccount.ujingCall(id, op, JSON.stringify(args)); }
      catch { window.ujingResult(id, null, "error"); }
    });
  }

  async function favoriteStatus(item) {
    const washer = item.washer;
    if (washer?.storeId) {
      const store = await queryFavorite("storeAvailability",
        {storeId: washer.storeId, name: washer.store});
      const devices = store?.data?.result?.devices;
      if (!store?.error && Array.isArray(devices) && devices.length) return store;
    }
    if (washer) return queryFavorite("washerStatus", {qrCode: washer.qrCode});
    return queryFavorite("storeAvailability", {
      storeId: item.store.id,
      deviceTypeId: item.store.deviceTypeId,
      name: item.store.name,
    });
  }

  async function refreshToday(force = false) {
    const favorites = favoriteItems();
    if (isStopped()) {
      previewStatuses.clear();
      previewLoading = false;
      if (tab === "home" || stage === "favorites") render();
      return;
    }
    if (!favorites.length || !accepted() || typeof window.CampusAccount?.ujingCall !== "function" || previewLoading) return;
    const key = favorites.map(item => item.key).join(",");
    if (!force && key === previewKey && Date.now() - previewAttempt < 120000) return;
    const session = previewSession;
    previewAttempt = Date.now();
    previewKey = key;
    previewStatuses.clear();
    previewLoading = true;
    if (tab === "home" || stage === "favorites") render();
    await Promise.all(favorites.map(async item => {
      const {data, error} = await favoriteStatus(item);
      if (session !== previewSession) return;
      const result = data?.result;
      let markup = "状态待确认";
      if (data?.loggedIn === false) markup = "请先登录";
      else if (error) markup = stoppedError(error) ? "已停用" : "查询失败";
      else if (!error) {
        const models = availabilityModels(result);
        if (models.length && models.every(({free, total}) => free !== null && total !== null && free <= total)) {
          markup = availabilityMarkup(models.reduce((sum, item) => sum + item.free, 0), models.reduce((sum, item) => sum + item.total, 0));
        } else if (item.washer) {
          markup = washerStatusMarkup(washerStatusFromReply(item.washer, result));
        }
      }
      previewStatuses.set(item.key, isStopped() ? "已停用" : markup);
    }));
    if (session !== previewSession) return;
    previewLoading = false;
    if (tab === "home" || stage === "favorites") render();
  }

  function homeRemainingText() {
    const seconds = Math.max(0, Math.ceil((remainUntil - Date.now()) / 1000));
    if (!seconds) return "即将结束";
    const minutes = Math.floor(seconds / 60);
    return "剩余 " + minutes + ":" + String(seconds % 60).padStart(2, "0");
  }

  function todaySummary() {
    if (accepted() && stage === "terms") init();
    const allFavorites = previewFavorites();
    const running = remainUntil > Date.now();
    const runningId = order?.deviceId || device?.deviceId;
    const runningStoreId = order?.storeId || device?.storeId;
    const runningItem = running ? allFavorites.find(item => item.washer
      ? runningId && item.washer.id === runningId
      : runningStoreId && item.store.id === runningStoreId) || null : null;
    let favorites = running ? allFavorites.slice(0, 2) : allFavorites;
    if (running && runningItem && !favorites.some(item => item.key === runningItem.key)) {
      favorites = [runningItem, ...allFavorites.filter(item => item.key !== runningItem.key)].slice(0, 2);
    }
    if (running && !favorites.length) {
      favorites = [{key: "running", label: order?.storeName || device?.storeName || "洗衣机", detail: ""}];
    }
    const activeKey = runningItem?.key || (running ? favorites[0]?.key : "");
    const refreshable = Boolean(allFavorites.length && accepted() && typeof window.CampusAccount?.ujingCall === "function");
    const list = favorites.length ? '<div class="today-summary today-washer-list">' + favorites.map(item => {
      const isRunning = running && item.key === activeKey;
      const status = isStopped() ? "已停用" : isRunning
        ? '<span class="today-washer-time"><span>洗衣中</span><b id="ujing-home-remaining">' +
          homeRemainingText() + '</b></span>'
        : previewStatuses.get(item.key) || (previewLoading ? "查询中…" : accepted() ? "待查询" : "请先登录");
      return '<div><strong title="' + esc(item.label) + '">' + esc(item.label) + '</strong><small>' +
        status + '</small></div>';
    }).join("") + '</div>' : '<p class="today-mini-empty">暂无收藏设备</p>';
    const windowNote = isStopped() ? '<p class="today-washer-window">22:30–06:00 不可用</p>' : "";
    return {content: list + windowNote, refreshable, loading: previewLoading};
  }

  function favoriteWasherForStore(store) {
    return savedWashers.find(item => item.storeId ? item.storeId === store.id :
      store.total === 1 && item.store === store.name);
  }

  function storeIsFavorite(store) {
    return savedStores.some(item => item.id === store.id) || !!favoriteWasherForStore(store);
  }

  function timeText(value) {
    return new Date(value).toLocaleTimeString("zh-CN", {hour: "2-digit", minute: "2-digit"});
  }

  function buildingName(section, number, unit) {
    return section + " " + number + (unit || "号楼");
  }

  function scannedLocations() {
    const recorded = new Map([...savedWashers, ...recentWashers].map(washer => [washer.id, washer]));
    return [...recorded.values()].filter(washer => washer.store && !nearbyStores.some(store =>
      washer.storeId ? washer.storeId === store.id : washer.store === store.name));
  }

  function matchingStores() {
    if (!selectedBuilding || queriedBuilding !== selectedBuilding) return [];
    const places = nearbyStores.map((store, index) => ({store, name: store.name, action: "ujing-nearby-store-" + index}));
    scannedLocations().forEach((washer, index) => {
      places.push({washer, name: washer.store, action: "ujing-nearby-washer-" + index});
    });
    return places.flatMap(row => {
      const location = storeLocation(row.name);
      if (location.building !== selectedBuilding) return [];
      return [{...row, ...location}];
    });
  }

  function nearbyRows() {
    if (selectedBuilding === eastOther) {
      if (!nearbyUpdated) return "";
      const rows = nearbyStores.map((store, index) => {
        const distance = store.distance === null ? "" : "约 " + store.distance + " 米 · ";
        return queryRow(store.name, distance, "ujing-nearby-store-" + index,
          availabilityMarkup(store.free, store.total), storeIsFavorite(store));
      });
      return '<section class="card"><h2>其他洗衣点</h2><p class="foot">距离按东区宿舍区中心计算，楼栋待确认</p>' +
        (rows.length ? '<div class="ujing-programs">' + rows.join("") + '</div>' :
          '<p class="foot">暂未查到其他洗衣点</p>') + '</section>';
    }
    if (!nearbyUpdated) return "";
    const groups = new Map();
    for (const row of matchingStores()) {
      if (row.washer && busy && !nearbyWasherStatus.has(row.washer.id)) continue;
      const {building, floor} = row;
      if (selectedBuilding && selectedBuilding !== building || selectedFloor && selectedFloor !== floor) continue;
      if (!groups.has(building)) groups.set(building, []);
      groups.get(building).push(row);
    }
    const rows = [...groups].sort(([a], [b]) => compareNames(a, b)).map(([building, list]) =>
      '<section class="card"><h2>' + esc(building) + '</h2><div class="ujing-programs">' +
      list.sort((a, b) => (Number(a.floor) || Infinity) - (Number(b.floor) || Infinity) || compareNames(a.point, b.point))
        .map(({floor, point, store, washer, action}) => {
          const label = [floor === "unknown" ? "" : floor + "楼", point, washer?.name].filter(Boolean).join(" · ");
          const status = washer ? washerStatusMarkup(nearbyWasherStatus.get(washer.id) || washerStatus(null)) :
            availabilityMarkup(store.free, store.total);
          const favorite = washer ? savedWashers.some(item => item.id === washer.id) : storeIsFavorite(store);
          return queryRow(label || "查看空闲", "", action, status, favorite);
        }).join("") + '</div></section>').join("");
    if (rows) return rows;
    if (busy) return "";
    return '<section class="card"><p class="foot">' +
      (selectedFloor && selectedFloor !== "unknown" ? esc(selectedFloor) + " 楼暂未查到洗衣点，可切换楼层或扫码。" :
        "当前筛选条件下暂无洗衣机，可换楼层或扫码。") + '</p></section>';
  }

  function compareNames(a, b) {
    return a.localeCompare(b, "zh-CN", {numeric: true});
  }

  function storeLocation(name) {
    const normalized = name.normalize("NFKC").trim().replace(/[—－]/g, "-");
    const address = /^([东中西]区)[\s-]*(\d+)([A-Z])?(?:号楼洗衣房|号洗衣房|号楼|公寓|宿舍楼|栋)?[\s-]*(.*)$/i.exec(normalized);
    if (!address) {
      const [building, ...points] = normalized.split(/\s*-\s*/);
      return {area: "", building, floor: "unknown", point: points.join("-")};
    }
    const [, section, number, unit = "", point] = address;
    const building = buildingName(section, number, unit.toUpperCase());
    // 西区8-4B1、西区10号楼-3A洗衣房1号机中的字母属于楼栋。
    const compact = !unit && /^(\d{1,2})([AB])(?:洗衣房)?[\s-]*(\d+)(?:号机)?$/i.exec(point);
    if (compact && Number(compact[1]) > 0) {
      return {area: section, building: buildingName(section, number, compact[2].toUpperCase()),
        floor: String(Number(compact[1])), point: compact[3] + "号机"};
    }
    const explicit = /^([东西南北])?(\d{1,2})(?:楼|层)[\s-]*([东西南北])?(.*)$/.exec(point);
    if (explicit && Number(explicit[2]) > 0) {
      // 东区-7东1楼2、东区-6公寓4楼东2 都保留方向和机号。
      const side = explicit[1] || explicit[3];
      const tail = explicit[4].trim();
      const machine = /^(\d+)(?:号机)?$/.exec(tail);
      const label = [side ? side + "侧" : "", machine ? machine[1] + "号机" : tail].filter(Boolean).join(" · ");
      return {area: section, building, floor: String(Number(explicit[2])), point: label};
    }
    const sideFloor = /^(\d{1,2})([东西南北])$/.exec(point);
    if (sideFloor && Number(sideFloor[1]) > 0) {
      return {area: section, building, floor: String(Number(sideFloor[1])), point: sideFloor[2] + "侧"};
    }
    return {area: section, building, floor: "unknown", point};
  }

  function floorOptions() {
    const options = new Set(matchingStores().map(row => row.floor));
    if (selectedFloor) options.add(selectedFloor);
    return [...options].sort((a, b) => (Number(a) || Infinity) - (Number(b) || Infinity));
  }

  function filterButton(label, action, selected) {
    return '<button type="button" class="tinybtn" aria-pressed="' + selected +
      '" data-act="' + action + '"' + (busy ? ' aria-disabled="true"' : '') + '>' + esc(label) + '</button>';
  }

  function buildingLabels(section) {
    const labels = dormBuildings[section] || [];
    const current = selectedBuilding.startsWith(section + " ") ? selectedBuilding.slice(section.length + 1) : "";
    return current && !labels.includes(current) ? [...labels, current] : labels;
  }

  function buildingTabs() {
    const section = areas[area];
    return buildingLabels(section).map((label, index) =>
      filterButton(label, "ujing-building-" + index, section + " " + label === selectedBuilding)
    ).join("");
  }

  function showFloorOptions() {
    const chips = btn("全部楼层", "ujing-choose-floor-all") + floorOptions().map((option, index) => {
      const text = option === "unknown" ? "楼层待确认" : option + "楼";
      return btn(esc(text), "ujing-choose-floor-" + index);
    }).join("");
    openSheet("选择楼层", '<div class="dorm-options">' + chips + '</div>');
  }

  function nearby() {
    const filters = areas.slice(1).map((name, i) => filterButton(name, "ujing-area-" + (i + 1), i + 1 === area)).join("");
    const hasQuery = selectedBuilding && queriedBuilding === selectedBuilding;
    const floorFilter = hasQuery && selectedBuilding !== eastOther && floorOptions().length ? btn(
      selectedFloor === "unknown" ? "楼层待确认" : selectedFloor ? selectedFloor + "楼" : "全部楼层",
      "ujing-select-floor", "tinybtn ghost") : "";
    const back = nearbyOrigin === "scanned" && device ? "‹ 返回设备" : "‹ 返回 U净";
    return '<div class="ujing-nearby-actions">' + btn(back, "ujing-query-back") +
      scanControl() + '</div>' +
      title("附近洗衣房", "点选宿舍楼查询空闲洗衣机") +
      '<section class="card ujing-location-picker">' +
      '<div id="ujing-area-tabs" class="ujing-areas" role="group" aria-label="区位" data-option-group="ujing-area">' +
      '<span class="option-pill" aria-hidden="true" hidden></span>' + filters + '</div>' +
      (area ? '<h2>宿舍楼</h2>' +
        '<div id="ujing-building-tabs" class="ujing-building-tabs" role="group" aria-label="宿舍楼" data-option-group="ujing-building-' +
        area + '"><span class="option-pill" aria-hidden="true" hidden></span>' + buildingTabs() + '</div>' :
        '<p class="foot">先选择所在片区</p>') +
      '</section>' +
      '<p class="foot ujing-query-note" role="status">' + esc(message) + '</p>' +
      '<div id="ujing-nearby-results">' +
      (hasQuery ? '<div class="ujing-result-tools">' +
        (nearbyUpdated ? '<span class="foot">更新于 ' + timeText(nearbyUpdated) + '</span>' : '') +
        (busy ? "" : floorFilter) + refreshButton("刷新洗衣机状态", "ujing-building-refresh", {
          loading:busy, text:nearbyUpdated || busy ? "刷新" : "重试", style:"tinybtn ghost"
        }) + '</div>' : '') +
      nearbyRows() + '</div>';
  }

  function usesNearbyStatus() {
    return storeOrigin === "nearby" && activeStore?.total === 1;
  }

  function storeAvailability() {
    const single = usesNearbyStatus();
    const bookmarked = activeStore.washer ? savedWashers.some(item => item.id === activeStore.washer.id) :
      storeIsFavorite(activeStore);
    const rows = storeModels.map(model => {
      const wait = model.free === 0 && model.wait > 0 ? " · 预计等 " + model.wait + " 分钟" : "";
      return '<div class="ujing-program ujing-query-row"><strong>' + esc(model.name) + '</strong><small>' +
        availabilityMarkup(model.free, model.total) + esc(wait) + '</small></div>';
    }).join("");
    const location = storeLocation(activeStore.name);
    const label = activeStore.washer ? washerPlaceLabel(activeStore.name) :
      [location.building, location.floor !== "unknown" ? location.floor + "楼" : "", location.point].filter(Boolean).join(" · ");
    const singleStatus = activeStore.washer ? nearbyWasherStatus.get(activeStore.washer.id) || washerStatus(null) :
      washerStatus(activeStore.free);
    const status = isStopped() ? stoppedContent() : single ? '<h2>' + washerStatusMarkup(singleStatus) + '</h2>' +
      (singleStatus === "占用" ? '<p class="foot">U净未提供剩余时间</p>' : '') :
      rows ? '<div class="ujing-programs">' + rows + '</div>' :
      activeStore.total > 0 ? '<p class="foot">' + availabilityMarkup(activeStore.free, activeStore.total) + '</p>' : '';
    return btn("‹ 返回", "ujing-query-back", "tinybtn academic-back") + title(esc(label), esc(activeStore.washer?.name || activeStore.name)) +
      '<section class="card">' + status +
      (storeUpdated ? '<p class="foot">上次刷新 ' + timeText(storeUpdated) + '</p>' : '') +
      '<p class="foot" role="status">' + esc(message) + '</p>' +
      '<div class="water-actions">' + refreshButton("刷新设备状态", "ujing-store-refresh", {loading:busy, text:"刷新状态"}) +
      (busy ? "" : btn(bookmarked ? "取消收藏" : "收藏", "ujing-save-store", "tinybtn ghost")) + '</div></section>';
  }

  function queryBuilding() {
    const building = selectedBuilding;
    const other = building === eastOther;
    const code = buildingKey.exec(building);
    if (!other && !code) return;
    const [, section, number, unit = ""] = code || [];
    if (queriedBuilding !== building) { nearbyStores = []; nearbyUpdated = 0; }
    queriedBuilding = building;
    message = other ? "正在查询东区附近的其他洗衣点…" : "正在查询 " + building + "…";
    const rows = new Map();
    const merge = (result, next) => {
      if (!Array.isArray(result?.storeList)) { message = "U净返回的洗衣房列表格式异常"; return; }
      for (const source of result.storeList) {
        if (!source?.id || typeof source.name !== "string" || !source.name.trim()) continue;
        const location = storeLocation(source.name);
        if (other ? location.area : location.building !== building) continue;
        const info = Array.isArray(source.storeInfo) ? source.storeInfo : [];
        const types = info.filter(type => Number(type?.category) === 1);
        if ((other || info.length) && !types.length) continue;
        const sum = field => types.length && types.every(type => asCount(type[field]) !== null)
          ? types.reduce((total, type) => total + asCount(type[field]), 0) : null;
        const id = String(source.id);
        const km = source.distance ? Number(source.distance) : NaN;
        const distance = Number.isFinite(km) && km >= 0 ? Math.round(km * 1000) : null;
        rows.set(id, {id, name: source.name, free: sum("access"), total: sum("num"), distance});
      }
      // 分栋同时有「西区-9B4楼1」和「西区9号楼-3B洗衣房1号机」两种索引。
      if (next && (unit || !rows.size)) { load(next); return; }
      nearbyStores = [...rows.values()];
      if (stage === "nearby") {
        refreshVisibleWashers(() => {
          nearbyUpdated = Date.now();
          if (!rows.size && !other && !matchingStores().length) message = "暂未查到这栋楼的洗衣点";
        });
      } else {
        nearbyUpdated = Date.now();
        const node = rows.get(activeStore.id);
        if (node) {
          activeStore = node;
          storeUpdated = nearbyUpdated;
          message = "";
        } else {
          message = "本次未查到该洗衣点，显示上次状态";
        }
      }
    };
    const load = (keyword, next) => call("buildingStores", {keyword}, ({result}) => merge(result, next));
    if (other) {
      call("eastNearbyStores", {}, ({result}) => merge(result));
      return;
    }
    const plain = section + number;
    const hyphenated = section + "-" + number + unit;
    if (unit) load(hyphenated, plain);
    else load(plain, hyphenated);
  }

  function readWasherStatus(washer, done) {
    const apply = status => {
      nearbyWasherStatus.set(washer.id, status);
      done(status);
    };
    call("washerStatus", {qrCode: washer.qrCode}, ({result}) => {
      apply(washerStatusFromReply(washer, result));
    }, () => apply(washerStatus(null)));
  }

  function refreshVisibleWashers(done) {
    const washers = matchingStores()
      .filter(row => row.washer && (!selectedFloor || row.floor === selectedFloor)).map(row => row.washer);
    let index = 0;
    let incomplete = false;
    function next() {
      if (tab !== "ujing" || stage !== "nearby") return;
      const washer = washers[index++];
      if (!washer) {
        message = incomplete ? "部分洗衣机状态待确认，可刷新重试" : "";
        done();
        return;
      }
      message = "正在更新洗衣机状态…";
      readWasherStatus(washer, status => {
        if (status === "状态待确认") incomplete = true;
        next();
      });
    }
    next();
  }

  function loadAvailability(store, origin) {
    if (activeStore?.id !== store.id) { storeModels = []; storeUpdated = 0; }
    activeStore = {...store, id: String(store.id)};
    storeOrigin = origin;
    stage = "availability";
    if (usesNearbyStatus()) {
      storeModels = [];
      storeUpdated = nearbyUpdated;
      message = "";
      display();
      return;
    }
    message = "正在查询空闲台数…";
    call("storeAvailability", {storeId: activeStore.id, deviceTypeId: activeStore.deviceTypeId,
      name: activeStore.name}, ({result}) => {
      if (!Array.isArray(result?.devices)) { message = "U净未返回这间洗衣房的设备状态"; return; }
      storeModels = availabilityModels(result);
      storeUpdated = Date.now();
      message = storeModels.length ? "" : "U净暂未返回可显示的洗衣机状态";
    });
  }

  function orderCard() {
    const status = paymentConfirmed && [10, 17].includes(Number(order?.status)) ? "已支付，等待订单更新"
      : orderStatus[order?.status] || "订单状态待确认";
    const details = [order?.storeName, order?.deviceNo, order?.deviceWashModel?.workModelName].filter(Boolean);
    const payment = checkoutEnabled && Number(order?.status) === 10 && !paymentConfirmed && !payDeadline && !busy;
    const reopen = Number(order?.status) === 20 && !bleBusy;
    let startNote = "";
    if (Number(order?.status) === 20) {
      startNote = "请在支付宝小程序中启动洗衣机；如果退出了，点下方按钮返回。";
    }
    return '<section class="card"><h2>已有订单</h2><p>' + esc(status) + '</p>' +
      (details.length ? '<p class="foot">' + esc(details.join(" · ")) + '</p>' : '') +
      (remainUntil ? '<p class="foot" id="ujing-remaining">' + remainingText() + '</p>' : '') +
      (startNote ? '<p class="foot">' + startNote + '</p>' : '') +
      (reopen ? '<div class="water-actions">' + btn("返回支付宝启动", "ujing-reopen-alipay") + '</div>' : '') +
      (payment ? '<div class="water-actions">' + btn("去支付宝付款", "ujing-alipay") + '</div>' : '') +
      '</section>';
  }

  function remainingText() {
    const seconds = Math.max(0, Math.ceil((remainUntil - Date.now()) / 1000));
    if (!seconds) return "预计洗衣时间已到，请刷新订单状态";
    return "剩余 " + Math.floor(seconds / 60) + " 分 " + seconds % 60 + " 秒";
  }

  function warmTipsMarkup(tip) {
    if (typeof tip !== "string") return "";
    const lines = tip.replace(/^\s*温馨提示\s*[：:]?\s*/, "")
      .split(/[\r\n]+|[^\S\r\n]+(?=[1-9]\d?[.．、）)](?!\d))|(?<=[。！？；!?;])(?=[1-9]\d?[.．、）)](?!\d))/)
      .map(line => line.trim()).filter(Boolean);
    return lines.length ? '<aside class="ujing-warm-tips foot"><strong>温馨提示</strong>' +
      lines.map(line => '<p>' + esc(line) + '</p>').join("") + '</aside>' : "";
  }

  function scanned() {
    const rows = programs.map((model, index) =>
      '<button type="button" class="ujing-program' + (index === picked ? " picked" : "") +
      '" aria-pressed="' + (index === picked) + '" data-act="ujing-pick-' + index + '">' +
      '<strong>' + esc(model.workModelName) + '</strong><small>' +
      esc(model.time + " 分钟 · ¥" + (model.cents / 100).toFixed(2)) + '</small></button>'
    ).join("");
    const temperatures = device.temperatureEnabled ? '<p class="foot">水温</p><div class="water-actions">' +
      ["常温", "30℃", "40℃", "60℃"].map((label, i) =>
        '<button type="button" class="tinybtn" aria-pressed="' + (temperature === i + 1) +
        '" data-act="ujing-temp-' + (i + 1) + '">' + label + (temperature === i + 1 ? " ✓" : "") + '</button>'
      ).join("") + '</div>' : '';
    const list = isStopped() ? "" : rows && !device.orderId ? '<section class="card"><h2>档位</h2><div class="ujing-programs">' + rows + '</div>' +
      warmTipsMarkup(warmTip) +
      (checkoutEnabled ? temperatures : '') + (checkoutEnabled && picked >= 0 && !busy && !createPending && !device.requiresSupplies
        ? '<div class="water-actions">' + btn("核对并下单", "ujing-review-order") + '</div>' : '') + '</section>' : "";
    const name = deviceLabel();
    const place = washerPlaceLabel(device.storeName);
    const status = scannedWasherStatus(device, Boolean(device.orderId));
    const showReason = status === "状态待确认" || message !== device.reason;
    const back = {nearby: "‹ 返回洗衣房", favorites: "‹ 返回收藏"};
    const moduleName = moduleNames[asCount(device.moduleType)];
    return (busy ? '' : device.orderId ? btn("‹ 返回今天", "go-home", "tinybtn academic-back")
      : btn(back[device.scanOrigin] || "‹ 重新扫码", "ujing-reset", "tinybtn academic-back")) +
      title(esc(place || name), place ? esc(name) : "") +
      '<section class="card">' + (!device.orderId && !busy ? (isStopped() ? stoppedContent() :
        '<h2>' + washerStatusMarkup(status) + '</h2>') : '') +
      (moduleName ? '<p class="foot">通信模块 · ' + esc(moduleName) + '</p>' : '') +
      '<div class="water-actions">' + (currentWasherLocation() ?
        btn("查同楼层洗衣机", "ujing-current-floor", "tinybtn ghost") : '') +
      (device.qrCode && device.deviceId ? btn(savedWashers.some(washer => washer.id === device.deviceId) ? "取消收藏机器" : "收藏机器",
        "ujing-save-washer", "tinybtn ghost") : '') + '</div></section>' +
      (device.orderId ? orderCard() : "") + list +
      (!isStopped() && showReason && message ? '<p class="foot" role="status">' + esc(message) + '</p>' : '') +
      (busy || isStopped() ? '' : device.orderId
        ? '<div class="water-actions">' +
          (checkoutEnabled && (payDeadline || [10, 17].includes(Number(order?.status))) ? btn("查询付款结果", "ujing-pay-status") : '') +
          btn("刷新订单状态", "ujing-order-detail", "tinybtn ghost") +
          ([50, 51, 52, 53, 54].includes(Number(order?.status)) ? btn("继续扫码", "ujing-reset", "tinybtn ghost") : '') + '</div>'
        : !rows && device.available
        ? btn("重新读取档位", "ujing-programs", "tinybtn ghost") : '');
  }

  function washerPlaceLabel(value) {
    return typeof value === "string" ? value.trim().replace(/\s*[-—－]\s*/g, " · ") : "";
  }

  function deviceLabel() {
    return device.deviceName || (device.deviceNo ? device.deviceNo + " 号" : "") + (device.deviceTypeName || "洗衣机");
  }

  function page() {
    if (!accepted()) return terms();
    if (stage === "login") return loginPage();
    if (stage === "scanned") return scanned();
    if (stage === "ready") return ready();
    if (stage === "favorites") return favorites();
    if (stage === "nearby") return nearby();
    if (stage === "availability") return storeAvailability();
    return btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("洗衣", "") + '<p class="foot" role="status">' + esc(message || "正在读取登录状态…") + '</p>' +
      (busy ? "" : btn("重试", "ujing-session", "tinybtn ghost"));
  }

  function loadPrograms() {
    message = "正在读取洗衣档位…";
    call("programs", {deviceId: device.deviceId}, ({result}) => {
      device.storeName = result.storeName || device.storeName;
      device.deviceNo = result.deviceNo || device.deviceNo;
      device.deviceTypeName = result.deviceTypeName || device.deviceTypeName;
      device.deviceName = result.deviceName || device.deviceName;
      device.deviceTypeId = result.deviceTypeId ?? device.deviceTypeId;
      device.moduleType = result.moduleType ?? device.moduleType;
      device.macAddress = result.macAddress || device.macAddress || "";
      device.storeId = result.storeId;
      device.serviceSubjectId = result.serviceSubjectId;
      device.temperatureEnabled = enabled(result.isWashTemperatureEnable);
      device.requiresSupplies = enabled(result.isForceDetergent) || enabled(result.isForceDisinfectant);
      rememberScan();
      if (device.orderId) { loadOrder(); return; }
      if (!device.available) { message = device.reason || "U净尚未确认这台洗衣机可用"; return; }
      warmTip = result.warmTip || "";
      const models = Array.isArray(result.deviceWashModel) ? result.deviceWashModel : [];
      programs = models.flatMap(model => {
        if (!model?.workModelName || enabled(model.hide)) return [];
        const rawPrice = Number(model.promotionPrice) > 0 ? model.promotionPrice : model.basePrice;
        const cents = Number(rawPrice);
        if (rawPrice == null || rawPrice === "" || !Number.isSafeInteger(cents) || cents < 0) return [];
        if (model.time == null || model.time === "" || !Number.isFinite(Number(model.time)) || Number(model.time) < 0) return [];
        return [{...model, cents}];
      });
      picked = programs.findIndex(model => enabled(model.isDefault));
      message = createPending ? "还有待确认的下单请求，请重新扫描原机器核对订单"
        : device.requiresSupplies ? "这台机器要求选择洗涤用品，请到 U净官方 App 下单"
        : programs.length ? "" : "U净暂无可显示的档位";
    });
  }

  function loadOrder() {
    message = "正在查询已有订单…";
    call("orderDetail", {orderId: device.orderId}, ({result}) => {
      order = result;
      device.deviceId = result.deviceId || device.deviceId;
      device.deviceNo = result.deviceNo || device.deviceNo;
      device.deviceTypeName = result.deviceTypeName || device.deviceTypeName;
      device.storeName = result.storeName || device.storeName;
      device.deviceTypeId = result.deviceTypeId ?? device.deviceTypeId;
      device.moduleType = result.moduleType ?? device.moduleType;
      device.macAddress = result.macAddress || device.macAddress || "";
      device.storeId = result.storeId || device.storeId || "";
      device.serviceSubjectId = result.serviceSubjectId || device.serviceSubjectId || subjectId;
      const seconds = Number(result.remainTime);
      remainUntil = Number(result.status) === 40 && Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 : 0;
      if ([20, 21, 22, 24, 29, 30, 35, 40, 50, 51, 52, 53, 54, 60, 61].includes(Number(result.status))) {
        payDeadline = 0;
      }
      message = "";
      if (tab === "home") render();
    });
  }

  function reviewOrder() {
    const model = programs[picked];
    if (!device.available || device.requiresSupplies || device.orderId || !model || createPending) return;
    const price = (model.cents / 100).toFixed(2);
    openSheet("确认洗衣订单",
      '<p>' + esc([deviceLabel(), model.workModelName, "¥" + price].join(" · ")) + '</p>' +
      '<p class="foot">确认后创建订单并预约这台机器，付款在下一步完成。</p>',
      btn("确认下单", "ujing-create-order"));
  }

  function createOrder() {
    const model = programs[picked];
    if (!device.available || device.requiresSupplies || device.orderId || !model || createPending || !$("dialog")?.open) return;
    closeSheet();
    createPending = true;
    message = "正在创建订单…";
    const params = {deviceId: device.deviceId, deviceTypeId: device.deviceTypeId,
      storeId: device.storeId, washModelId: model.workModelId,
      serviceSubjectId: device.serviceSubjectId || subjectId,
      macAddress: device.macAddress || "", moduleType: device.moduleType ?? -1};
    if (device.temperatureEnabled) params.washTemperatureId = temperature;
    call("createOrder", params, ({result}) => {
      device.orderId = String(result.orderId);
      createPending = false;
      order = null;
      loadOrder();
    });
  }

  function pay() {
    if (!device.orderId || Number(order?.status) !== 10 || payDeadline || paymentConfirmed) return;
    message = "正在打开支付宝…";
    call("alipay", {orderId: device.orderId, deviceId: device.deviceId,
      serviceSubjectId: device.serviceSubjectId || subjectId}, ({result}) => {
      if (result?.confirming || result?.opened) {
        payDeadline = Date.now() + 60000;
        message = result.confirming ? "等待 U净确认付款结果" : "已打开支付宝，付款后返回这里";
      } else {
        message = "未能拉起支付宝，请用官方 App 完成支付";
      }
    });
  }

  function reopenAlipay() {
    if (!device?.orderId || Number(order?.status) !== 20) return;
    message = "正在返回支付宝…";
    call("reopenAlipay", {orderId: device.orderId}, data => {
      if (data?.opened) message = "已打开支付宝，请从最近使用的小程序进入并启动";
      else message = "没有找到支付宝启动页，请到支付宝小程序里启动";
    });
  }

  function bleStart() {
    if (bleBusy || bleStarted || !device?.orderId || Number(order?.status) !== 20) return;
    if (!device.macAddress) { message = "这台机器没有蓝牙地址，请重新扫码"; display(); return; }
    if (typeof window.CampusAccount?.ujingBleStart !== "function") {
      message = "当前版本不支持蓝牙启动"; display(); return;
    }
    const id = "ujing-ble-" + Date.now() + "-" + (++requestId);
    bleBusy = true;
    message = "正在连接洗衣机…";
    display();
    const timer = setTimeout(() => {
      if (pendingBle?.id !== id) return;
      pendingBle = null;
      bleBusy = false;
      message = "蓝牙启动超时，请靠近机器重试";
      display();
    }, 45000);
    pendingBle = {id, timer};
    try {
      window.CampusAccount.ujingBleStart(id, JSON.stringify({
        deviceId: device.deviceId,
        orderId: device.orderId,
        macAddress: device.macAddress,
        moduleType: device.moduleType,
      }));
    } catch {
      clearTimeout(timer);
      pendingBle = null;
      bleBusy = false;
      message = "无法调用蓝牙启动";
      display();
    }
  }

  function confirmBleStart() {
    if (bleBusy || bleStarted || !device?.orderId || Number(order?.status) !== 20) return;
    openSheet("确认启动洗衣机",
      '<p>' + esc([deviceLabel(), device.storeName].filter(Boolean).join(" · ")) + '</p>' +
      '<p class="foot">请确认已站在机器旁、机器内没有他人衣物，然后再启动。</p>',
      btn("确认启动", "ujing-ble-confirm"));
  }

  function checkPay() {
    if (busy || tab !== "ujing" || stage !== "scanned" || !device?.orderId) return;
    call("payStatus", {orderId: device.orderId}, ({result}) => {
      if (String(result.status) === "3") {
        payDeadline = 0;
        paymentConfirmed = true;
        loadOrder();
      } else if (!payDeadline || Date.now() >= payDeadline) {
        payDeadline = 0;
        message = "暂未确认付款，可稍后再查询";
        loadOrder();
      }
    });
  }

  function schedulePayCheck() {
    clearTimeout(payTimer);
    if (!payDeadline || tab !== "ujing" || stage !== "scanned" || document.hidden || busy) return;
    const remaining = payDeadline - Date.now();
    if (remaining <= 0) {
      payDeadline = 0;
      message = "付款暂未确认，可手动查询原订单";
      display();
      return;
    }
    payTimer = setTimeout(checkPay, Math.min(remaining, 2000));
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && tab === "ujing" && payDeadline) checkPay();
  });
  setInterval(() => {
    if (!remainUntil || document.hidden) return;
    if (Date.now() >= remainUntil) {
      remainUntil = 0;
      if (tab === "home") render();
      const detail = $("ujing-remaining");
      if (detail) detail.textContent = remainingText();
      return;
    }
    const countdown = $("ujing-remaining");
    if (countdown && tab === "ujing") countdown.textContent = remainingText();
    const home = $("ujing-home-remaining");
    if (home && tab === "home") home.textContent = homeRemainingText();
  }, 1000);

  function rememberScan() {
    if (!device.qrCode || !device.deviceId || !device.storeName || !device.deviceNo && !device.deviceName) return;
    const washer = {id: device.deviceId, name: deviceLabel(), store: device.storeName,
      storeId: String(device.storeId || ""), qrCode: device.qrCode};
    recentWashers = [washer, ...recentWashers.filter(item => item.id !== washer.id)].slice(0, 12);
    try { localStorage.setItem(RECENT_WASHERS, JSON.stringify(recentWashers)); }
    catch { /* 最近扫码仍在本次会话里可查。 */ }
  }

  function scannedWasherStatus(result, existingOrder) {
    if (isStopped()) return "已停用";
    const reason = typeof result.reason === "string" ? result.reason : "";
    if (/不在使用时间/.test(reason)) return "暂停开放";
    const occupied = /(?:设备|机器|洗衣机)(?:正在)?(?:使用中|运行中)|^洗衣中$/.test(reason);
    const free = enabled(result.createOrderEnabled) && !existingOrder ? 1 : occupied ? 0 : null;
    return washerStatus(free);
  }

  function scan(qrCode, scanOrigin = "ready") {
    message = "正在查询洗衣机…";
    call("scan", {qrCode}, ({result, orderPending}) => {
      const deviceId = String(result.deviceId ?? "");
      const orderId = String(result.orderId ?? "");
      const existingOrder = /^[0-9]{1,32}$/.test(orderId) && /[1-9]/.test(orderId);
      const available = enabled(result.createOrderEnabled);
      if (scanOrigin === "nearby" && deviceId) {
        nearbyWasherStatus.set(deviceId, scannedWasherStatus(result, existingOrder));
      }
      if (!deviceId && !existingOrder && !result.reason) {
        message = "二维码未返回可识别的洗衣机";
        return;
      }
      clearDevice();
      device = {...result, available, deviceId, qrCode, scanOrigin, orderId: existingOrder ? orderId : ""};
      stage = "scanned";
      createPending = orderPending === true;
      if (deviceId) loadPrograms();
      else if (existingOrder) loadOrder();
      else message = result.reason || "U净尚未确认这台洗衣机可用";
    });
  }

  function decode(file, origin) {
    busy = true;
    message = "正在识别二维码…";
    display();
    const img = new Image();
    const url = URL.createObjectURL(file);
    const fail = text => {
      busy = false;
      message = text;
      display();
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (tab !== "ujing") { busy = false; return; }
      try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qrCode = window.jsQR?.(pixels.data, pixels.width, pixels.height)?.data?.trim();
        if (!qrCode || qrCode.length > 2048) {
          fail("没识别出洗衣机二维码，请靠近一点重拍");
          return;
        }
        scan(qrCode, origin);
      } catch {
        fail("图片识别失败，请重新拍照");
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail("图片读取失败"); };
    img.src = url;
  }

  document.addEventListener("change", event => {
    if (tab !== "ujing" || !["ready", "nearby"].includes(stage) || busy || event.target?.id !== "ujing-file") return;
    const file = event.target.files?.[0];
    if (file) decode(file, stage);
  });

  function selectArea(nextArea) {
    area = nextArea;
    selectedBuilding = "";
    selectedFloor = "";
    queriedBuilding = "";
    nearbyStores = [];
    nearbyUpdated = 0;
  }

  function currentWasherLocation() {
    if (!device?.storeName) return null;
    const location = storeLocation(device.storeName);
    return location.floor !== "unknown" && buildingKey.test(location.building) ? location : null;
  }

  function openNearbyAt(location, origin = "ready") {
    selectArea(areas.indexOf(location.area));
    stage = "nearby";
    nearbyOrigin = origin;
    selectedBuilding = location.building;
    selectedFloor = location.floor;
    queryBuilding();
  }

  function openDormNearby() {
    const dorm = dormPower.washerLocation();
    if (!dorm || !dorm.building) return;
    const areaPrefix = /^([东中西])(?:校?区)?$/.exec(dorm.area.normalize("NFKC"));
    const name = dorm.building.normalize("NFKC").toUpperCase().replace(/[()]/g, "");
    const building = /^(?:([东中西])(?:校?区)?[\s-]*)?(?:第)?([1-9]\d{0,2})([AB])?(?:号?(?:学生)?(?:公寓|宿舍楼|楼|栋)|号)?(?:[\s-]*([AB])(?:面|栋|座|区|单元)?)?$/.exec(name);
    if (!building) return;
    const [, prefix, number, leadingUnit, trailingUnit] = building;
    if ((prefix && areaPrefix && prefix !== areaPrefix[1]) ||
        (leadingUnit && trailingUnit && leadingUnit !== trailingUnit)) return;
    const direction = areaPrefix?.[1] || prefix;
    if (!direction) return;
    const section = direction + "区";
    const unit = leadingUnit || trailingUnit || "";
    const label = number + (unit || "号楼");
    if (!dormBuildings[section]?.includes(label)) return;
    clearDevice();
    openNearbyAt({area: section, building: buildingName(section, number, unit), floor: dorm.floor ? String(dorm.floor) : ""});
    return true;
  }

  function queryAction(a) {
    if (a === "ujing-query-back" && ["nearby", "favorites", "availability"].includes(stage)) {
      if (stage === "availability") stage = storeOrigin;
      else stage = stage === "nearby" && nearbyOrigin === "scanned" && device ? "scanned" : "ready";
      message = stage === "scanned" && !device?.available ? device?.reason || "" : "";
      display();
      schedulePayCheck();
      return true;
    }
    if (stage === "ready" && (a === "ujing-nearby" || a === "ujing-favorites")) {
      if (a === "ujing-nearby" && !createPending && openDormNearby()) return true;
      stage = a === "ujing-nearby" ? "nearby" : "favorites";
      if (stage === "nearby") nearbyOrigin = "ready";
      message = "";
      display();
      if (stage === "favorites") refreshToday(true);
      return true;
    }
    if (a === "ujing-building-refresh" && stage === "nearby" && selectedBuilding) { queryBuilding(); return true; }
    const areaPick = /^ujing-area-([1-3])$/.exec(a);
    if (areaPick && stage === "nearby") {
      const nextArea = Number(areaPick[1]);
      if (area === nextArea) return true;
      selectArea(nextArea);
      message = "";
      display();
      return true;
    }
    const buildingPick = /^ujing-building-(\d+)$/.exec(a);
    if (stage === "nearby" && buildingPick) {
      const section = areas[area];
      const label = buildingLabels(section)[Number(buildingPick[1])];
      if (label === undefined) return true;
      const building = section + " " + label;
      if (building !== selectedBuilding) {
        selectedBuilding = building;
        selectedFloor = "";
      }
      if (queriedBuilding !== building || !nearbyUpdated) queryBuilding();
      return true;
    }
    if (stage === "nearby" && a === "ujing-select-floor" && selectedBuilding) {
      showFloorOptions();
      return true;
    }
    const choice = /^ujing-choose-floor-(all|\d+)$/.exec(a);
    if (stage === "nearby" && choice && $("dialog")?.open) {
      const value = choice[1] === "all" ? "" : floorOptions()[Number(choice[1])];
      if (value !== undefined) {
        selectedFloor = value;
        closeSheet();
        queryBuilding();
      }
      return true;
    }
    const location = /^ujing-(nearby-store|nearby-washer|saved-store|saved-washer)-(\d+)$/.exec(a);
    if (location) {
      const index = Number(location[2]);
      if (location[1] === "nearby-store" && stage === "nearby" && nearbyStores[index]) loadAvailability(nearbyStores[index], "nearby");
      if (location[1] === "nearby-washer" && stage === "nearby") {
        const washer = scannedLocations()[index];
        if (washer) loadAvailability({id: washer.id, name: washer.store, total: 1, washer}, "nearby");
      }
      if (location[1] === "saved-store" && stage === "favorites" && savedStores[index]) loadAvailability(savedStores[index], "favorites");
      if (location[1] === "saved-washer" && stage === "favorites" && savedWashers[index]) scan(savedWashers[index].qrCode, "favorites");
      return true;
    }
    if (stage === "availability" && a === "ujing-store-refresh") {
      if (activeStore.washer) {
        message = "正在更新洗衣机状态…";
        readWasherStatus(activeStore.washer, status => {
          if (status !== "状态待确认") storeUpdated = Date.now();
          message = status === "状态待确认" ? "U净暂未返回此设备状态" : "";
        });
      } else if (usesNearbyStatus()) queryBuilding();
      else loadAvailability(activeStore, storeOrigin);
      return true;
    }
    if (stage === "availability" && a === "ujing-save-store") {
      const {id, name, deviceTypeId, washer} = activeStore;
      const savedWasher = washer || favoriteWasherForStore(activeStore);
      if (savedWasher) savedWashers = toggleSaved(SAVED_WASHERS, savedWashers, savedWasher);
      if (!savedWasher || savedStores.some(item => item.id === id)) {
        savedStores = toggleSaved(SAVED_STORES, savedStores, {id, name, deviceTypeId});
      }
      display();
      return true;
    }
    if (stage === "scanned" && a === "ujing-current-floor") {
      const location = currentWasherLocation();
      if (location) openNearbyAt(location, "scanned");
      return true;
    }
    if (stage === "scanned" && a === "ujing-save-washer" && device.qrCode && device.deviceId) {
      savedWashers = toggleSaved(SAVED_WASHERS, savedWashers,
        {id: device.deviceId, name: deviceLabel(), store: device.storeName || "",
          storeId: String(device.storeId || ""), qrCode: device.qrCode});
      display(); return true;
    }
    return false;
  }

  function action(a) {
    if (tab !== "ujing" || busy) return;
    if (queryAction(a)) return;
    if (a === "ujing-accept") { localStorage.setItem(TERMS, "1"); init(); return; }
    if (a === "ujing-session") { init(); return; }
    if (a === "ujing-send" || a === "ujing-login") {
      if (stage !== "login") return;
      phone = ($("ujing-phone")?.value || "").trim();
      if (!/^1\d{10}$/.test(phone)) { loginNote("请输入 11 位手机号"); return; }
      if (a === "ujing-send") {
        const remaining = Math.ceil((resendAt - Date.now()) / 1000);
        if (remaining > 0) { loginNote("请在 " + remaining + " 秒后重试"); return; }
        message = "正在发送短信…";
        resendAt = Date.now() + 60000;
        call("sendCode", {phone}, () => { sentPhone = phone; message = "短信已发送，请输入验证码"; });
        return;
      }
      const code = ($("ujing-code")?.value || "").trim();
      if (sentPhone !== phone) { loginNote("请先向当前手机号发送验证码"); return; }
      if (!/^\d{4,8}$/.test(code)) { loginNote("请输入短信验证码"); return; }
      message = "正在登录…";
      call("login", {phone, code}, data => {
        if (!data.loggedIn) { message = "U净登录未确认"; return; }
        sentPhone = "";
        clearDevice();
        restoreAccount(data);
        if (stage === "ready" && !createPending) message = "登录成功，可以扫码";
      });
      return;
    }
    if (a === "ujing-scan" && ["ready", "nearby"].includes(stage)) { $("ujing-file")?.click(); return; }
    if (a === "ujing-reset" && stage === "scanned") {
      const previous = device?.scanOrigin || "ready";
      clearDevice(); stage = previous; message = ""; display(); return;
    }
    if (a === "ujing-logout" && stage === "ready") {
      message = "正在退出登录…";
      call("logout", {}, () => {
        clearDevice(); phone = ""; sentPhone = ""; subjectId = ""; createPending = false;
        nearbyWasherStatus.clear();
        previewSession++; previewStatuses.clear(); previewAttempt = 0; previewLoading = false;
        stage = "login"; message = "已退出 U净登录";
      });
      return;
    }
    if (stage !== "scanned") return;
    if (a === "ujing-reopen-alipay" && Number(order?.status) === 20) { reopenAlipay(); return; }
    if (a === "ujing-ble-start") { confirmBleStart(); return; }
    if (a === "ujing-ble-confirm" && $("dialog")?.open) { closeSheet(); bleStart(); return; }
    if (a === "ujing-review-order" && checkoutEnabled) { reviewOrder(); return; }
    if (a === "ujing-create-order" && checkoutEnabled) { createOrder(); return; }
    if (a === "ujing-alipay" && checkoutEnabled) { pay(); return; }
    if (a === "ujing-pay-status" && checkoutEnabled) { checkPay(); return; }
    if (a === "ujing-programs" && device.available && !device.orderId) { loadPrograms(); return; }
    if (a === "ujing-order-detail" && device.orderId) { loadOrder(); return; }
    const pick = /^ujing-pick-(\d+)$/.exec(a);
    if (pick && programs[Number(pick[1])]) { picked = Number(pick[1]); display(); }
    const temp = /^ujing-temp-([1-4])$/.exec(a);
    if (temp && device.temperatureEnabled) { temperature = Number(temp[1]); display(); }
  }

  function restoreAccount(data) {
    checkoutEnabled = data.checkoutEnabled === true;
    subjectId = data.serviceSubjectId || "";
    createPending = data.orderPending === true;
    if (data.orderId) {
      if (device?.orderId !== data.orderId) {
        clearDevice();
        device = {deviceId: data.deviceId || "", orderId: data.orderId,
          storeId: data.storeId || "", deviceTypeId: data.deviceTypeId || 0,
          macAddress: data.macAddress || "", moduleType: data.moduleType ?? -1,
          serviceSubjectId: data.serviceSubjectId || subjectId};
      }
      stage = "scanned";
      if (payDeadline) checkPay();
      else if (device.deviceId && !device.serviceSubjectId) loadPrograms();
      else loadOrder();
    } else {
      clearDevice();
      stage = "ready";
      message = createPending ? "还有待确认的下单请求，请重新扫描原机器核对订单" : "";
      selectArea(0);
    }
  }

  function init(retry = false) {
    if (!accepted()) { stage = "terms"; display(); return; }
    if (!retry) initRetry = 0;
    if (busy) {
      if (!retry || pending?.op !== "session") return;
      clearTimeout(pending.timer);
      pending = null;
      busy = false;
    }
    stage = "checking";
    message = "正在读取登录状态…";
    call("session", {}, data => {
      phone = data.phone || phone;
      message = "";
      if (data.loggedIn) restoreAccount(data);
      else { clearDevice(); stage = "login"; }
    });
    clearTimeout(initTimer);
    initTimer = setTimeout(() => {
      if (stage !== "checking" || !busy || pending?.op !== "session") return;
      if (initRetry++ < 1) {
        clearTimeout(pending.timer);
        pending = null;
        busy = false;
        init(true);
      } else {
        window.ujingResult(pending.id, null, "U净登录状态读取超时，请点重试");
      }
    }, 4000);
  }

  return { page, action, init, todaySummary, refreshToday };
})();
