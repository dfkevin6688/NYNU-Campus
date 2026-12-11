// 我的图书馆（借阅/续借）页面：从 app.js 拆出。
// 依赖 app.js 的全局函数与 libraryPersonalFromHome，加载顺序在本文件之后为 app.js。

const libraryPersonal = (() => {
  let result = null, active = null, serial = 0, message = "";
  let renewJob = null, preview = null;
  const selected = new Set(), outcomes = new Map();
  const renewSupported = () => nativeApp && typeof window.CampusAccount?.libraryPersonalRenew === "function";
  const loanId = row => typeof row?.id === "string" && row.id && row.id.length <= 128 ? row.id : "";
  const eligible = row => renewSupported() && row?.renewable === true && loanId(row) && !outcomes.has(loanId(row));
  const available = () => (result?.value.current || []).filter(eligible);
  const rowText = value => esc(typeof value === "string" ? value : "");
  const supported = () => nativeApp && typeof window.CampusAccount?.libraryPersonalSync === "function";
  const clear = () => {
    if (active) active.discard = true;
    result = null; message = ""; preview = null; selected.clear(); outcomes.clear();
  };

  // Future native contract: one read-only snapshot per explicit request; no account credentials cross this bridge.
  // Current loans: { id, renewable, title, dueDate }; only explicit renewable=true enables controls.
  // Native renew returns { results: [{ id, status, dueDate }] }; status is confirmed, failed, or unknown.
  // Only confirmed means the official service verified success, never a mere HTTP success.
  window.libraryPersonalResult = (id, value, error) => {
    if (!active || active.id !== id) return;
    const discard = active.discard;
    clearTimeout(active.timer); active = null;
    if (!discard) {
      if (error === "cancelled") message = "";
      else if (typeof error === "string") message = error;
      else if (error || !value || typeof value.profile !== "object" || !value.profile ||
          !Array.isArray(value.current) || !Array.isArray(value.history)) message = "同步未完成，请稍后重试。";
      else { result = { value, at: Date.now() }; message = ""; selected.clear(); preview = null; outcomes.clear(); }
    }
    if (tab === "home" || tab === "libraryPersonal") render();
  };
  function sync() {
    if (!["home", "libraryPersonal"].includes(tab) || !supported() || active || renewJob) return;
    const id = "library-personal-" + Date.now() + "-" + (++serial);
    const timer = setTimeout(() => window.libraryPersonalResult(id, null, true), 180000);
    active = { id, timer }; message = ""; render();
    try { window.CampusAccount.libraryPersonalSync(id); }
    catch { window.libraryPersonalResult(id, null, true); }
  }
  function toggle(index) {
    if (active || renewJob) return;
    const row = result?.value.current[index];
    if (!eligible(row)) return;
    const id = loanId(row);
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    render();
  }
  function toggleAll() {
    if (active || renewJob) return;
    const rows = available();
    if (rows.length && rows.every(row => selected.has(loanId(row)))) selected.clear();
    else rows.forEach(row => selected.add(loanId(row)));
    render();
  }
  function previewRenew() {
    if (active || renewJob) return;
    const rows = available().filter(row => selected.has(loanId(row)));
    const ids = [...new Set(rows.map(loanId))];
    if (!ids.length) return;
    preview = {ids, snapshot: result};
    openSheet("确认续借", '<p>向学校提交以下 ' + ids.length + ' 本图书的续借申请：</p><ul class="lib-personal-list">' +
      rows.map(row => "<li><strong>" + (rowText(row.title) || "未命名") + "</strong><small>当前到期：" +
        (rowText(row.dueDate) || "未提供") + "</small></li>").join("") + "</ul>",
      btn("确认续借", "confirm-library-renew", "tinybtn"));
  }
  function confirmRenew() {
    const draft = preview; preview = null;
    if (!draft || draft.snapshot !== result || tab !== "libraryPersonal" || !$("dialog")?.open || active || renewJob || !renewSupported()) return;
    const allowed = new Set(available().map(loanId));
    if (draft.ids.some(id => !allowed.has(id))) return;
    const id = "library-renew-" + Date.now() + "-" + (++serial);
    renewJob = {id, ids: draft.ids, snapshot: result, timer: setTimeout(() => window.libraryPersonalRenewResult(id, null), 60000)};
    closeSheet(); render();
    try { window.CampusAccount.libraryPersonalRenew(id, JSON.stringify(draft.ids)); }
    catch { window.libraryPersonalRenewResult(id, null); }
  }
  window.libraryPersonalRenewResult = (id, value) => {
    if (renewJob?.id !== id) return;
    const job = renewJob; renewJob = null; clearTimeout(job.timer);
    if (job.snapshot === result) {
      const rows = Array.isArray(value?.results) ? value.results : [];
      for (const loan of job.ids) {
        const matches = rows.filter(row => row?.id === loan);
        const one = matches.length === 1 ? matches[0] : null;
        const status = one?.status === "confirmed" || one?.status === "failed" ? one.status : "unknown";
        outcomes.set(loan, {status, dueDate:status === "confirmed" && typeof one?.dueDate === "string" ? one.dueDate : ""});
      }
      selected.clear();
    }
    if (tab === "home" || tab === "libraryPersonal") render();
  };
  function todaySummary() {
    const loading = Boolean(active || renewJob);
    if (!result) {
      const text = loading ? "正在同步在借图书…" : message ? "刷新失败，点此查看" :
        supported() ? "刷新查看在借与到期日" : "查询馆藏和位置";
      const content = message
        ? '<button type="button" class="today-mini-empty today-library-summary" data-act="go-library-personal">' + esc(text) + '</button>'
        : '<p class="today-mini-empty">' + esc(text) + '</p>';
      return {content, loading, refreshable:supported()};
    }
    const {current, currentTotal} = result.value;
    const count = Math.max(Number(currentTotal) || 0, current.length);
    const loans = current.map(row => {
      const due = outcomes.get(loanId(row))?.dueDate || row.dueDate || "";
      const parts = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:\D|$)/.exec(due);
      const date = parts ? [parts[1], parts[2].padStart(2, "0"), parts[3].padStart(2, "0")].join("-") : "";
      return {title: row.title, date};
    }).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    const nearest = loans[0];
    const countLabel = count ? "在借 " + count + " 本" : "暂无在借图书";
    const note = message ? "刷新失败 · 上次借阅" : loading ? "正在刷新…" : "";
    return {loading, refreshable:supported(), content:
      '<button type="button" class="today-summary today-library-summary" data-act="go-library-personal">' +
      '<strong>' + countLabel + '</strong>' +
      (nearest ? '<span class="today-summary-name" title="' + esc(nearest.title) + '">' + esc(nearest.title) + '</span>' +
        '<small>' + (nearest.date ? "到期 " + nearest.date : "到期时间未提供") + '</small>' : '') +
      (note ? '<small>' + note + '</small>' : '') + '</button>'};
  }
  function currentLoans(rows) {
    if (!rows.length) return '<p class="foot">暂无在借图书</p>';
    const canSelect = available();
    const allSelected = canSelect.length && canSelect.every(row => selected.has(loanId(row)));
    const blocked = !!(active || renewJob);
    const controls = !renewSupported() ? '<p class="foot">续借服务尚未接通。</p>' :
      '<div class="lib-renew-actions"><button type="button" class="tinybtn" data-act="toggle-library-renew-all"' +
      (blocked || !canSelect.length ? " disabled" : "") + ">" + (allSelected ? "取消全选" : "全选可续借") + "</button>" +
      '<button type="button" class="tinybtn" data-act="preview-library-renew"' + (blocked || !selected.size ? " disabled" : "") +
      ">" + (renewJob ? "正在确认…" : "续借所选（" + selected.size + "）") + "</button></div>";
    return controls + '<ul class="lib-personal-list">' + rows.map((row, i) => {
      const id = loanId(row), outcome = outcomes.get(id);
      const label = outcome?.status === "confirmed" ? (outcome.dueDate ? "续借成功" : "续借成功，新日期请手动同步") :
        outcome?.status === "failed" ? "续借失败，请手动同步后查看" :
        outcome ? "尚未确认，请先手动同步，不要重复提交" : "";
      const copy = '<span class="lib-renew-copy"><strong>' + (rowText(row?.title) || "未命名") + "</strong><small>" +
        (outcome?.status === "confirmed" && outcome.dueDate ? "新到期：" : "到期：") +
        (rowText(outcome?.dueDate || row?.dueDate) || "未提供") + "</small>" +
        (label ? '<small role="status">' + label + "</small>" : "") + "</span>";
      return "<li>" + (eligible(row) ? '<button type="button" class="lib-renew-row" data-act="pick-library-renew-' + i +
        '" aria-pressed="' + selected.has(id) + '"' + (blocked ? " disabled" : "") + ">" + copy +
        '<span class="lib-renew-mark" aria-hidden="true">' + (selected.has(id) ? "已选" : "选择") + "</span></button>" : copy) + "</li>";
    }).join("") + "</ul>";
  }
  function page() {
    const info = active ? "正在同步…" : message || (!supported() ? "当前版本无法同步借阅记录。" : "");
    const books = (rows, detailKey, label) => rows.length ? '<ul class="lib-personal-list">' + rows.map(row =>
      "<li><strong>" + (rowText(row?.title) || "未命名") + "</strong><small>" + label + rowText(row?.[detailKey]) + "</small></li>"
    ).join("") + "</ul>" : '<p class="foot">暂无记录</p>';
    const value = result?.value;
    const fromHome = libraryPersonalFromHome;
    const last = result ? new Date(result.at) : null;
    const stamp = last ? '<div class="lib-personal-stamp"><span>上次同步</span><time datetime="' +
      last.toISOString() + '">' + esc(last.toLocaleString("zh-CN", {timeZone:"Asia/Shanghai", hour12:false})) +
      '</time></div>' : '<small class="lib-personal-stamp">尚未同步</small>';
    const controls = '<div class="lib-personal-sync">' + stamp +
      refreshButton("刷新图书馆借阅", "sync-library-personal", {loading:!!active, disabled:!supported() || !!(active || renewJob)}) +
      '</div>';
    const truncated = value && (value.currentTotal > value.current.length || value.historyTotal > value.history.length);
    return btn(fromHome ? "‹ 返回今天" : "‹ 返回图书检索", fromHome ? "go-home" : "go-library", "tinybtn academic-back") +
      title("我的图书馆", "", controls) +
      (info ? '<p class="foot lib-personal-status" role="status">' + esc(info) + '</p>' : '') +
      (truncated ? '<p class="foot lib-personal-status">每类显示最近同步的前 20 条记录。</p>' : '') +
      (value ? '<section class="card lib-personal-card"><h2>当前在借</h2>' + currentLoans(value.current) + "</section>" +
        '<section class="card lib-personal-card"><h2>借阅历史</h2>' + books(value.history,"returnedDate","归还：") + "</section>" : "");
  }
  return { page, sync, clear, toggle, toggleAll, previewRenew, confirmRenew, todaySummary };
})();

function waterEntry() {
  if (!nativeApp || typeof window.CampusAccount?.ilifeCall !== "function") return "";
  const refresh = refreshButton("刷新喝水账单", "refresh-today-water", {loading:water.todayRefreshing()});
  return todayUtilityCard("喝水", "drop", water.todaySummary(), "go-water", "去接水", refresh, "water");
}

function ujingEntry() {
  if (!nativeApp) return "";
  const {content, refreshable, loading} = ujing.todaySummary();
  const refresh = refreshable ? refreshButton("刷新收藏洗衣机状态", "refresh-today-washers", {loading}) : "";
  return todayUtilityCard("洗衣", "washer", content, "go-ujing", "去洗衣", refresh, "ujing");
}

function dryerEntry() {
  if (!nativeApp || typeof window.CampusAccount?.openAlipay !== "function") return "";
  return todayUtilityCard("吹风机", "scan", '<p class="today-mini-empty">用支付宝扫一扫</p>',
    "dryer-scan", "扫一扫", "", "dryer");
}

function openDryerScanner() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.setAttribute("capture", "environment");
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) decodeDryerQr(file);
  });
  input.click();
}

function decodeDryerQr(file) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    URL.revokeObjectURL(url);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const text = window.jsQR?.(pixels.data, pixels.width, pixels.height)?.data?.trim();
      if (!text) { notice("没有识别出吹风机二维码，请靠近一点重拍"); return; }
      let target;
      try { target = new URL(text); } catch { notice("这不是吹风机二维码"); return; }
      if (!target.hostname.endsWith("qiekj.com") || target.pathname !== "/skip") {
        notice("这不是吹风机二维码");
        return;
      }
      const scheme = "alipays://platformapi/startapp?saId=10000007&qrcode=" +
        encodeURIComponent(text);
      if (!window.CampusAccount.openAlipay(scheme)) {
        notice("无法打开支付宝，请确认已安装");
        return;
      }
      notice("正在打开支付宝…");
    } catch {
      notice("二维码识别失败，请重新拍照");
    }
  };
  image.onerror = () => { URL.revokeObjectURL(url); notice("图片读取失败"); };
  image.src = url;
}

function refreshButton(label, action, {loading = false, disabled = loading, text = "", style = "tinybtn"} = {}) {
  return '<button type="button" class="' + style + ' refresh-button' + (text ? "" : " refresh-icon") +
    '" data-act="' + action + '" aria-label="' + esc(loading ? label + "，正在读取" : label) + '" title="' + esc(label) +
    '"' + (disabled || loading ? ' disabled' : '') + (loading ? ' aria-busy="true"' : '') +
    '>' + icon("refresh") + (text ? '<span>' + esc(text) + '</span>' : '') + '</button>';
}

function todayUtilityCard(label, glyph, content, action, link, control = "", cardId = "") {
  return '<section class="card today-square-card"' + (cardId ? ' data-card="' + esc(cardId) + '"' : "") +
    ' aria-label="' + esc(label) + '">' +
    '<div class="today-card-head"><h2>' + icon(glyph) + esc(label) + '</h2>' + control + '</div>' + content +
    '<div class="today-mini-footer">' + btn(esc(link) + " " + icon("arrow"), action) + '</div></section>';
}

window.nynuUtilityCard = todayUtilityCard;

function libraryEntry() {
  if (!nativeApp || typeof window.CampusAccount?.libraryCall !== "function") return "";
  const {content, loading, refreshable} = libraryPersonal.todaySummary();
  const refresh = refreshable ? refreshButton("刷新我的图书馆", "sync-library-personal", {loading}) : "";
  return todayUtilityCard("图书馆", "book", content, "go-library", "检索图书", refresh, "library");
}

