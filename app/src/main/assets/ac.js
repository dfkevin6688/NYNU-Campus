/* 空调红外遥控：仅格力（YAC/YAW1F 64 位）。协议编码在 Java 侧 AcIr.java。 */
(function () {
  "use strict";

  const KEY = "nynu-ac-state";
  const MODES = [["auto", "自动"], ["cool", "制冷"], ["heat", "制热"], ["fan", "送风"], ["dry", "除湿"]];
  const FANS = [["auto", "自动"], ["low", "低风"], ["mid", "中风"], ["high", "高风"]];

  const DISPLAY_TEMPS = [[1, "设定温度"], [2, "室内温度"], [0, "不显示"]];
  let state = load();
  let confirmedState = {...state};
  let queuedState = null;
  let pendingCommand = null;
  let commandId = 0;
  let cachedPage = null;

  function load() {
    const fallback = { power: true, mode: "cool", temp: 26, fan: "auto",
      swingV: 1, swingH: 0, variant: 1, modelA: true,
      turbo: false, xfan: false, econo: false,
      sleep: false, displayTemp: 1 };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      const merged = saved && typeof saved === "object" ? Object.assign(fallback, saved) : fallback;
      // 校验 A 是库里的简化公式，格力实机实测不认；没手动选过的状态迁到 B。
      if (!merged.variantChosen && merged.variant === 0) merged.variant = 1;
      if (merged.displayTemp === 0 && merged.displayTempChosen !== true) merged.displayTemp = 1;
      if (!DISPLAY_TEMPS.some(([id]) => id === merged.displayTemp)) merged.displayTemp = 1;
      if (merged.light === false) {
        merged.displayTemp = 0;
        merged.displayTempChosen = true;
      }
      delete merged.light;
      return merged;
    } catch { return fallback; }
  }
  function save(settings) {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
  }
  let supportCache = null;
  function supported() {
    if (supportCache !== null) return supportCache;
    try {
      supportCache = typeof window.CampusAccount?.acIrSupported === "function" &&
        window.CampusAccount.acIrSupported();
    } catch { supportCache = false; }
    return supportCache;
  }
  function modeLabel(value) { return MODES.find(([id]) => id === value)?.[1] || "制冷"; }

  function optionsBits(settings) {
    let bits = 0;
    if (settings.turbo) bits |= 1;
    if (settings.displayTemp !== 0) bits |= 2;
    if (settings.xfan) bits |= 4;
    if (settings.econo) bits |= 8;
    if (settings.sleep) bits |= 16;
    return bits;
  }

  function extraLabel(key) {
    if (key === "xfan") return state.mode === "heat" ? "辅热" : "干燥";
    return {turbo: "强力", econo: "节能", sleep: "睡眠"}[key] || key;
  }

  const EXTRAS = ["turbo", "xfan", "econo", "sleep"];
  // 上下风：自动、五个固定角度、三个摆动范围（0“上次位置”不做按钮）
  const SWING_V = [
    { label:"固定风向", options:[["2", "上"], ["3", "中上"], ["4", "中"], ["5", "中下"], ["6", "下"]] },
    { label:"摆动范围", options:[["1", "自动"], ["11", "上摆"], ["9", "中摆"], ["7", "下摆"]] },
  ];
  // 左右风：关、自动、最左、左、中、右、最右
  const SWING_H = [
    { label:"摆动模式", options:[["0", "关闭"], ["1", "自动"]] },
    { label:"固定风向", options:[["2", "最左"], ["3", "左"], ["4", "中"], ["5", "右"], ["6", "最右"]] },
  ];

  function sendNext() {
    if (pendingCommand || !queuedState) return;
    const settings = queuedState;
    const id = String(++commandId);
    pendingCommand = {id, settings};
    queuedState = null;
    const payload = {
      power: settings.power, mode: settings.mode,
      temp: settings.temp, fan: settings.fan, variant: settings.variant,
      swingV: Number(settings.swingV) || 0, swingH: Number(settings.swingH) || 0,
      modelA: settings.modelA !== false, repeat: 1, options: optionsBits(settings),
      displayTemp: settings.displayTemp,
    };
    try { window.CampusAccount.acIrSendAsync(id, JSON.stringify(payload)); }
    catch { receiveCommand(id, "error|exception"); }
  }

  function receiveCommand(id, reply) {
    if (pendingCommand?.id !== id) return;
    const {settings} = pendingCommand;
    pendingCommand = null;
    const [status, detail] = String(reply).split("|");
    if (status === "ok") {
      confirmedState = settings;
      save(confirmedState);
      if (!queuedState && detail !== "preview") {
        window.notice?.(settings.power ? "红外指令已发送" : "关机指令已发送");
      }
    } else if (detail === "no_emitter" || !queuedState) {
      if (detail === "no_emitter") {
        supportCache = false;
        queuedState = null;
      }
      state = {...confirmedState};
      render();
      window.notice?.(detail === "no_emitter" ? "此设备无红外" : "红外发送失败，请重试");
    }
    sendNext();
  }

  function updateControl() {
    if (typeof window.CampusAccount?.acIrSendAsync !== "function") {
      supportCache = false;
      state = {...confirmedState};
      render();
      window.notice?.("当前安装包不支持红外");
      return;
    }
    queuedState = {...state};
    render();
    sendNext();
  }

  const MODE_ICONS = {
    cool: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3"/>',
    heat: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
    dry: '<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11Z"/>',
    fan: '<path d="M3 8h12a3 3 0 1 0-3-3M3 12h16a2 2 0 1 1-2 2M3 16h9a3 3 0 1 1-3 3"/>',
    auto: '<path d="M20 11a8 8 0 0 0-14-5L3 9m0-5v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5"/>',
    power: '<path d="M12 3v9M6 6a8 8 0 1 0 12 0"/>',
    arrow: '<path d="m9 6 6 6-6 6"/>',
    swingV: '<path d="M12 4v16m-4-4 4 4 4-4M8 8l4-4 4 4"/>',
    swingH: '<path d="M4 12h16m-4-4 4 4-4 4M8 8l-4 4 4 4"/>',
    unit: '<rect x="2" y="5" width="20" height="11" rx="3"/><path d="M2 12h20M8 19l-1 2m5-2v2m4-2 1 2"/>',
  };
  function glyph(key) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (MODE_ICONS[key] || MODE_ICONS.cool) + '</svg>';
  }
  function chip(active, act, label, symbol = "", disabled = false) {
    return '<button type="button" class="ac-chip" data-act="' + act + '" aria-pressed="' + active + '"' +
      (disabled ? " disabled" : "") + '>' + (symbol ? glyph(symbol) : "") + '<span>' + label + '</span></button>';
  }
  const optionPill = '<span class="option-pill" aria-hidden="true" hidden></span>';
  function controlGroup(label, controls, style, key = "") {
    return '<div class="ac-choices ' + style +
      '" role="group" aria-label="' + label + '"' + (key ? ' data-option-group="ac-' + key + '"' : "") +
      '>' + (key ? optionPill : "") + controls + '</div>';
  }
  function swingAxis(axis) {
    return axis === "v"
      ? {label:"上下扫风", key:"swingV", groups:SWING_V, fallback:"上次位置"}
      : {label:"左右扫风", key:"swingH", groups:SWING_H, fallback:"关闭"};
  }
  function swingRow(axis, disabled) {
    const {label, key, groups, fallback} = swingAxis(axis);
    const selected = groups.flatMap(group => group.options).find(([id]) => String(state[key]) === id)?.[1] || fallback;
    return '<button type="button" class="ac-setting-button ac-setting-card" data-act="ac-pick-swing-' + axis + '"' +
      ' aria-haspopup="dialog"' + (disabled ? " disabled" : "") + '>' +
      '<span class="ac-setting-icon">' + glyph(key) + '</span><span class="ac-setting-text"><strong>' +
      label + '</strong><small>' + selected + '</small></span>' + glyph("arrow") + '</button>';
  }
  function openSwingPicker(axis) {
    if (document.getElementById("required-update").open) return;
    const {label, key, groups} = swingAxis(axis);
    const sections = groups.map(group => {
      const choices = group.options.map(([id, text]) =>
        chip(String(state[key]) === id, "ac-swing" + axis + "-" + id, text)).join("");
      return '<div role="group" aria-label="' + group.label + '">' +
        (axis === "v" ? '<h3>' + group.label + '</h3>' : '') +
        '<div class="ac-directions">' + choices + '</div></div>';
    }).join("");
    document.getElementById("sheet").innerHTML = '<section class="ac-picker" data-mode="' + currentMode() + '">' +
      '<div class="ac-picker-head"><h2>' + label + '</h2>' +
      '<button type="button" class="sheet-close" aria-label="关闭" data-act="close">×</button></div>' +
      '<div class="ac-picker-groups" data-axis="' + axis + '">' + sections + '</div></section>';
    showSheetDialog(document.getElementById("dialog"), label);
  }

  const temperature = () => Math.max(16, Math.min(30, Number(state.temp) || 26));
  const currentMode = () => MODES.some(([id]) => id === state.mode) ? state.mode : "cool";
  function panelBody() {
    const hardware = supported();
    const power = state.power;
    const disabled = !power || !hardware;
    const mode = currentMode();
    const temp = temperature();
    const step = (direction, label, atLimit, sign) =>
      '<button type="button" data-act="ac-temp-' + direction + '" aria-label="' + label + '"' +
      (disabled || atLimit ? ' disabled' : '') + '>' + sign + '</button>';
    const progress = power ? 18 + ((temp - 16) / 14) * 56 : 0;
    const dial = '<svg viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="46" pathLength="100" stroke-dasharray="74 26"/><circle cx="52" cy="52" r="46" pathLength="100" stroke-dasharray="' + progress + ' 100"/></svg>';
    const header = '<div class="ac-device-head"><div class="ac-device"><span class="ac-device-icon">' + glyph("unit") +
      '</span><div><h1>宿舍空调</h1><small>格力 Q 力' + (hardware ? '' : ' · 此设备无红外') +
      '</small></div></div>' +
      '<button type="button" class="ac-power" data-act="ac-power"' + (hardware ? '' : ' disabled') +
      '>' + glyph("power") + '<span>' + (power ? '关机' : '开机') + '</span></button></div>';
    const hero = '<section class="ac-hero" aria-label="温度控制">' +
      '<div class="ac-temp">' +
      '<div class="ac-temp-value">' + dial + '<small>' + (power ? '设定温度' : '遥控设定') + '</small>' +
      '<output class="ac-temp-number"' + (power ? '' : ' hidden') + '><strong>' + temp + '</strong><span>°C</span></output>' +
      '<strong class="ac-temp-off"' + (power ? ' hidden' : '') + '>已关机</strong></div>' +
      '<div class="ac-temp-steps" role="group" aria-label="调温">' +
      step("up", "调高设定温度", temp >= 30, '＋') +
      step("down", "调低设定温度", temp <= 16, '−') + '</div></div></section>';
    const modes = controlGroup("运行模式",
      MODES.map(([id, label]) => chip(mode === id, "ac-mode-" + id, label, id, disabled)).join(""),
      "ac-mode-grid", "mode");
    const fan = '<div class="ac-fan-row"><strong>风速</strong>' + controlGroup("风速",
      FANS.map(([id, label]) => chip(state.fan === id, "ac-fan-" + id, label, "", disabled)).join(""),
      "ac-fan-grid", "fan") + '</div>';
    const settings = fan + '<div class="ac-settings">' + swingRow("v", disabled) + swingRow("h", disabled) + '</div>';
    const displayLabel = "空调屏幕显示";
    const display = '<div class="ac-display-section"><h2>' + displayLabel + '</h2>' +
      controlGroup(displayLabel, DISPLAY_TEMPS.map(([value, label]) =>
        chip(state.displayTemp === value, "ac-display-" + value, label, "", disabled)).join(""),
        "ac-display-grid", "display") + '</div>';
    const extras = controlGroup("附加功能", EXTRAS.map(key =>
      chip(state[key] === true, "ac-extra-" + key, extraLabel(key), "", disabled)).join(""), "ac-extra-grid");
    return '<div class="ac-remote" data-mode="' + mode + '" data-power="' + power + '">' +
      header + hero + modes + settings + '<div class="ac-extra-panel">' + display + extras + '</div></div>';
  }

  // These views share remote state, but their mounted controls stay alive between sends.
  const remoteViews = [
    ["[data-ac-panel]", panelBody], ["[data-ac-quick]", cardBody],
    ["[data-ac-power]", cardPower],
  ];

  function patchRemoteView(target, next) {
    const before = Array.from(target.childNodes);
    const after = Array.from(next.childNodes);
    for (let i = 0; i < after.length; i++) {
      const old = before[i], fresh = after[i];
      if (!old) { target.append(fresh.cloneNode(true)); continue; }
      if (old.nodeName !== fresh.nodeName ||
          (old.nodeType === 1 && old.getAttribute("data-act") !== fresh.getAttribute("data-act"))) {
        old.replaceWith(fresh.cloneNode(true));
        continue;
      }
      if (old.nodeType === 3) {
        if (old.nodeValue !== fresh.nodeValue) old.nodeValue = fresh.nodeValue;
        continue;
      }
      if (old.nodeType !== 1 || old.classList.contains("option-pill")) continue;
      for (const name of old.getAttributeNames()) {
        if (!fresh.hasAttribute(name)) old.removeAttribute(name);
      }
      for (const {name, value} of fresh.attributes) {
        if (old.getAttribute(name) !== value) old.setAttribute(name, value);
      }
      patchRemoteView(old, fresh);
    }
    for (let i = after.length; i < before.length; i++) before[i].remove();
  }

  function render() {
    for (const [selector, markup] of remoteViews) {
      const root = document.querySelector(selector) || cachedPage?.querySelector(selector);
      if (!root) continue;
      const visible = root.isConnected;
      const animate = visible && !swipeMotion.matches;
      const arc = animate ? root.querySelector(".ac-temp-value circle + circle") : null;
      const previousArc = arc?.getAttribute("stroke-dasharray");
      const pills = animate ? captureOptionPills(root) : new Map();
      const template = document.createElement("template");
      template.innerHTML = markup();
      patchRemoteView(root, template.content);
      for (const pill of root.querySelectorAll(".option-pill")) {
        for (const motion of pill.getAnimations()) motion.cancel();
      }
      if (visible) placeOptionPills(root, pills, 125);
      const nextArc = arc?.getAttribute("stroke-dasharray");
      if (animate && previousArc && nextArc && previousArc !== nextArc) {
        arc.getAnimations().forEach(motion => motion.cancel());
        arc.animate([{strokeDasharray:previousArc},{strokeDasharray:nextArc}], {duration:140,easing:"ease-out"});
      }
    }
  }

  function page() {
    if (!cachedPage) {
      cachedPage = document.createElement("div");
      cachedPage.innerHTML = '<div class="ac-page-head"><button type="button" class="tinybtn" data-act="ac-back">‹ 返回今天</button>' +
        '</div><div class="ac-sheet" data-ac-panel>' + panelBody() + '</div>';
    }
    return cachedPage;
  }

  function act(name) {
    if (!supported()) {
      window.notice?.("此设备无红外");
      return true;
    }
    if (!state.power && name !== "ac-power") return true;
    if (name === "ac-pick-swing-v" || name === "ac-pick-swing-h") {
      openSwingPicker(name.slice(-1));
      return true;
    }
    const after = updateControl;
    if (name === "ac-power") { state.power = !state.power; after(); return true; }
    if (name === "ac-temp-up" && temperature() < 30) { state.temp = temperature() + 1; after(); return true; }
    if (name === "ac-temp-down" && temperature() > 16) { state.temp = temperature() - 1; after(); return true; }
    if (name === "ac-toggle-mode") { state.mode = state.mode === "cool" ? "heat" : "cool"; after(); return true; }
    if (name.startsWith("ac-mode-")) {
      const next = name.slice(8);
      if (MODES.some(([id]) => id === next)) { state.mode = next; after(); }
      return true;
    }
    if (name.startsWith("ac-fan-")) {
      const next = name.slice(7);
      if (!FANS.some(([id]) => id === next)) return false;
      if (state.fan !== next) { state.fan = next; after(); }
      return true;
    }
    const direction = /^ac-swing([vh])-(\d+)$/.exec(name);
    if (direction) {
      const {key, groups} = swingAxis(direction[1]);
      if (!groups.some(group => group.options.some(([id]) => id === direction[2]))) return false;
      const next = Number(direction[2]);
      const changed = next !== state[key];
      state[key] = next;
      if (typeof closeSheet === "function") closeSheet();
      if (changed) after();
      return true;
    }
    if (name.startsWith("ac-display-")) {
      const option = DISPLAY_TEMPS.find(([value]) => name === "ac-display-" + value);
      if (!option) return false;
      state.displayTemp = option[0];
      state.displayTempChosen = true;
      after();
      return true;
    }
    if (name.startsWith("ac-extra-")) {
      const key = name.slice(9);
      if (!EXTRAS.includes(key)) return false;
      state[key] = !state[key];
      after();
      return true;
    }
    return false;
  }

  function cardBody() {
    const temp = temperature();
    const mode = currentMode();
    const power = state.power;
    const nextMode = mode === "cool" ? "制热" : "制冷";
    const step = (direction, label, value, atLimit) =>
      '<button type="button" class="ac-quick-btn" data-act="ac-temp-' + direction + '" aria-label="' + label + '"' +
      (!power || atLimit ? " disabled" : "") + '>' + value + '</button>';
    return '<div class="ac-quick-readout" data-mode="' + mode + '">' +
      '<output class="ac-quick-value" aria-label="设定温度"' + (power ? '' : ' hidden') + '>' + temp +
      ' <small>°C</small></output><span class="ac-quick-off"' + (power ? ' hidden' : '') + '>已关机</span></div>' +
      '<div class="ac-quick-temp" role="group" aria-label="调温">' + step("up", "调高温度", "＋", temp >= 30) +
      step("down", "调低温度", "−", temp <= 16) + '</div>' +
      '<div class="today-mini-footer ac-quick-footer">' + btn("更多功能 " + icon("arrow"), "ac-open") +
      '<button type="button" class="ac-quick-mode" data-mode="' + mode + '" data-act="ac-toggle-mode"' +
      (power ? '' : ' disabled') + ' aria-label="当前' +
      modeLabel(mode) + '，切换到' + nextMode + '">' + glyph(mode) + '<span>' + modeLabel(mode) + '</span></button></div>';
  }
  function cardPower() {
    return '<button type="button" class="ac-quick-btn ac-quick-power" data-act="ac-power" aria-label="' +
      (state.power ? "关机" : "开机") + '"' + '>' + glyph("power") + '</button>';
  }
  function card() {
    return '<section class="card today-square-card ac-card" data-card="ac" aria-label="空调">' +
      '<div class="today-card-head"><h2>' + glyph("unit").replace("<svg ", '<svg class="ico" ') +
      '空调</h2><span data-ac-power>' + cardPower() + '</span></div>' +
      '<div data-ac-quick>' + cardBody() + '</div></section>';
  }

  window.acCard = card;
  window.acPage = page;
  window.acAction = act;
  window.acIrResult = receiveCommand;
  window.addEventListener("resize", () => {
    if (cachedPage?.isConnected) placeOptionPills(cachedPage, new Map());
  });
})();
