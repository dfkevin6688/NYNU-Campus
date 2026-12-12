"use strict";
(function () {
  const seed = Array.isArray(window.CATS_SEED) ? window.CATS_SEED : [];
  const state = {
    filter: "campus",
    query: "",
    open: "",
    mode: "list",
    reviewLoading: false,
    reviewTask: null,
    reviewPending: 0,
    reviewMessage: "",
    reviewKind: "",
    reviewGroups: null,
    reviewTrail: [],
    reviewReachedEnd: false,
    reviewAdvancing: false,
    reviewNeighborRequest: null,
    voteBusy: false,
    uploadStatus: "",
    uploadBusy: false,
    gallery: {},
    galleryBusy: {},
    galleryPrefetch: {},
    galleryLoading: {},
    galleryTotal: {},
    galleryNext: {},
    galleryRevision: {},
    galleryError: {},
    serverNotes: {},
    listTop: 0,
    listFocus: "",
    reviewRequest: 0,
    upload: null,
    viewer: null,
    appealBusy: false,
    appealTicket: "",
    noteStatus: "",
    followed: new Set(),
    seen: {},
    detailSeen: undefined,
    detailNewCount: 0,
    detailPreview: "",
    catalogBusy: null,
    catalogItems: null,
    catalogVersion: "",
    catalogAt: 0,
    catalogCleared: false,
    localCreated: new Map(),
    cacheClearing: false,
    cacheGeneration: 0,
    savingPhoto: false,
    coverEditor: null,
    ranking: null,
    rankingBusy: false,
    rankingLoading: false,
    rankingError: "",
    rankingRequest: 0,
    rankingTimer: null,
    rankingPrefetched: false,
    detailVoteLoading: false,
    detailVoteError: "",
    mySubmissions: null,
    mySubmissionsLoading: false,
    mySubmissionsError: "",
    submissionCancelling: false,
  };
  const reviewKinds = {photo: "照片认猫", note: "介绍修改", appeal: "信息纠错"};
  const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
  const MAX_UPLOAD_DIMENSION = 8000;
  const catPageCache = new Map();
  const preloadedCatImages = new Set();
  function clearCatPageCache() { catPageCache.clear(); }
  const failedCovers = new Set();
  function catLocal(url) {
    if (!url || failedCovers.has(url) || !window.CampusAccount?.catCachePath) return "";
    if (!url.startsWith("http")) return "";
    try { return window.CampusAccount.catCachePath(url) || ""; } catch { return ""; }
  }

  function cacheCovers(urls) {
    if (!window.CampusAccount?.catCachePrefetch) return;
    const remote = [...new Set(urls)].filter(url => typeof url === "string" && url.startsWith("http"));
    if (!remote.length) return;
    try { window.CampusAccount.catCachePrefetch(JSON.stringify(remote)); } catch { }
  }

  function catCover(cat) {
    const remote = cat.serverCover || "";
    // The catalog uses /covers/ for a deliberate cover and /view/ for a gallery fallback.
    if (remote.startsWith("data:image/") || /\/covers\/[^/?#]+\.webp(?:[?#]|$)/i.test(remote)) return remote;
    return cat.photo || remote;
  }

  function primeCatImages() {
    for (const cat of seed) {
      const src = catCover(cat);
      // 网络封面按需加载，避免命中原生缓存后仍预取整份目录。
      if (!src || /^https?:/i.test(src) || preloadedCatImages.has(src)) continue;
      preloadedCatImages.add(src);
      const image = new Image();
      image.decoding = "async";
      image.src = src;
    }
  }
  const RANKING_CACHE_KEY = "nynu-cat-ranking-v1";
  const RANKING_CACHE_MS = 10 * 60 * 1000;
  const rankingDay = () => new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai"}).format(new Date());
  const statusLabel = {
    campus: "在校",
    adopted: "已领养",
    missing: "失踪",
    deceased: "已离世",
    pending: "待确认",
  };
  const filters = [
    ["campus", "在校"],
    ["followed", "关注"],
    ["all", "全部"],
    ["adopted", "已领养"],
    ["missing", "失踪"],
    ["pending", "待确认"],
  ];
  const TOKEN_KEY = "nynu-cat-device-token";
  const CODE_KEY = "nynu-cat-device-code";
  const LEGACY_TOKEN_KEY = "nynu-cat-legacy-token";
  const FOLLOW_KEY = "nynu-cat-follows-v1";
  const SEEN_KEY = "nynu-cat-seen-v1";

  const esc = (value) =>
    String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));

  function randomToken() {
    const bytes = new Uint8Array(24);
    if (window.crypto?.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  function randomCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const pick = () => Array.from({ length: 3 }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
    return pick() + "-" + pick();
  }
  const device = (() => {
    let token = "", code = "", legacy = "";
    try {
      token = localStorage.getItem(TOKEN_KEY) || "";
      code = localStorage.getItem(CODE_KEY) || "";
      legacy = localStorage.getItem(LEGACY_TOKEN_KEY) || "";
      if (!token) { token = randomToken(); localStorage.setItem(TOKEN_KEY, token); }
      if (!code) { code = randomCode(); localStorage.setItem(CODE_KEY, code); }
    } catch {
      token = randomToken(); code = randomCode();
    }
    let bound = "";
    try { bound = window.CampusAccount?.bindingToken?.() || ""; } catch {}
    if (bound && bound !== token) {
      legacy = token || legacy;
      token = bound;
      try {
        localStorage.setItem(TOKEN_KEY, bound);
        if (legacy) localStorage.setItem(LEGACY_TOKEN_KEY, legacy);
      } catch {}
    }
    return { token, code, legacyToken: legacy };
  })();
  window.catsDeviceCode = device.code;
  state.followed = loadFollows();
  state.seen = loadSeen();

  function service(operation, payload) {
    return new Promise((resolve, reject) => {
      if (typeof window.campusServiceCall !== "function") {
        reject(new Error("当前版本不支持服务请求"));
        return;
      }
      window.campusServiceCall(operation, payload).then(resolve, reject);
    });
  }

  function loadFollows() {
    try {
      const raw = JSON.parse(localStorage.getItem(FOLLOW_KEY) || "[]");
      return new Set(Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : []);
    } catch { return new Set(); }
  }
  function saveFollows() {
    try { localStorage.setItem(FOLLOW_KEY, JSON.stringify(Array.from(state.followed))); } catch {}
  }
  function loadSeen() {
    try {
      const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        return Object.fromEntries(Object.entries(raw).map(([id, entry]) => [id, entry?.total ?? entry])
          .filter(([, count]) => Number.isSafeInteger(count) && count >= 0));
      }
    } catch {}
    return {};
  }
  function saveSeen() {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(state.seen)); } catch {}
  }
  function isFollowed(cat) { return state.followed.has(cat.id); }
  function newPhotoCount(cat) {
    const total = cat.serverPhotoCount;
    const seen = Object.hasOwn(state.seen, cat.id) ? state.seen[cat.id] : undefined;
    return total == null || seen == null ? 0 : Math.max(0, total - seen);
  }
  function markGallerySeen(catId, total) {
    if (tab !== "cats" || state.mode !== "detail" || state.open !== catId || total == null) return;
    state.detailSeen ??= total;
    state.detailNewCount = Math.max(0, total - state.detailSeen);
    if (state.seen[catId] === total) return;
    state.seen[catId] = total;
    saveSeen();
  }

  let registered = false;
  const CATALOG_CACHE_KEY = "nynu-cat-catalog-v1";
  const GALLERY_DB = "nynu-cat-gallery-v1";
  const PREVIEW_DB = "nynu-cat-previews-v1";
  const GALLERY_FIRST_PAGE_SIZE = 6;
  const GALLERY_PAGE_SIZE = 12;

  function readCatalogCache() {
    try {
      const raw = localStorage.getItem(CATALOG_CACHE_KEY);
      if (!raw) return null;
      const value = JSON.parse(raw);
      return Array.isArray(value?.cats) ? value : null;
    } catch { return null; }
  }
  function writeCatalogCache(cats) {
    try {
      localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({ at: Date.now(), version: state.catalogVersion, cats }));
    } catch {}
  }
  function applyCatalog(cats) {
    if (!Array.isArray(cats)) return;
    for (const item of cats) {
      if (!item?.cat_id || String(item.cat_id).startsWith("cat-multi")) continue;
      state.localCreated.delete(item.cat_id);
      let local = seed.find((cat) => cat.id === item.cat_id);
      if (!local) {
        local = {
          id: item.cat_id, name: item.name || item.cat_id, aliases: "", shortAlias: "",
          status: item.status === "pending" ? "campus" : (item.status || "campus"),
          statusText: "", photo: "", description: item.description || "",
        };
        seed.push(local);
      }
      local.serverPhotoCount = Number(item.photo_count) || 0;
      local.serverPhotoRevision = item.photo_revision;
      if (typeof item.cover === "string") local.serverCover = item.cover;
      if (typeof item.description === "string") local.description = item.description;
      if (item.name) local.name = item.name;
      if (item.status && item.status !== "pending") local.status = item.status;
    }
    clearCatPageCache();
    primeCatImages();
  }
  // 服务器是猫名单的唯一来源：内置 seed 只提供海报和别名，服务器没有的猫就不显示。
  function pruneSeedToServer(ids, {keepLocal = false} = {}) {
    if (!ids || !ids.size) return 0;
    let dropped = 0;
    for (let index = seed.length - 1; index >= 0; index -= 1) {
      const id = seed[index]?.id;
      if (!id || ids.has(id)) continue;
      if (keepLocal && (Date.now() - (state.localCreated.get(id) ?? 0) < 120000)) continue;
      seed.splice(index, 1);
      dropped += 1;
    }
    if (dropped) {
      clearCatPageCache();
      primeCatImages();
    }
    return dropped;
  }
  function catalogIds(cats) {
    const ids = new Set();
    for (const item of cats || []) {
      if (item?.cat_id && !String(item.cat_id).startsWith("cat-multi")) ids.add(item.cat_id);
    }
    return ids;
  }
  let galleryConnection;
  function galleryDb() {
    if (galleryConnection) return galleryConnection;
    galleryConnection = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("no indexeddb")); return; }
      const req = indexedDB.open(GALLERY_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("galleries")) db.createObjectStore("galleries", { keyPath: "cat_id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    galleryConnection.catch(() => { galleryConnection = null; });
    return galleryConnection;
  }
  let previewConnection;
  function previewDb() {
    if (previewConnection) return previewConnection;
    previewConnection = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("no indexeddb")); return; }
      const req = indexedDB.open(PREVIEW_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("previews")) db.createObjectStore("previews", { keyPath: "key" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    previewConnection.catch(() => { previewConnection = null; });
    return previewConnection;
  }

  function previewKey(photoId, revision) {
    return photoId + "@" + (revision || "");
  }

  async function readPreviewCache(photoId, revision) {
    try {
      const db = await previewDb();
      return await new Promise((resolve) => {
        const req = db.transaction("previews", "readonly").objectStore("previews").get(previewKey(photoId, revision));
        req.onsuccess = () => resolve(req.result?.data || "");
        req.onerror = () => resolve("");
      });
    } catch { return ""; }
  }

  async function writePreviewCache(photoId, revision, data) {
    try {
      const db = await previewDb();
      await new Promise((resolve) => {
        const tx = db.transaction("previews", "readwrite");
        tx.objectStore("previews").put({key: previewKey(photoId, revision), data, at: Date.now()});
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch {}
  }

  async function deletePreviewCache(photoId) {
    try {
      const db = await previewDb();
      await new Promise((resolve) => {
        const tx = db.transaction("previews", "readwrite");
        const store = tx.objectStore("previews");
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          if (String(cursor.value?.key || "").startsWith(photoId + "@")) cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch {}
  }

  async function clearPreviewCache() {
    try {
      const db = await previewDb();
      await new Promise((resolve) => {
        const tx = db.transaction("previews", "readwrite");
        tx.objectStore("previews").clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch {}
  }

  async function readGalleryCache(catId) {    try {
      const db = await galleryDb();
      return await new Promise((resolve) => {
        const tx = db.transaction("galleries", "readonly");
        const req = tx.objectStore("galleries").get(catId);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch { return null; }
  }
  async function writeGalleryCache(catId) {
    const generation = state.cacheGeneration;
    const row = {
      cat_id: catId, total: state.galleryTotal[catId], next: state.galleryNext[catId],
      revision: state.galleryRevision[catId],
      note: state.serverNotes[catId] || "",
      photos: state.gallery[catId].map(({id, url, caption, browse, likes, liked, identities, unknownCats}) =>
        ({id, url, caption, browse, likes, liked, identities, unknownCats})),
    };
    try {
      const db = await galleryDb();
      if (state.cacheClearing || generation !== state.cacheGeneration) return;
      await new Promise((resolve) => {
        const tx = db.transaction("galleries", "readwrite");
        tx.objectStore("galleries").put(row);
        tx.oncomplete = resolve;
        tx.onabort = resolve;
      });
    } catch {}
  }

  async function registerDevice() {
    if (registered) return;
    registered = true;
    try {
      const payload = { token: device.token, code: device.code };
      if (device.legacyToken) payload.legacy_token = device.legacyToken;
      const reply = await service("device", payload);
      device.role = reply?.role || "user";
      if (tab === "cats") render();
      if (reply?.code && reply.code !== device.code) {
        device.code = reply.code;
        window.catsDeviceCode = reply.code;
        try { localStorage.setItem(CODE_KEY, reply.code); } catch {}
      }
      if (reply?.code || reply?.role) {
        device.legacyToken = "";
        try { localStorage.removeItem(LEGACY_TOKEN_KEY); } catch {}
      }
    } catch {}
  }

  function loadCatalog(force = false) {
    if (state.cacheClearing || state.catalogCleared) return;
    if (state.catalogBusy) return state.catalogBusy.done;
    state.catalogAt = Date.now();
    const request = {};
    request.metadataReady = new Promise((resolve) => { request.finishMetadata = resolve; });
    state.catalogBusy = request;
    request.done = refreshCatalog(request, force);
    return request.done;
  }

  async function refreshCatalog(request, force) {
    try {
      const cached = readCatalogCache();
      if (state.catalogItems === null && cached) {
        state.catalogVersion = cached.version || "";
        state.catalogItems = new Map(cached.cats.map((cat) => [cat.cat_id, cat]));
        applyCatalog(cached.cats);
        pruneSeedToServer(catalogIds(cached.cats), {keepLocal: true});
        if (tab === "cats" && state.mode === "list" && !state.open) render();
      }
      await registerDevice();
      if (state.catalogBusy !== request || state.cacheClearing) return;
      const previous = state.catalogItems;
      const checking = previous !== null && !force;
      const payload = {token: device.token};
      if (checking) {
        payload.version = state.catalogVersion;
        payload.known = Object.fromEntries(Array.from(previous, ([id, item]) =>
          [id, [item.revision || "", Number(item.photo_count) || 0]]));
      }
      const reply = await service(checking ? "catUpdates" : "catCatalog", payload);
      if (state.catalogBusy !== request || state.cacheClearing || !Array.isArray(reply?.cats)) return;
      const removed = checking ? reply.removed || [] : [];
      const items = checking ? previous : new Map();
      const merge = (item) => {
        const old = items.get(item.cat_id);
        const merged = {...old, ...item};
        const unchangedLegacyCover = old?.cover && old.cover_revision == null &&
          item.cover_revision?.startsWith("default-") && old.updated_at === item.updated_at;
        if (typeof item.cover === "string" || unchangedLegacyCover) {
          merged.cachedCoverRevision = item.cover_revision;
        } else if (item.cover_revision === "") {
          merged.cover = "";
          merged.cachedCoverRevision = "";
        }
        items.set(item.cat_id, merged);
        return merged;
      };
      const changed = reply.cats.map(merge);
      for (const id of removed) {
        items.delete(id);
        const index = seed.findIndex((cat) => cat.id === id);
        if (index >= 0) seed.splice(index, 1);
      }
      state.catalogItems = items;
      applyCatalog(changed);
      // 全量目录到手时按服务器名单裁一次 seed；增量只处理 removed。
      if (!checking) pruneSeedToServer(catalogIds(reply.cats), {keepLocal: true});
      const versionChanged = state.catalogVersion !== reply.version;
      state.catalogVersion = reply.version || "";
      if (!checking || versionChanged || changed.length || removed.length) {
        writeCatalogCache(Array.from(items.values()));
        if (tab === "cats" && state.mode === "list" && !state.open) render();
      }
      const coverIds = Array.from(items.values())
        .filter((item) => item.cover_revision && item.cover_revision !== item.cachedCoverRevision)
        .map((item) => item.cat_id);
      request.finishMetadata();
      for (let start = 0; start < coverIds.length; start += 24) {
        const covers = await service("catCatalog", {token: device.token, cover_ids: coverIds.slice(start, start + 24)});
        if (state.catalogBusy !== request || state.cacheClearing || !Array.isArray(covers?.cats)) return;
        applyCatalog(covers.cats.map(merge));
        writeCatalogCache(Array.from(items.values()));
        if (tab === "cats" && state.mode === "list" && !state.open) render();
      }
    } catch {}
    finally {
      request.finishMetadata();
      if (state.catalogBusy === request) state.catalogBusy = null;
    }
  }

  async function clearCatCache() {
    if (state.cacheClearing) return;
    const form = $("sheet").querySelector(".cat-sheet");
    state.cacheClearing = true;
    state.cacheGeneration++;
    formBusy(form, true, "正在清除缓存…");
    try {
      if (window.indexedDB) {
        const db = await galleryDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction("galleries", "readwrite");
          tx.objectStore("galleries").clear();
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
        });
        await clearPreviewCache();
      }
      state.gallery = {};
      state.galleryBusy = {};
      state.galleryPrefetch = {};
      state.galleryLoading = {};
      state.galleryTotal = {};
      state.galleryNext = {};
      state.galleryRevision = {};
      state.galleryError = {};
      state.serverNotes = {};
      if (form?.isConnected && $("dialog").open) closeSheet();
      if (tab === "cats") {
        if (state.mode === "detail") {
          state.mode = "list";
          state.open = "";
        }
        render();
      }
      notice("照片缓存已清除，猫目录已保留");
    } catch {
      formBusy(form, false, "缓存清除失败，请重试");
    } finally {
      state.cacheClearing = false;
    }
  }

  function filtered(filter = state.filter) {
    const q = state.query.trim().toLowerCase();
    return seed.filter((cat) => {
      if (filter === "followed") {
        if (!isFollowed(cat)) return false;
      } else if (filter !== "all" && cat.status !== filter) return false;
      if (!q) return true;
      return [cat.name, cat.aliases, cat.shortAlias].join(" ").toLowerCase().includes(q);
    });
  }

  function photo(cat, className) {
    const source = catCover(cat);
    if (source) {
      const local = catLocal(source);
      const eager = className !== "cat-thumb";
      if (!local && !failedCovers.has(source)) cacheCovers([source]);
      const fallback = local ? ' data-remote="' + esc(source) + '"' : "";
      const portrait = cat.photo && cat.photo !== source ? ' data-portrait="' + esc(cat.photo) + '"' : "";
      return '<img data-cat-cover class="' + className + '"' + fallback + portrait +
        ' src="' + esc(local || source) + '" alt="' +
        esc(cat.name) + '" loading="' + (eager ? "eager" : "lazy") + '" decoding="async">';
    }
    return '<div class="' + className + ' cat-letter">' + icon("cats") + "</div>";
  }

  // error 不冒泡。列表、排行和身份选择共用，逐级回退，每个来源只试一次。
  document.addEventListener("error", event => {
    const image = event.target;
    if (!image.matches?.("img[data-cat-cover]")) return;
    const {remote, portrait} = image.dataset;
    if (remote) {
      delete image.dataset.remote;
      failedCovers.add(remote);
      clearCatPageCache();
      image.src = remote;
    } else if (portrait) {
      delete image.dataset.portrait;
      image.src = portrait;
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = image.className + " cat-letter";
      placeholder.innerHTML = icon("cats");
      image.replaceWith(placeholder);
    }
  }, true);

  function catListContent(filter = state.filter) {
    const cacheable = !state.query.trim();
    if (cacheable && catPageCache.has(filter)) return catPageCache.get(filter);
    const rows = filtered(filter).sort((a, b) => Number(!!b.photo) - Number(!!a.photo));
    const cards = rows.map((cat) => {
      const added = newPhotoCount(cat);
      const metadata = [filter === "all" && statusLabel[cat.status], cat.shortAlias].filter(Boolean);
      if (!cat.photo && !cat.serverPhotoCount) metadata.unshift("待补照片");
      else if (!cat.photo && cat.serverPhotoCount) metadata.unshift(cat.serverPhotoCount + " 张服务器照片");
      return `<button type="button" class="cat-card" data-act="cat-open-${cat.id}">
        ${added > 0 ? `<span class="cat-new-badge">新增 ${added} 张</span>` : ""}
        ${photo(cat, "cat-thumb")}
        <span class="cat-card-body"><strong class="cat-name">${esc(cat.name)}</strong>
        ${metadata.length ? `<span class="cat-meta">${esc(metadata.join(" · "))}</span>` : ""}</span>
      </button>`;
    }).join("");
    const elsewhere = !rows.length && filter !== "all" && state.query.trim() && filtered("all").length;
    const count = filter === "campus" && !state.query ? "" :
      `<div class="cat-result"><span role="status">共 ${rows.length} 只</span>
        ${state.query ? btn("清空搜索", "cat-clear", "cat-clear") : ""}</div>`;
    const html = `${count}${cards ? `<div class="cat-grid">${cards}</div>` :
        `<div class="cat-empty"><strong>${state.query.trim() ? "没有找到这只猫" :
          filter === "followed" ? "还没有关注的猫" : "这个分类暂无档案"}</strong>
        ${elsewhere ? btn("在全部猫中查看", "cat-filter-all") : ""}</div>`}`;
    if (cacheable) catPageCache.set(filter, html);
    return html;
  }
  window.catListContent = catListContent;
  window.catStateFilter = () => state.filter;
  window.setCatFilter = (value) => {
    if (filters.some(([key]) => key === value)) state.filter = value;
  };

  function listPage() {
    void prefetchRanking();
    const campus = seed.filter((cat) => cat.status === "campus").length;
    const total = seed.length;
    return `<section class="cat-page">
      <div class="cat-list-head">
        <div class="cat-title-line"><h1>咪咪</h1><span>共 ${total} 只 · 在校 ${campus}</span></div>
        <div class="cat-head-actions">${btn("排行", "cat-ranking", "cat-review-link")}${btn("公审", "cat-review", "cat-review-link")}
          <button type="button" class="cat-more" aria-label="更多" data-act="cat-more">${icon("more")}</button>
        </div>
      </div>
      <div class="cat-toolbar">
        <label class="cat-search"><svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input id="cat-search" type="search" aria-label="搜索猫名或别名"
          placeholder="搜索猫名或别名" value="${esc(state.query)}" autocomplete="off" enterkeyhint="search"></label>
        ${swipeFilters(filters, state.filter, "cat-filter-", "cat-swipe-filters")}
      </div>
      ${swipeViewport(catListContent(), false, " cat-swipe")}
    </section>`;
  }

  function rankingContent() {
    if (state.rankingLoading && !state.ranking) return '<p class="cat-rank-loading">正在读取排行榜…</p>';
    if (!state.ranking) {
      return '<div class="cat-rank-empty"><p>' + esc(state.rankingError || "暂时没有排行数据") +
        '</p></div>';
    }
    const voted = new Set(state.ranking.voted || []);
    const remaining = Math.max(0, Number(state.ranking.remaining) || 0);
    const rows = (state.ranking.cats || []).map((item, index) => {
      const cat = seed.find((value) => value.id === item.id) || {id: item.id, name: item.name};
      const isVoted = voted.has(item.id);
      const disabled = !isVoted && remaining <= 0;
      const action = isVoted ? "cat-rank-cancel-" : "cat-rank-vote-";
      return `<div class="cat-rank-row${index < 3 ? " cat-rank-top" : ""}">
        <span class="cat-rank-no">${index + 1}</span>
        ${photo(cat, "cat-rank-photo")}
        <span class="cat-rank-main"><strong>${esc(cat.name || item.name)}</strong><small>${item.votes} 票</small></span>
        <button type="button" class="cat-rank-vote${isVoted ? " cancel" : ""}" data-act="${action}${esc(item.id)}"
          ${disabled ? "disabled" : ""}>${isVoted ? "取消" : "投 1 票"}</button>
      </div>`;
    }).join("");
    return `<div class="cat-rank-summary"><strong>今日剩余 ${remaining} 票</strong>
      <span>在校猫专属 · 每天 5 票 · 同一只猫每天 1 票 · 实时更新</span></div>
      <div class="cat-rank-list">${rows || '<p class="cat-rank-loading">还没有猫收到票。</p>'}</div>`;
  }

  function renderRanking() {
    const body = document.getElementById("cat-ranking-body");
    if (body) body.innerHTML = rankingContent();
  }

  function readRankingCache() {
    try {
      const cached = JSON.parse(localStorage.getItem(RANKING_CACHE_KEY));
      if (!cached || !Array.isArray(cached.cats) || !Array.isArray(cached.voted) ||
          !Number.isFinite(cached.savedAt) || Date.now() - cached.savedAt > RANKING_CACHE_MS ||
          cached.day !== rankingDay()) return null;
      return cached;
    } catch {
      return null;
    }
  }

  function saveRankingCache(data) {
    if (!data) return;
    try {
      localStorage.setItem(RANKING_CACHE_KEY, JSON.stringify({...data, savedAt: Date.now()}));
    } catch {}
  }

  async function loadRanking(showLoading = false) {
    const request = ++state.rankingRequest;
    if (showLoading) {
      state.rankingLoading = true;
      state.rankingError = "";
      renderRanking();
    }
    try {
      const reply = await service("catRanking", {token: device.token});
      if (request !== state.rankingRequest) return;
      state.ranking = reply;
      state.rankingError = "";
      saveRankingCache(reply);
    } catch (error) {
      if (request !== state.rankingRequest) return;
      state.rankingError = "排行榜读取失败，请稍后重试";
    } finally {
      if (request === state.rankingRequest) {
        state.rankingLoading = false;
        renderRanking();
        if (tab === "cats" && state.mode === "detail" && state.open) render();
      }
    }
  }

  async function loadDetailVote(catId) {
    if (!state.ranking) state.ranking = readRankingCache();
    state.detailVoteLoading = !state.ranking;
    state.detailVoteError = "";
    try {
      const reply = await service("catRanking", {token: device.token});
      state.ranking = reply;
      saveRankingCache(reply);
    } catch {
      if (!state.ranking) state.detailVoteError = "投票暂不可用";
    } finally {
      state.detailVoteLoading = false;
      if (tab === "cats" && state.mode === "detail" && state.open === catId) render();
    }
  }

  async function prefetchRanking() {
    if (state.ranking || state.rankingPrefetched) return;
    state.rankingPrefetched = true;
    try {
      const reply = await service("catRanking", {token: device.token});
      if (!state.ranking) {
        state.ranking = reply;
        saveRankingCache(reply);
      }
    } catch {}
  }

  function openCatRanking() {    if (state.rankingTimer) clearInterval(state.rankingTimer);
    const cached = readRankingCache();
    state.ranking = cached;
    state.rankingLoading = false;
    state.rankingError = "";
    const body = cached ? rankingContent() :
      '<p class="cat-rank-loading">正在读取排行榜…</p>';
    openCatSheet("累计人气榜 · 前 50 名", '<div id="cat-ranking-body" class="cat-ranking-body">' +
      body + '</div>', btn("刷新排行榜", "cat-ranking-refresh", "cat-action ghost"));
    loadRanking(!cached);
    state.rankingTimer = setInterval(() => {
      if (!$("dialog").open || !document.getElementById("cat-ranking-body")) {
        clearInterval(state.rankingTimer);
        state.rankingTimer = null;
        return;
      }
      loadRanking(false);
    }, 8000);
  }

  async function voteRankingCat(catId, cancel = false) {
    if (!catId || state.rankingBusy || !state.ranking) return;
    const cat = seed.find((value) => value.id === catId);
    const previous = {
      ...state.ranking,
      cats: state.ranking.cats.map((row) => ({...row})),
      voted: [...(state.ranking.voted || [])],
    };
    const voted = new Set(previous.voted);
    if (cancel ? !voted.has(catId) : voted.has(catId)) return;
    state.rankingBusy = true;
    const action = (cancel ? "cat-rank-cancel-" : "cat-rank-vote-") + catId;
    const buttons = [...document.querySelectorAll(`[data-act="${action}"]`)];
    for (const button of buttons) {
      button.classList.add("voting");
      button.animate?.([
        {transform: "scale(1)"},
        {transform: "scale(.88)"},
        {transform: "scale(1.04)"},
        {transform: "scale(1)"},
      ], {duration: 180, easing: "ease-out"});
    }
    await new Promise((resolve) => setTimeout(resolve, 180));
    const delta = cancel ? -1 : 1;
    const cats = previous.cats.map((row) => row.id === catId
      ? {...row, votes: Math.max(0, Number(row.votes || 0) + delta)} : row);
    cats.sort((a, b) => Number(b.votes || 0) - Number(a.votes || 0) ||
      String(a.name || "").localeCompare(String(b.name || ""), "zh-CN"));
    if (cancel) voted.delete(catId);
    else voted.add(catId);
    state.ranking = {
      ...state.ranking,
      cats,
      voted: [...voted],
      remaining: Math.max(0, Number(previous.remaining || 0) + (cancel ? 1 : -1)),
    };
    saveRankingCache(state.ranking);
    const renderVote = () => {
      renderRanking();
      if (tab === "cats" && state.mode === "detail" && state.open) render();
    };
    renderVote();
    try {
      const reply = await service("catVote", {
        token: device.token, cat_id: catId, cat_name: cat?.name || "", votes: 1, cancel,
      });
      if (state.ranking && Number.isFinite(Number(reply?.remaining))) {
        state.ranking.remaining = Math.max(0, Number(reply.remaining));
        saveRankingCache(state.ranking);
      }
      notice(cancel ? "已取消投票" : "已投 1 票");
    } catch (error) {
      state.ranking = previous;
      saveRankingCache(previous);
      notice(cancel ? "取消投票失败，请稍后重试" : "投票失败，可能已投过这只猫或今日票数已用完");
    } finally {
      state.rankingBusy = false;
      renderVote();
    }
  }

  function catHeading(title, backAction = "cat-back") {
    return `<div class="cat-subhead">${btn("‹ 返回咪咪", backAction)}<h1>${esc(title)}</h1></div>`;
  }

  function photoButton(url, label, action, className = "", priority = false, likes = 0) {
    if (!url) return '<span class="cat-photo-unavailable">暂无照片</span>';
    return `<button class="cat-image-button ${className}" type="button" data-act="${action}" aria-label="${esc(label)}">
      <img src="${esc(url)}" alt="${esc(label)}" decoding="async"
        ${priority ? 'fetchpriority="high"' : 'loading="lazy"'}>
      ${likes > 0 ? `<span class="cat-like-count">♥ ${likes}</span>` : ""}</button>`;
  }

  function reviewOverview() {
    const groups = state.reviewGroups;
    const total = groups && Object.keys(reviewKinds).reduce((n, key) => n + groups[key].count, 0);
    const cards = groups ? Object.entries(reviewKinds).map(([kind, title]) => {
      const group = groups[kind];
      const names = [...new Set(group.names)].join("、");
      return `<button type="button" class="cat-review-category" data-act="cat-queue-${kind}">
        <strong>${title}</strong><span>${group.count} 条 ›</span>
        <small>${esc(names || "暂无待审内容")}</small></button>`;
    }).join("") : "";
    return `<section class="cat-page cat-detail">
      <div class="cat-review-top">${btn("‹ 返回咪咪", "cat-review-back", "cat-review-back")}${btn("公审说明", "cat-review-help", "cat-review-help")}</div>
      <div class="cat-review-overview-title"><h1>公审</h1>${groups ? `<p>待查看 ${total} 条</p>` : ""}</div>
      ${cards}${!groups ? `<div class="cat-empty"><strong role="status">${esc(state.reviewMessage || "正在读取待审内容…")}</strong>
      ${state.reviewMessage ? btn("重试", "cat-review-retry") : ""}</div>` : ""}</section>`;
  }

  function reviewPage() {
    const head = `<div class="cat-review-top">${btn("‹ 返回公审", "cat-review-back", "cat-review-back")}<button type="button" class="cat-review-help" data-act="cat-review-help">公审说明</button></div>`;
    const task = state.reviewTask;
    if (!task) {
      const message = state.reviewLoading ? "正在加载待审内容…" : state.reviewMessage || (state.reviewAdvancing ? "正在加载下一条…" : `没有待查看的${reviewKinds[state.reviewKind]}`);
      const button = state.reviewLoading || state.reviewAdvancing ? "" : state.reviewMessage
        ? btn("重试", "cat-review-retry") : btn("返回公审", "cat-review-back");
      return `<section class="cat-page cat-detail">${head}
        <div class="cat-empty" role="status"><strong>${esc(message)}</strong>${button}</div></section>`;
    }
    return `<section class="cat-page cat-detail cat-review-page">${head}
      ${swipeViewport(reviewCard(task), false, " cat-review-swipe")}</section>`;
  }

  function reviewCard(task) {
    const index = state.reviewTrail.indexOf(task);
    const canBrowse = state.reviewPending > 1 || state.reviewTrail.length > 1;
    const last = index === state.reviewTrail.length - 1 &&
      (state.reviewReachedEnd || state.reviewPending <= state.reviewTrail.length);
    const hint = state.reviewAdvancing ? "正在加载下一条…"
      : last ? "已到最后一条 · 右滑返回上一条"
      : index === 0 ? "左滑看下一条 · 滑过表示暂不表态" : "左右滑动浏览 · 滑过表示暂不表态";
    const note = task.kind === "note";
    const appeal = task.kind === "appeal";
    const own = !!task.own;
    const voteDisabled = state.reviewLoading || state.reviewAdvancing || state.voteBusy || own;
    const heading = appeal ? "这条纠错成立吗？" : note ? "是否采用这段介绍？"
      : task.mark ? "标记的这只猫身份正确吗？" : "照片里有这只猫吗？";
    const reasonLabel = {
      name: "名字或别名有误", photo: "照片不是这只猫", status: "状态有误",
      duplicate: "重复档案", copyright: "侵权或不想展示", other: "其他",
    }[task.reason_type] || "信息有误";
    const compare = `<div class="cat-review-compare">
      <div class="cat-review-main"><span class="cat-review-label">${appeal ? "被反馈照片" : "待审照片"}</span>
        ${task.thumb ? (task.mark
          ? `<button type="button" class="cat-review-marked" data-act="cat-review-photo-0" aria-label="查看标记的猫">
            ${markedPhoto(task.thumb, [{...task.mark, name: task.cat_name}])}</button>`
          : photoButton(task.thumb, "查看待审照片", "cat-review-photo-0", "cat-review-main-photo", true)) : '<p class="cat-review-empty-ref">没有随附照片</p>'}
      </div>
      <div class="cat-review-refs">${reviewReferenceRail(task)}</div>
    </div>`;
    const correction = appeal ? `<dl class="cat-review-correction">
      <div><dt>问题类型</dt><dd>${esc(reasonLabel)}</dd></div>
      ${task.suggest_name ? `<div><dt>建议名称</dt><dd class="cat-review-change">${esc(task.suggest_name)}</dd></div>` : ""}
      ${task.suggest_status ? `<div><dt>建议状态</dt><dd class="cat-review-change">
        <span>${esc(statusLabel[task.old_status] || task.old_status || "待确认")}</span>
        <span aria-hidden="true">→</span>
        <strong>${esc(statusLabel[task.suggest_status] || task.suggest_status)}</strong>
      </dd></div>` : ""}
      <div><dt>提交说明</dt><dd>${esc(task.detail || "未填写")}</dd></div>
    </dl>` : "";
    const body = note
      ? `<div class="cat-note-diff">
          <div><h3>原介绍</h3><p>${esc(task.old_text || "暂无介绍")}</p></div>
          <div><h3>建议改为</h3><p>${esc(task.text || "")}</p></div>
        </div>`
      : correction + (!appeal || task.target_type === "photo" ? compare : "");
    return `<article class="cat-review-card" tabindex="0">
        <div class="cat-review-head">
          <div class="cat-review-heading">
            <span class="cat-kicker">${reviewKinds[state.reviewKind]}</span>
            <h2>${esc(task.cat_name)}</h2>
          </div>
          <span class="cat-review-queue">待审 ${state.reviewPending} 条</span>
          <p>${heading}</p>
        </div>${body}` +
      (own ? '<p class="cat-review-message" role="status">这是你提交的内容，可以查看，不能投票。</p>' : "") +
      (appeal && own ? '<button type="button" class="cat-review-cancel" data-act="cat-review-cancel-appeal">撤销这条纠错</button>' : "") +
      (!own ? '<div class="cat-review-actions"><button type="button" class="cat-vote yes" data-act="cat-vote-yes"' + (voteDisabled ? " disabled" : "") + '>' + (appeal ? "同意更正" : note ? "同意修改" : task.mark ? "身份正确" : "有这只猫") + '</button>' +
      '<button type="button" class="cat-vote no" data-act="cat-vote-no"' + (voteDisabled ? " disabled" : "") + '>' + (appeal ? "保留原信息" : note ? "保留原文" : task.mark ? "身份有误" : "没有这只猫") + "</button></div>" : "") +
      (canBrowse || state.reviewAdvancing ? `<div class="cat-review-navigation">
        <button type="button" class="cat-review-arrow" data-act="cat-review-prev" aria-label="上一条"
          ${index <= 0 || state.reviewAdvancing || state.voteBusy ? "disabled" : ""}>‹</button>
        <p class="cat-review-browse-hint" role="status">${hint}</p>
        <button type="button" class="cat-review-arrow" data-act="cat-review-next" aria-label="下一条"
          ${last || state.reviewAdvancing || state.voteBusy ? "disabled" : ""}>›</button>
      </div>` : "") +
      (state.reviewLoading ? '<p class="cat-review-message" role="status">正在核对待审状态…</p>' : "") +
      (state.reviewMessage ? '<p class="cat-review-message" role="status">' + esc(state.reviewMessage) + "</p>" : "") +
      '</article>';
  }

  function description(cat) {
    const note = (state.serverNotes[cat.id] ?? cat.description ?? "").trim();
    return note === "校园猫档案整理中" ? "" : note;
  }

  function detailCover(cat, gallery) {
    const cover = catCover(cat);
    const url = cover || state.detailPreview || gallery[0]?.url;
    const className = "cat-detail-photo" + (cover || state.detailPreview ? "" : " cat-cover-fallback");
    return url ? photoButton(url, "查看" + cat.name + "的封面", "cat-view-cover-photo", className, true)
      : '<div class="' + className + ' cat-letter">' + icon("cats") + "</div>";
  }

  function galleryPlaceholders(cat, gallery) {
    if (gallery.length || !state.galleryLoading[cat.id]) return "";
    const count = Math.min(GALLERY_FIRST_PAGE_SIZE, cat.serverPhotoCount ?? GALLERY_FIRST_PAGE_SIZE);
    return '<span class="cat-gallery-placeholder" aria-hidden="true"></span>'.repeat(count);
  }

  function detailPhotos(cat, gallery) {
    return `<section class="cat-panel" ${galleryPanelHidden(cat, gallery) ? "hidden" : ""}>
      <div class="cat-panel-head"><h2>照片</h2><span class="cat-gallery-count">${galleryProgress(cat)}</span></div>
      <div class="cat-photo-grid">${gallery.map((item, index) =>
        photoButton(item.url, galleryPhotoLabel(cat, index), "cat-view-" + index,
          index < state.detailNewCount ? "cat-photo-new" : "", false, Number(item.likes) || 0)).join("")}${galleryPlaceholders(cat, gallery)}</div>
      <div class="cat-gallery-status">${galleryStatus(cat.id)}</div>
    </section>`;
  }

  function galleryPhotoLabel(cat, index) {
    const label = cat.name + "的照片 " + (index + 1);
    return index < state.detailNewCount ? label + "，新增" : label;
  }

  function syncLikeBadge(button, likes) {
    if (!button) return;
    let badge = button.querySelector(".cat-like-count");
    if (likes > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "cat-like-count";
        button.appendChild(badge);
      }
      badge.textContent = "♥ " + likes;
    } else if (badge) {
      badge.remove();
    }
  }

  function galleryPanelHidden(cat, gallery) {
    return !gallery.length && !state.galleryNext[cat.id] &&
      !state.galleryLoading[cat.id] && !state.galleryError[cat.id];
  }

  function galleryProgress(cat) {
    const total = state.galleryTotal[cat.id];
    return total == null ? "" : `${state.gallery[cat.id]?.length || 0} / ${total}`;
  }

  function galleryStatus(catId) {
    if (state.galleryLoading[catId]) {
      return state.gallery[catId]?.length && state.galleryBusy[catId]?.mode === "open" ? ""
        : '<p class="cat-gallery-loading" role="status">正在加载照片…</p>';
    }
    if (state.galleryError[catId]) return btn("加载失败，点击重试", "cat-gallery-retry");
    return state.galleryNext[catId] == null ? "" : btn("加载更多照片", "cat-gallery-more");
  }

  const galleryObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    const button = entries[0]?.target;
    if (entries[0]?.isIntersecting && button.isConnected && tab === "cats" && state.mode === "detail") {
      galleryObserver.unobserve(button);
      loadGallery(state.open, "more");
    }
  }, {rootMargin: "0px 0px 160px"}) : null;

  function observeGalleryEnd() {
    galleryObserver?.disconnect();
    window.removeEventListener("scroll", observeGalleryEnd);
    const button = $("main").querySelector('.cat-photo-region [data-act="cat-gallery-more"]');
    if (!button || !galleryObserver) return;
    if (window.scrollY > 0) galleryObserver.observe(button);
    else window.addEventListener("scroll", observeGalleryEnd, {once: true, passive: true});
  }

  function detailNote(note) {
    return `<section class="cat-panel"><div class="cat-panel-head"><h2>介绍</h2>
      ${btn("建议修改", "cat-edit-note", "cat-textbtn")}</div><p class="cat-description">${esc(note || "暂无介绍，欢迎补充。")}</p></section>`;
  }

  function detailPhotoCount(gallery, cat) {
    const total = state.galleryTotal[cat.id] ?? cat.serverPhotoCount;
    if (total != null) return total + " 张照片";
    if (state.galleryLoading[cat.id]) return "加载中…";
    return gallery.length || cat.photo || cat.serverCover ? (gallery.length || 1) + " 张照片" : "待补照片";
  }

  function detailVoteButton(cat) {
    if (state.detailVoteLoading) {
      return '<button type="button" class="cat-action ghost cat-detail-vote" disabled>读取票数…</button>';
    }
    if (state.detailVoteError || !state.ranking) {
      return '<button type="button" class="cat-action ghost cat-detail-vote" disabled>投票暂不可用</button>';
    }
    const item = (state.ranking.cats || []).find((row) => row.id === cat.id);
    const voted = new Set(state.ranking.voted || []).has(cat.id);
    const remaining = Math.max(0, Number(state.ranking.remaining) || 0);
    const disabled = !voted && remaining <= 0;
    const action = voted ? "cat-rank-cancel-" : "cat-rank-vote-";
    return `<button type="button" class="cat-action ghost cat-detail-vote${voted ? " cancel" : ""}"
      data-act="${action}${esc(cat.id)}" ${disabled ? "disabled" : ""}>${voted ? "取消投票" : "投 1 票 · " + (item?.votes || 0) + " 票"}</button>`;
  }

  function detailPage() {
    const cat = seed.find((item) => item.id === state.open);
    if (!cat) return listPage();
    const gallery = state.gallery[cat.id] || [];
    const note = description(cat);
    return `<section class="cat-page cat-detail">
      <div class="cat-subhead cat-detail-top">${btn("‹ 返回咪咪", "cat-back")}<div class="cat-detail-top-actions">${btn("信息有误", "cat-appeal", "cat-detail-topbtn")}${device.role === "admin" ? '<button type="button" class="cat-admin-trigger" data-act="cat-admin-menu">管理</button>' : ""}</div></div>
      <section class="cat-detail-card">
        <div class="cat-detail-head">${detailCover(cat, gallery)}<div class="cat-detail-copy">
          <div class="cat-name-row"><h1>${esc(cat.name)}</h1>
          <button type="button" class="cat-follow${isFollowed(cat) ? " active" : ""}" data-act="cat-toggle-follow"
            aria-label="${isFollowed(cat) ? "取消关注" : "关注"}${esc(cat.name)}" aria-pressed="${isFollowed(cat)}">${isFollowed(cat) ? "★" : "☆"}</button></div>
          <p class="cat-detail-status">${esc(statusLabel[cat.status] || cat.status)}</p>
          ${cat.aliases ? `<p class="cat-detail-alias">别名 ${esc(cat.aliases)}</p>` : ""}
        </div></div>
      <div class="cat-photo-tools"><span class="cat-photo-count">${detailPhotoCount(gallery, cat)}</span>
        ${cat.status === "campus" ? detailVoteButton(cat) : ""}
        ${btn("上传照片", "cat-upload", "cat-action ghost")}</div>
      </section>
      <div class="cat-note-region">${detailNote(note)}</div>
      <div class="cat-photo-region">${detailPhotos(cat, gallery)}</div>
      <input id="cat-photo-input" type="file" accept="image/*" hidden>
      ${state.uploadStatus ? `<p class="cat-review-message" role="status">${esc(state.uploadStatus)}</p>` : ""}
      ${state.noteStatus ? `<p class="cat-review-message" role="status">${esc(state.noteStatus)}</p>` : ""}
    </section>`;
  }

  function updateDetailGallery(catId, oldGallery, oldNote, animatePhotos) {
    const cat = seed.find((item) => item.id === catId);
    const main = $("main");
    const region = main.querySelector(".cat-photo-region");
    if (!cat || !region) return;
    const gallery = state.gallery[catId] || [];
    const note = description(cat);
    const fallback = main.querySelector(".cat-cover-fallback");
    if (fallback && (gallery[0]?.url !== oldGallery[0]?.url || cat.photo || cat.serverCover)) {
      fallback.outerHTML = detailCover(cat, gallery);
    }
    main.querySelector(".cat-photo-count").textContent = detailPhotoCount(gallery, cat);
    region.firstElementChild.hidden = galleryPanelHidden(cat, gallery);
    region.querySelector(".cat-gallery-count").textContent = galleryProgress(cat);
    const grid = region.querySelector(".cat-photo-grid");
    const previous = new Map(oldGallery.map((item, index) =>
      [item.id || item.url, grid.children[index]]));
    const template = document.createElement("template");
    gallery.forEach((item, index) => {
      const action = "cat-view-" + index;
      const label = galleryPhotoLabel(cat, index);
      const isNew = index < state.detailNewCount;
      const likes = Number(item.likes) || 0;
      let button = previous.get(item.id || item.url);
      const image = button?.firstElementChild;
      if (image?.getAttribute("src") !== item.url) {
        template.innerHTML = photoButton(item.url, label, action,
          (animatePhotos ? "cat-photo-arriving" : "") + (isNew ? " cat-photo-new" : ""), false, likes);
        button = template.content.firstElementChild;
      } else if (button.dataset.act !== action || button.getAttribute("aria-label") !== label) {
        button.dataset.act = action;
        button.setAttribute("aria-label", label);
        image.alt = label;
      }
      button?.classList.toggle("cat-photo-new", !!isNew);
      syncLikeBadge(button, likes);
      if (grid.children[index] !== button) grid.insertBefore(button, grid.children[index] || null);
    });
    while (grid.children.length > gallery.length) grid.lastElementChild.remove();
    if (!gallery.length) grid.innerHTML = galleryPlaceholders(cat, gallery);
    region.querySelector(".cat-gallery-status").innerHTML = galleryStatus(catId);
    observeGalleryEnd();
    if (note !== oldNote) {
      main.querySelector(".cat-note-region").innerHTML = detailNote(note);
      main.querySelector(".cat-add-note").classList.toggle("hidden", !!note);
    }
  }

  function reviewReference(task) {
    return seed.find((cat) => cat.id === task.cat_id)?.photo || state.gallery[task.cat_id]?.[0]?.url || "";
  }

  function page() {
    if (!state.cacheClearing && !$("main").querySelector(".cat-page")) {
      state.catalogCleared = false;
      if (Date.now() - state.catalogAt >= 60000) queueMicrotask(loadCatalog);
    }
    if (state.mode === "review-overview") return reviewOverview();
    if (state.mode === "review") return reviewPage();
    if (state.mode === "about") return aboutPage();
    if (state.mode === "mine") return minePage();
    if (!state.open) return listPage();
    if (!seed.some((cat) => cat.id === state.open)) {
      // 正在看的猫被服务器删掉了，退回列表
      state.open = "";
      state.gallery = {};
      return listPage();
    }
    queueMicrotask(observeGalleryEnd);
    return detailPage();
  }

  function reviewReferences(task) {
    return (task.references || []).filter(reference => reference.thumb);
  }

  function reviewReferenceOffset(task) {
    return task.referenceOffset ?? (task.references || []).length;
  }

  function hasMoreReviewReferences(task) {
    return reviewReferenceOffset(task) < Number(task.reference_total || 0);
  }

  function reviewReferenceRail(task) {
    const references = reviewReferences(task);
    const fallback = !references.length && !task.reference_total ? reviewReference(task) : "";
    const visible = fallback ? [{thumb: fallback}] : references;
    const label = `<div class="cat-review-label">${esc(task.cat_name)}的参考照
      <em>${visible.length}/${Number(task.reference_total || visible.length)}</em></div>`;
    if (!visible.length && !hasMoreReviewReferences(task)) {
      return label + '<p class="cat-review-empty-ref">暂无参考照片</p>';
    }
    const items = visible.map((item, index) =>
      photoButton(item.thumb, "查看档案参考照 " + (index + 1), "cat-review-reference-" + index)).join("");
    const more = hasMoreReviewReferences(task) ? `<button type="button" class="cat-review-more"
      data-act="cat-review-more-references" ${task.referenceRequest ? "disabled" : ""}>${task.referenceRequest
        ? "正在加载…" : task.referenceError ? "加载失败，重试" : "更多参考照"}</button>` : "";
    return label + `<div class="cat-review-reference-grid" aria-label="参考照，可横向滑动">${items}${more}</div>`;
  }

  function refreshReviewReferences(task) {
    if (state.reviewTask !== task || tab !== "cats") return;
    const container = $("main").querySelector(".cat-review-swipe .swipe-current .cat-review-refs");
    if (!container) return;
    const left = container.querySelector(".cat-review-reference-grid")?.scrollLeft || 0;
    container.innerHTML = reviewReferenceRail(task);
    const rail = container.querySelector(".cat-review-reference-grid");
    if (rail) rail.scrollLeft = left;
  }

  function loadMoreReviewReferences(task = state.reviewTask) {
    if (!task || !hasMoreReviewReferences(task)) return;
    if (task.referenceRequest) return task.referenceRequest;
    const offset = reviewReferenceOffset(task);
    task.referenceError = false;
    task.referenceRequest = service("reviewReferences", {token: device.token, task_id: task.task_id, offset})
      .then(reply => {
        if (!Array.isArray(reply?.references) || !Number.isInteger(reply.offset) || reply.offset < offset) {
          throw new Error("review references");
        }
        const items = task.references || [];
        const seen = new Set(items.map(item => item.photo_id));
        task.references = items.concat(reply.references.filter(item => !seen.has(item.photo_id)));
        task.referenceOffset = reply.offset;
        task.reference_total = reply.offset === offset ? offset : Number(reply.total) || 0;
      })
      .catch(() => { task.referenceError = true; })
      .finally(() => {
        task.referenceRequest = null;
        refreshReviewReferences(task);
      });
    const button = $("main").querySelector(".cat-review-more");
    if (button && state.reviewTask === task) {
      button.disabled = true;
      button.textContent = "正在加载…";
    }
    return task.referenceRequest;
  }

  async function openReview(kind = state.reviewKind) {
    const request = ++state.reviewRequest;
    state.reviewKind = kind;
    state.mode = kind ? "review" : "review-overview";
    state.reviewMessage = "";
    state.reviewTask = null;
    state.reviewTrail = [];
    state.reviewReachedEnd = false;
    state.reviewAdvancing = false;
    state.reviewNeighborRequest = null;
    state.reviewGroups = null;
    state.reviewPending = 0;
    state.reviewLoading = true;
    render();
    window.scrollTo(0, 0);
    animatePageEntry("cats");
    try {
      const reply = await service("reviewNext", {token: device.token, kind: kind || "overview"});
      if (state.reviewRequest !== request) return;
      if (kind) {
        if (reply?.task && reply.task.kind !== kind) throw new Error("review category mismatch");
        state.reviewTask = reply?.task || null;
        if (state.reviewTask) state.reviewTrail.push(state.reviewTask);
        state.reviewPending = Number(reply?.pending) || 0;
      } else {
        if (!Object.keys(reviewKinds).every(key => Number.isInteger(reply?.groups?.[key]?.count)
            && Array.isArray(reply.groups[key].names))) throw new Error("review overview unavailable");
        state.reviewGroups = reply.groups;
      }
    } catch (error) {
      if (state.reviewRequest !== request) return;
      state.reviewMessage = error?.message === "当前安装包还未配置服务" ?
        error.message : "暂时无法读取公审内容，请稍后重试。";
      state.reviewTask = null;
      state.reviewPending = 0;
    } finally {
      if (state.reviewRequest === request) {
        state.reviewLoading = false;
        if (tab === "cats") render();
        warmReviewNeighbor();
      }
    }
  }

  function showReviewTask(task, direction) {
    state.reviewTask = task;
    state.reviewMessage = "";
    if (tab !== "cats") return;
    render();
    window.scrollTo(0, 0);
    animatePageEntry("cats", {target: $("main").querySelector(".cat-review-card") || $("main"), direction});
    warmReviewNeighbor();
  }

  function fetchReviewNeighbor() {
    if (state.reviewNeighborRequest) return state.reviewNeighborRequest;
    const generation = state.reviewRequest;
    const kind = state.reviewKind;
    const viewed = state.reviewTrail.slice(-100).map(task => task.task_id);
    const request = service("reviewNext", {token: device.token, kind, viewed}).then(reply => {
      if (state.reviewRequest !== generation) return null;
      const task = reply?.task;
      if (task && task.kind !== kind) throw new Error("review category mismatch");
      if (!task || state.reviewTrail.some(item => item.task_id === task.task_id)) {
        state.reviewReachedEnd = true;
        return null;
      }
      state.reviewTrail.push(task);
      return task;
    }).finally(() => {
      if (state.reviewNeighborRequest === request) state.reviewNeighborRequest = null;
    });
    state.reviewNeighborRequest = request;
    return request;
  }

  function warmReviewNeighbor() {
    if (tab !== "cats" || state.mode !== "review" || !state.reviewTask ||
        state.reviewLoading || state.reviewAdvancing || state.reviewReachedEnd ||
        state.reviewPending <= state.reviewTrail.length ||
        state.reviewTask !== state.reviewTrail[state.reviewTrail.length - 1]) return;
    fetchReviewNeighbor().then(task => {
      if (task && tab === "cats") queueSwipePreparation();
    }).catch(() => {});
  }

  async function loadNextReviewTask() {
    const request = state.reviewRequest;
    state.reviewAdvancing = true;
    state.reviewMessage = "";
    render();
    try {
      const task = await fetchReviewNeighbor();
      if (state.reviewRequest !== request || !task) return;
      state.reviewAdvancing = false;
      showReviewTask(task, 1);
    } catch (error) {
      if (state.reviewRequest === request) state.reviewMessage = error?.message || "暂时无法加载下一条。";
    } finally {
      if (state.reviewRequest === request && state.reviewAdvancing) {
        state.reviewAdvancing = false;
        if (tab === "cats") render();
      }
    }
  }

  function reviewSwipePage(direction) {
    if (state.mode !== "review" || !state.reviewTask ||
        state.reviewLoading || state.reviewAdvancing || state.voteBusy) return null;
    const task = state.reviewTrail[state.reviewTrail.indexOf(state.reviewTask) + direction];
    return task ? {action: task.task_id, html: reviewCard(task)} : null;
  }

  function commitReviewSwipe(taskId) {
    const task = state.reviewTrail.find(item => item.task_id === taskId);
    if (!task || state.mode !== "review") return false;
    state.reviewTask = task;
    state.reviewMessage = "";
    warmReviewNeighbor();
    return true;
  }

  function browseReview(direction) {
    if (!state.reviewTask || state.mode !== "review" || state.reviewAdvancing || state.voteBusy) return;
    if (selectReviewSwipe(direction)) return;
    if (direction > 0 && !state.reviewReachedEnd && state.reviewPending > state.reviewTrail.length) {
      void loadNextReviewTask();
    }
  }

  async function vote(value) {
    const task = state.reviewTask;
    if (!task || task.own || state.reviewLoading || state.reviewAdvancing || state.voteBusy) return;
    state.voteBusy = true;
    state.reviewMessage = "";
    const request = state.reviewRequest;
    render();
    try {
      const reply = await service("reviewVote", {
        token: device.token, task_id: task.task_id, vote: value,
      });
      if (state.reviewRequest !== request) {
        if (state.mode === "review-overview") openReview("");
        return;
      }
      notice(reply?.decision === "approved" ? "已通过，感谢确认。" :
        reply?.decision === "rejected" ? "已否决，感谢纠错。" : "已记录");
      const index = state.reviewTrail.indexOf(task);
      state.reviewTrail.splice(index, 1);
      state.reviewPending = Math.max(0, state.reviewPending - 1);
      state.voteBusy = false;
      const next = state.reviewTrail[index];
      const previous = state.reviewTrail[index - 1];
      if (next) showReviewTask(next, 1);
      else if (!state.reviewReachedEnd && state.reviewPending > state.reviewTrail.length) {
        state.reviewTask = previous || null;
        void loadNextReviewTask();
      } else showReviewTask(previous || null, previous ? -1 : 0);
    } catch (error) {
      if (state.reviewRequest === request) {
        state.reviewMessage = error?.message || "投票失败，请稍后重试。";
        if (tab === "cats") {
          state.voteBusy = false;
          render();
        }
      }
    } finally {
      state.voteBusy = false;
    }
  }

  const activityKey = "nynu-cat-submissions";
  function readActivity() {
    try {
      const entries = JSON.parse(localStorage.getItem(activityKey) || "[]");
      return Array.isArray(entries) ? entries : [];
    }
    catch { return []; }
  }

  function recordActivity(cat, kind, message, ticket = "") {
    try {
      const entries = [{ cat: cat.name, kind, message, ticket, time: Date.now() }, ...readActivity()];
      localStorage.setItem(activityKey, JSON.stringify(entries.slice(0, 50)));
    } catch {}
  }

  function openCatSheet(title, body, actions, className = "") {
    $("sheet").innerHTML = `<div class="cat-sheet ${className}">
      <div class="cat-panel-head"><h2>${esc(title)}</h2>
        <button type="button" class="sheet-close" data-act="close" aria-label="关闭"><span aria-hidden="true">×</span></button></div>
      ${body}<p class="cat-form-status" role="status"></p><div class="cat-sheet-actions">${actions}</div></div>`;
    showSheetDialog($("dialog"), title);
  }

  function formBusy(form, busy, message = "") {
    if (!form?.isConnected) return;
    form.querySelector('[role="status"]').textContent = message;
    for (const control of form.querySelectorAll(".cat-sheet-actions button")) control.disabled = busy;
    form.setAttribute("aria-busy", String(busy));
  }

  function markedPhoto(url, identities) {
    return `<span class="cat-marked-photo"><img src="${esc(url)}" alt="照片">${identities
      .filter(mark => Number.isFinite(mark.x) && Number.isFinite(mark.y))
      .map(mark => `<span class="cat-photo-pin" style="--pin-x:${mark.x * 100}%;--pin-y:${mark.y * 100}%"
        aria-label="${esc(mark.name)}"><span>${esc(mark.name)}</span></span>`).join("")}</span>`;
  }

  function catIdentityPicker(cats, action) {
    return `<div class="cat-identity-picker" role="group" aria-label="照片里的猫咪">${cats.map(cat =>
      `<button type="button" class="cat-identity-option" data-act="${action}${esc(cat.id)}"
        data-cat-id="${esc(cat.id)}" aria-pressed="false">
        ${photo(cat, "cat-identity-avatar")}
        <span class="cat-identity-name">${esc(cat.name)}</span><span class="cat-identity-order" aria-hidden="true"></span>
      </button>`).join("")}</div>`;
  }

  function updateCatIdentityPicker(form, selected) {
    for (const tile of form.querySelectorAll(".cat-identity-option")) {
      const index = selected.indexOf(tile.dataset.catId);
      tile.setAttribute("aria-pressed", String(index >= 0));
      tile.querySelector(".cat-identity-order").textContent = index >= 0 ? String(index + 1) : "";
    }
  }

  function updateUploadChoices(form, upload) {
    for (const mode of form.querySelectorAll(".cat-upload-mode button")) {
      mode.setAttribute("aria-pressed", String(mode.dataset.mode === upload.mode));
    }
    const group = form.querySelector(".cat-upload-group");
    group.hidden = upload.mode === "single";
    form.classList.toggle("cat-photo-upload-multiple", !group.hidden);
    form.querySelector(".cat-upload-current").hidden = !group.hidden;
    group.querySelector(".cat-upload-count").textContent = `已选 ${upload.selected.length} 只`;
    group.querySelector("#cat-upload-unknown").setAttribute("aria-pressed", String(upload.unknownCats));
    updateCatIdentityPicker(group, upload.selected);
  }

  async function previewUpload(file, direct = false) {
    const cat = seed.find(item => item.id === state.open);
    if (!cat || state.uploadBusy) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      notice("照片不能超过 20MB，请重新拍摄或选择");
      return;
    }
    const previous = state.upload;
    const upload = {cat, direct, mode: "single", selected: [cat.id], unknownCats: false};
    state.upload = upload;
    try {
      upload.url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const preview = new Image();
      preview.src = upload.url;
      await preview.decode();
    } catch {
      if (state.upload === upload) state.upload = previous;
      notice("读不到这张照片，请重选。");
      return;
    }
    if (state.upload !== upload || state.open !== cat.id) return;
    const cats = [cat, ...seed.filter(item => item.id !== cat.id && !item.id.startsWith("cat-multi"))];
    openCatSheet(direct ? "发布照片" : "照片投稿",
      `<div class="cat-upload-main">
        <div class="cat-upload-summary">
          <img class="cat-upload-preview" src="${esc(upload.url)}" alt="所选照片">
          <div class="cat-upload-type">
            <h3>照片里有几只猫？</h3>
            <div class="cat-upload-mode" role="group" aria-label="猫咪数量">
              <button type="button" data-mode="single" data-act="cat-upload-single">单只</button>
              <button type="button" data-mode="multiple" data-act="cat-upload-multiple">多只</button>
            </div>
            <p class="cat-upload-current">投稿给 <strong>${esc(cat.name)}</strong></p>
          </div>
        </div>
        <div class="cat-upload-group" hidden>
          <div class="cat-upload-picker-heading"><h3>选择认识的猫咪</h3><span class="cat-upload-count"></span></div>
          ${catIdentityPicker(cats, "cat-upload-pick-")}
          <button type="button" id="cat-upload-unknown" class="cat-upload-unknown" data-act="cat-upload-unknown" aria-pressed="false">
            <span aria-hidden="true" class="cat-upload-unknown-check"></span>还有猫咪待确认
          </button>
        </div>
        <section class="cat-upload-location">
          <h3>拍摄区域</h3>
          ${choiceGroup("cat-upload-location", [["东区", "东区"], ["中区", "中区"], ["西区", "西区"]], "东区")}
        </section>
        <p class="cat-upload-consent">授权照片可用于档案和识别训练。${direct ? "发布后立即公开。" : "通过公审后公开展示。"}</p>
        <input id="cat-repick-input" type="file" accept="image/*" hidden>
      </div>`,
      btn("重选", "cat-repick", "cat-action ghost") +
      btn(direct ? "直接发布" : "提交公审", "cat-confirm-upload", "cat-action"), "cat-upload-sheet cat-photo-upload");
    updateUploadChoices($("sheet").querySelector(".cat-upload-sheet"), upload);
  }

  function jpegBytes(dataUrl) {
    const comma = dataUrl.indexOf(",");
    return comma < 0 ? dataUrl.length : Math.ceil((dataUrl.length - comma - 1) * 3 / 4);
  }

  async function compressedCatPhoto(url, maxSide = 1707, targetBytes = 500 * 1024) {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.width > MAX_UPLOAD_DIMENSION || image.height > MAX_UPLOAD_DIMENSION) {
      throw new Error("照片尺寸过大，请重新拍摄或选择");
    }
    let width = Math.max(1, Math.round(image.width));
    let height = Math.max(1, Math.round(image.height));
    const initial = Math.min(1, maxSide / Math.max(width, height));
    width = Math.max(1, Math.round(width * initial));
    height = Math.max(1, Math.round(height * initial));
    let last = "";
    for (let resize = 0; resize < 4; resize++) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(image, 0, 0, width, height);
      for (let quality = 0.85; quality >= 0.56; quality -= 0.06) {
        const data = canvas.toDataURL("image/jpeg", quality);
        last = data;
        if (jpegBytes(data) <= targetBytes || (resize === 3 && quality < 0.6)) return data;
      }
      width = Math.max(1, Math.round(width * 0.85));
      height = Math.max(1, Math.round(height * 0.85));
    }
    return last;
  }

  async function uploadPhoto() {
    if (!state.upload || state.uploadBusy) return;
    const upload = state.upload;
    const {cat, url, direct, mode, selected} = upload;
    if (!url || (direct && device.role !== "admin")) return;
    const form = $("sheet").querySelector(".cat-upload-sheet");
    if (!form) return;
    const unknownCats = mode === "multiple" && upload.unknownCats;
    const catIds = mode === "single" ? [cat.id] : selected;
    if (!catIds.length || (catIds.length < 2 && mode === "multiple" && !unknownCats)) {
      formBusy(form, false, "请选择至少两只猫，或选择一只并勾选「还有猫咪待确认」。");
      return;
    }
    const primary = seed.find(item => item.id === catIds[0]);
    if (!primary) return;
    state.uploadBusy = true;
    formBusy(form, true, direct ? "正在直接发布…" : "正在压缩并提交…");
    try {
      const location = choiceValue("cat-upload-location") || "东区";
      const marks = catIds.slice(1).map(cat_id => ({cat_id}));
      const reply = await service("catUpload", {
        token: device.token, cat_id: primary.id, cat_name: primary.name,
        caption: "拍摄区域：" + location, image: await compressedCatPhoto(url), raw: true,
        direct, marks, unknown_cats: unknownCats,
      });
      const published = reply?.status === "approved";
      const message = published ? "已直接发布。" : "已提交，等待公审。";
      recordActivity(primary, "照片投稿", message);
      state.mySubmissions = null;
      if (form.isConnected) {
        openCatSheet(published ? "已发布" : "已提交公审",
          published
            ? '<p>照片已直接发布到公开相册。</p><p class="cat-form-status">当前状态：已公开</p>'
            : '<p>照片通过公审后会出现在公开相册。</p><p class="cat-form-status">当前状态：待公审</p>',
          btn("查看我的投稿", "cat-mine", "cat-action"));
        notice(message);
      }
      if (state.open === cat.id) {
        state.uploadStatus = message;
        if (tab === "cats") render();
      }
    } catch (error) {
      formBusy(form, false, error?.message || "上传失败，请重试。");
    } finally {
      state.uploadBusy = false;
    }
  }

  function loadGallery(catId, mode = "open") {
    if (!catId || state.cacheClearing) return;
    if (mode === "open" && state.galleryPrefetch[catId]) {
      const job = state.galleryPrefetch[catId];
      if (Date.now() - job.at > 15000) {
        delete state.galleryPrefetch[catId];
      } else {
        return job.done.then(() => {
          if (job.usable && state.gallery[catId]?.length) {
            delete state.galleryPrefetch[catId];
            return;
          }
          delete state.galleryPrefetch[catId];
          return loadGallery(catId, mode);
        });
      }
    }
    if (state.galleryBusy[catId]) return state.galleryBusy[catId].done;
    const cat = seed.find((item) => item.id === catId);
    if (!cat || (mode === "more" && state.galleryNext[catId] == null)) return;
    const request = {mode};
    state.galleryBusy[catId] = request;
    request.done = fetchGallery(cat, request);
    return request.done;
  }

  async function prefetchCatGallery(catId) {
    if (!catId || state.cacheClearing || state.open === catId ||
        state.gallery[catId]?.length || state.galleryBusy[catId] ||
        state.galleryPrefetch[catId]) return;
    const cat = seed.find((item) => item.id === catId);
    if (!cat) return;
    const generation = state.cacheGeneration;
    const job = {at: Date.now(), usable: false, done: null};
    state.galleryPrefetch[catId] = job;
    job.done = (async () => {
      try {
        const reply = await service("catGallery", {
          token: device.token, cat_id: catId,
          limit: GALLERY_FIRST_PAGE_SIZE,
        });
        if (!Array.isArray(reply?.photos)) throw new Error("gallery");
        if (state.cacheGeneration !== generation) return;
        const incoming = reply.photos.filter((item) => item.thumb).map((item) => ({
          url: item.thumb,
          browse: item.browse || item.view || "",
          id: item.photo_id,
          caption: item.caption || "",
          likes: Number(item.likes) || 0,
          liked: !!item.liked,
          identities: item.identities || [],
          unknownCats: !!item.unknown_cats,
        }));
        const total = Number(reply.total) || 0;
        const next = reply.next_cursor || null;
        state.gallery[catId] = incoming;
        state.galleryTotal[catId] = total;
        state.galleryNext[catId] = next;
        state.galleryRevision[catId] = reply.photo_revision;
        state.serverNotes[catId] = reply.note || "";
        state.galleryError[catId] = "";
        job.usable = incoming.length > 0;
        writeGalleryCache(catId);
        if (state.open === catId && tab === "cats") {
          updateDetailGallery(catId, incoming, description(cat), false);
          markGallerySeen(catId, total);
        }
        if (incoming[0]?.url) decodePhoto(incoming[0].url).catch(() => {});
      } catch {
        job.usable = false;
        if (state.galleryPrefetch[catId] === job) delete state.galleryPrefetch[catId];
      }
    })();
    return job.done;
  }

  async function fetchGallery(cat, request) {
    const {id: catId} = cat;
    const {mode} = request;
    state.galleryError[catId] = "";
    state.galleryLoading[catId] = true;
    let shown = state.gallery[catId] || [];
    let note = description(cat);
    let animatePhotos = false;
    const update = () => {
      if (tab === "cats" && state.mode === "detail" && state.open === catId) {
        updateDetailGallery(catId, shown, note, animatePhotos);
      }
      shown = state.gallery[catId] || [];
      note = description(cat);
    };
    update();
    try {
      if (mode === "open" && !state.gallery[catId]) {
        const cached = await readGalleryCache(catId);
        if (state.galleryBusy[catId] !== request) return;
        if (Array.isArray(cached?.photos) && cached.photos.every((item) => item.browse)) {
          state.gallery[catId] = cached.photos;
          state.galleryTotal[catId] = Number(cached.total) || cached.photos.length;
          state.galleryRevision[catId] = cached.revision;
          state.galleryNext[catId] = typeof cached.next === "string" ? cached.next : null;
          if (cached.note) state.serverNotes[catId] = cached.note;
          update();
        }
      }

      if (mode === "open" && state.gallery[catId] && state.catalogBusy) {
        await state.catalogBusy.metadataReady;
        if (state.galleryBusy[catId] !== request) return;
      }
      const previous = state.gallery[catId] || [];
      const oldTotal = state.galleryTotal[catId];
      const knownRevision = state.galleryRevision[catId];
      const catalogRevision = cat.serverPhotoRevision;
      const cursor = mode === "more" ? state.galleryNext[catId] : undefined;
      const reply = await service("catGallery", {
        token: device.token, cat_id: catId, before: cursor,
        limit: mode === "more" ? GALLERY_PAGE_SIZE : GALLERY_FIRST_PAGE_SIZE,
        revision: cursor ? knownRevision : undefined,
      });
      if (state.galleryBusy[catId] !== request) return;
      if (!Array.isArray(reply?.photos)) throw new Error("gallery");
      const append = reply.append === true;
      const oldById = new Map(previous.map((item) => [item.id, item]));
      const incoming = reply.photos.filter((item) => item.thumb).map((item) => {
        const existing = oldById.get(item.photo_id);
        const caption = item.caption || "";
        const browse = item.browse || item.view || "";
        const likes = Number(item.likes) || 0;
        const liked = !!item.liked;
        const identities = item.identities || [];
        const unknownCats = !!item.unknown_cats;
        if (existing?.url === item.thumb && existing.caption === caption && existing.browse === browse &&
            likes === existing.likes && liked === existing.liked && unknownCats === existing.unknownCats &&
            JSON.stringify(identities) === JSON.stringify(existing.identities)) return existing;
        return {url: item.thumb, browse, id: item.photo_id, caption, likes, liked, identities, unknownCats};
      });
      const total = Number(reply.total) || 0;
      const next = reply.next_cursor || null;
      const replacing = !append && previous.length && knownRevision !== reply.photo_revision;
      if (replacing && tab === "cats" && state.mode === "detail" && state.open === catId) {
        // Keep cached photos visible until the replacement thumbnails can be painted.
        await Promise.all(incoming.filter((item) => item.url !== oldById.get(item.id)?.url).map((item) =>
          decodePhoto(item.url).catch(() => {})));
        if (state.galleryBusy[catId] !== request) return;
      }
      animatePhotos = !replacing;
      const sameFirstPage = mode !== "refresh" && total === oldTotal && incoming.length > 0 &&
        (!knownRevision || knownRevision === reply.photo_revision) &&
        incoming.every((item, index) => item === previous[index]);
      if (append) {
        state.gallery[catId] = previous.concat(incoming.filter((item) => !oldById.has(item.id)));
      } else if (!sameFirstPage || next == null) {
        state.gallery[catId] = incoming;
      }
      if (append || !sameFirstPage || next == null || state.galleryNext[catId] == null) {
        state.galleryNext[catId] = next;
      }
      state.galleryTotal[catId] = total;
      state.galleryRevision[catId] = reply.photo_revision;
      if (cat.serverPhotoRevision === catalogRevision) {
        cat.serverPhotoCount = total;
        cat.serverPhotoRevision = reply.photo_revision;
      }
      state.serverNotes[catId] = reply.note || "";
      markGallerySeen(catId, total);
      writeGalleryCache(catId);
    } catch {
      if (state.galleryBusy[catId] === request) state.galleryError[catId] = mode;
    } finally {
      if (state.galleryBusy[catId] === request) {
        delete state.galleryBusy[catId];
        state.galleryLoading[catId] = false;
        update();
      }
    }
  }

  function choiceGroup(id, options, selected) {
    return `<div class="cat-choice-group" id="${esc(id)}" role="radiogroup">` +
      options.map(([value, label]) => `<button type="button" role="radio" aria-checked="${value === selected}"
        class="cat-choice${value === selected ? " active" : ""}" data-value="${esc(value)}">${esc(label)}</button>`).join("") +
      "</div>";
  }

  function choiceValue(id) {
    return document.querySelector(`#${id} .cat-choice.active`)?.dataset.value || "";
  }

  function adminStatusOptions(selected = "campus") {
    return [["campus", "在校"], ["adopted", "已领养"], ["missing", "失踪"],
      ["pending", "待确认"], ["deceased", "已离世"]];
  }

  function adminStatusChoices(selected = "campus") {
    return choiceGroup("cat-admin-status-value", adminStatusOptions(), selected);
  }

  document.addEventListener("click", (event) => {
    const choice = event.target.closest?.(".cat-choice");
    const group = choice?.closest?.(".cat-choice-group");
    if (!choice || !group) return;
    for (const item of group.querySelectorAll(".cat-choice")) {
      const active = item === choice;
      item.classList.toggle("active", active);
      item.setAttribute("aria-checked", String(active));
    }
  });

  function editNote(direct = false) {
    const cat = seed.find((item) => item.id === state.open);
    if (!cat || (direct && device.role !== "admin")) return;
    openCatSheet(direct ? "编辑介绍 · " + cat.name : "建议修改 · " + cat.name,
      `<label class="cat-field">介绍<textarea id="cat-note-input" maxlength="1200"
        placeholder="写下这只猫的外貌、性格或经历">${esc(description(cat))}</textarea></label>`,
      direct ? btn("保存并发布", "cat-admin-save-note", "cat-action")
        : btn("提交公审", "cat-save-note", "cat-action"));
  }

  async function saveAdminNote() {
    if (device.role !== "admin") return;
    const form = $("sheet").querySelector(".cat-sheet");
    const text = document.getElementById("cat-note-input")?.value.trim() || "";
    const cat = seed.find((item) => item.id === state.open);
    if (!cat || state.uploadBusy) return;
    state.uploadBusy = true;
    formBusy(form, true, "正在保存…");
    try {
      const reply = await service("catAdmin", {
        token: device.token, action: "update", cat_id: cat.id, note: text,
      });
      cat.description = reply?.note ?? text;
      state.serverNotes[cat.id] = cat.description;
      recordActivity(cat, "介绍修改", "管理员已直接发布。");
      if (form.isConnected) { closeSheet(); notice("介绍已更新"); }
      if (tab === "cats" && state.mode === "detail" && state.open === cat.id) render();
    } catch (error) {
      formBusy(form, false, error?.message || "保存失败，请重试。");
    } finally {
      state.uploadBusy = false;
    }
  }

  function openAdminStatus() {
    const cat = seed.find((item) => item.id === state.open);
    if (!cat) return;
    openCatSheet("修改" + cat.name + "的状态",
      `<label class="cat-field">状态${adminStatusChoices(cat.status)}</label>`,
      btn("取消", "close", "cat-action ghost") + btn("保存状态", "cat-admin-save-status", "cat-action"));
  }

  async function saveAdminStatus() {
    const form = $("sheet").querySelector(".cat-sheet");
    const cat = seed.find((item) => item.id === state.open);
    const status = choiceValue("cat-admin-status-value");
    if (!cat || !status || state.uploadBusy) return;
    state.uploadBusy = true;
    formBusy(form, true, "正在保存…");
    try {
      await service("catAdmin", {
        token: device.token, action: "update", cat_id: cat.id, status,
      });
      cat.status = status;
      clearCatPageCache();
      recordActivity(cat, "状态修改", statusLabel[status] || status);
      if (form.isConnected) { closeSheet(); notice("状态已更新"); }
      if (tab === "cats" && state.mode === "detail" && state.open === cat.id) render();
    } catch (error) {
      formBusy(form, false, error?.message || "保存失败，请重试。");
    } finally {
      state.uploadBusy = false;
    }
  }

  function openAdminNewCat() {
    openCatSheet("新增小猫",
      `<label class="cat-field">名字<input id="cat-admin-name" maxlength="60" autocomplete="off" placeholder="猫的名字"></label>
       <label class="cat-field">状态${adminStatusChoices("campus")}</label>
       <label class="cat-field">介绍（可选）<textarea id="cat-admin-note" maxlength="1200" placeholder="外貌、性格或经历"></textarea></label>`,
      btn("取消", "close", "cat-action ghost") + btn("创建", "cat-admin-create", "cat-action"));
  }

  async function createAdminCat() {
    const form = $("sheet").querySelector(".cat-sheet");
    const name = document.getElementById("cat-admin-name")?.value.trim() || "";
    const status = choiceValue("cat-admin-status-value") || "campus";
    const note = document.getElementById("cat-admin-note")?.value.trim() || "";
    if (!name) { formBusy(form, false, "请填写猫的名字。"); return; }
    if (state.uploadBusy) return;
    state.uploadBusy = true;
    formBusy(form, true, "正在创建…");
    try {
      const reply = await service("catAdmin", {
        token: device.token, action: "create", name, status, note,
      });
      if (!reply?.cat_id) throw new Error("创建失败");
      const cat = {id: reply.cat_id, name: reply.name, aliases: "", shortAlias: "",
        status: reply.status, statusText: "", photo: "", description: reply.note || ""};
      state.localCreated.set(cat.id, Date.now());
      seed.push(cat);
      clearCatPageCache();
      primeCatImages();
      closeSheet();
      state.open = cat.id;
      state.noteStatus = "";
      state.uploadStatus = "";
      leaveList("detail", "cat-admin-new");
      loadGallery(cat.id);
      loadDetailVote(cat.id);
      notice("小猫已新增");
    } catch (error) {
      formBusy(form, false, error?.message || "创建失败，请重试。");
    } finally {
      state.uploadBusy = false;
    }
  }

  async function saveNote() {
    const form = $("sheet").querySelector(".cat-sheet");
    const text = document.getElementById("cat-note-input")?.value.trim() || "";
    const cat = seed.find((item) => item.id === state.open);
    if (!cat || state.uploadBusy) return;
    if (!text) { formBusy(form, false, "请先填写介绍。"); return; }
    state.uploadBusy = true;
    formBusy(form, true, "正在提交…");
    try {
      const reply = await service("catNote", {
        token: device.token, cat_id: cat.id, cat_name: cat.name, text,
      });
      const message = reply?.status === "pending" ? "已提交，等待公审。" : "已提交。";
      recordActivity(cat, "介绍修改", message);
      if (form.isConnected) { closeSheet(); notice(message); }
      if (state.open === cat.id) {
        state.noteStatus = message;
        if (tab === "cats") render();
      }
    } catch (error) {
      formBusy(form, false, error?.message || "提交失败，请重试。");
    } finally {
      state.uploadBusy = false;
    }
  }

  function openAppeal(photo) {
    const cat = seed.find((item) => item.id === state.open);
    if (!cat) return;
    const target = photo?.id || cat.id;
    openCatSheet("纠正" + cat.name + "的信息",
      `<input id="cat-appeal-target" type="hidden" value="${esc(target)}" data-type="${photo?.id ? "photo" : "cat"}">
      ${photo ? `<img class="cat-appeal-thumb" src="${esc(photo.url)}" alt="所选照片">` : ""}
      <label class="cat-field">问题类型
        ${choiceGroup("cat-appeal-reason", [["name", "名字或别名有误"], ["photo", "照片不是这只猫"],
          ["status", "状态有误"], ["duplicate", "重复档案"], ["copyright", "侵权或不想展示"], ["other", "其他"]],
          photo ? "photo" : "name")}
      </label>
      <label class="cat-field">正确名字（可选）
        <input id="cat-appeal-name" maxlength="60" autocomplete="off" placeholder="例如：${esc(cat.name)}">
      </label>
      <label class="cat-field">正确状态（可选）
        ${choiceGroup("cat-appeal-status", [["", "保持原状"], ["campus", "在校"], ["adopted", "已领养"],
          ["missing", "失踪"], ["pending", "待确认"], ["deceased", "已离世"]], "")}
      </label>
      <label class="cat-field">说明<textarea id="cat-appeal-detail" maxlength="800"
        placeholder="请描述需要纠正的地方">${photo && !photo.id ? "档案封面照片与这只猫不符。" : ""}</textarea></label>
      <p class="cat-muted">照片纠错通过后会自动移除该照片，并把封面换成下一张可用照片。</p>`,
      btn("提交纠错", "cat-submit-appeal", "cat-action"));
  }

  async function submitAppeal() {
    const form = $("sheet").querySelector(".cat-sheet");
    const target = document.getElementById("cat-appeal-target");
    const cat = seed.find((item) => item.id === state.open);
    if (!cat || !target || state.appealBusy) return;
    state.appealBusy = true;
    formBusy(form, true, "正在提交…");
    try {
      const reply = await service("catAppeal", {
        token: device.token, target_type: target.dataset.type, target_id: target.value, cat_id: cat.id,
        reason_type: choiceValue("cat-appeal-reason") || "other",
        detail: document.getElementById("cat-appeal-detail").value, contact: "",
        suggest_name: document.getElementById("cat-appeal-name")?.value || "",
        suggest_status: choiceValue("cat-appeal-status") || "",
      });
      recordActivity(cat, "信息纠错", "已提交公审，等待确认。", reply?.ticket);
      state.appealTicket = reply?.ticket || "";
      if (form.isConnected) {
        openCatSheet("纠错已提交公审",
          '<p>已进入公审队列，等待其他审核者确认。</p><p class="cat-form-status">纠错编号：' +
          esc(reply?.ticket || "-") + '</p>',
          btn("取消本次纠错", "cat-cancel-appeal", "cat-action ghost"));
        notice("纠错已提交公审");
      }
    } catch (error) {
      formBusy(form, false, error?.message || "提交失败，请重试。");
    } finally {
      state.appealBusy = false;
    }
  }

  function removeActivityTicket(ticket) {
    try {
      const entries = readActivity().filter((entry) => entry.ticket !== ticket);
      localStorage.setItem(activityKey, JSON.stringify(entries));
    } catch {}
  }

  async function cancelAppealTicket(ticket) {
    if (!ticket || state.appealBusy) return;
    state.appealBusy = true;
    try {
      await service("catAppealCancel", { token: device.token, ticket });
      removeActivityTicket(ticket);
      closeSheet();
      notice("已撤销这条纠错");
      if (tab === "cats" && state.mode === "mine") render();
    } catch (error) {
      openCatSheet("取消失败", '<p>这条纠错可能已经被处理，或网络暂时不可用。</p>',
        btn("重试", "cat-confirm-activity-appeal-" + ticket, "cat-action ghost"));
    } finally {
      state.appealBusy = false;
    }
  }

  async function cancelAppeal() {
    if (!state.appealTicket || state.appealBusy) return;
    const ticket = state.appealTicket;
    state.appealBusy = true;
    try {
      await service("catAppealCancel", {token: device.token, ticket});
      state.appealTicket = "";
      closeSheet();
      notice("已取消本次纠错");
    } catch (error) {
      if ($("dialog").open) {
        openCatSheet("取消失败", '<p>这次纠错可能已被处理，或网络暂时不可用。</p>',
          btn("重试", "cat-cancel-appeal", "cat-action ghost"));
      }
    } finally {
      state.appealBusy = false;
    }
  }

  function openReviewAppealCancel() {
    const task = state.reviewTask;
    if (!task || task.kind !== "appeal" || !task.own) return;
    openCatSheet("撤销这条纠错",
      "<p>撤销后，这条纠错会从公审队列移除，其他审核者不会再看到。</p>",
      btn("保留", "close", "cat-action ghost") +
      btn("确认撤销", "cat-review-cancel-appeal-confirm", "cat-action"));
  }

  async function cancelReviewAppeal() {
    const task = state.reviewTask;
    if (!task || task.kind !== "appeal" || !task.own || state.appealBusy) return;
    state.appealBusy = true;
    try {
      await service("catAppealCancel", { token: device.token, ticket: task.appeal_id });
      removeActivityTicket(task.appeal_id);
      closeSheet();
      notice("已撤销这条纠错");
      if (state.reviewTask === task) openReview();
    } catch (error) {
      openCatSheet("取消失败", '<p>这条纠错可能已经被处理，或网络暂时不可用。</p>',
        btn("重试", "cat-review-cancel-appeal", "cat-action ghost"));
    } finally {
      state.appealBusy = false;
    }
  }

  function leaveList(mode, action) {
    state.listTop = window.scrollY;
    state.listFocus = action;
    state.mode = mode;
    render();
    window.scrollTo(0, 0);
  }

  function minePage() {
    const entries = readActivity();
    const items = state.mySubmissions;
    const submissionStatus = {
      pending: "待公审",
      approved: "已公开",
      rejected: "未通过",
      cancelled: "已撤销",
    };
    const submissions = state.mySubmissionsLoading && !items
      ? '<p class="cat-rank-loading">正在读取投稿状态…</p>'
      : state.mySubmissionsError
        ? '<p class="cat-rank-empty">' + esc(state.mySubmissionsError) + '</p>'
        : items?.length
          ? '<div class="cat-submission-list">' + items.map((item) => `<div class="cat-submission">
              ${item.thumb ? `<img class="cat-submission-thumb" src="${esc(item.thumb)}" alt="${esc(item.cat_name)} 投稿照片">` : '<span class="cat-submission-thumb cat-letter">' + icon("cats") + '</span>'}
              <div class="cat-submission-copy"><strong>${esc(item.cat_name)}</strong>
                <span class="cat-submission-status ${esc(item.status)}">${esc(submissionStatus[item.status] || item.status)}</span>
                <small>${esc(new Date(item.created_at).toLocaleString("zh-CN"))}</small>
                ${item.caption ? `<p>${esc(item.caption)}</p>` : ""}
                ${item.status === "pending" ? `<button type="button" class="cat-submission-cancel" data-act="cat-cancel-submission-${esc(item.photo_id)}">撤销投稿</button>` : ""}</div>
            </div>`).join("") + '</div>'
          : items ? '<p class="cat-rank-empty">还没有提交过照片。</p>' : "";
    return `<section class="cat-page cat-detail">${catHeading("我的投稿")}
      <div class="cat-panel">
        <div class="cat-panel-head"><h2>照片投稿</h2>${btn("设备码", "cat-device", "cat-textbtn")}</div>
        <p class="cat-mine-hint">照片提交后进入公审，管理员通过后才会出现在公开相册。</p>
        ${submissions}
      </div>
      <div class="cat-panel">
        <div class="cat-panel-head"><h2>本机提交记录</h2></div>
        ${entries.length ? entries.map((entry) => `<div class="cat-activity">
          <strong>${esc(entry.cat)} · ${esc(entry.kind)}</strong>
          <span>${esc(new Date(entry.time).toLocaleString("zh-CN"))}</span>
          <p>提交时 · ${esc(entry.message)} ${entry.ticket ? "编号 " + esc(entry.ticket) : ""}</p>
          ${entry.ticket && entry.kind === "信息纠错" ? `<button type="button" class="cat-activity-cancel" data-act="cat-cancel-activity-appeal-${esc(entry.ticket)}">撤销纠错</button>` : ""}</div>`).join("")
          : "<p>暂无提交记录</p>"}
      </div></section>`;
  }

  async function cancelSubmission(photoId) {
    if (!photoId || state.submissionCancelling) return;
    state.submissionCancelling = true;
    try {
      await service("catCancelSubmission", {token: device.token, photo_id: photoId});
      closeSheet();
      state.mySubmissions = null;
      await loadMySubmissions();
      notice("已撤销本次投稿");
    } catch (error) {
      notice("撤销失败，可能已经通过公审或已撤销");
    } finally {
      state.submissionCancelling = false;
    }
  }

  async function loadMySubmissions() {
    if (state.mySubmissionsLoading) return;
    state.mySubmissionsLoading = true;
    state.mySubmissionsError = "";
    if (state.mode === "mine") render();
    try {
      const reply = await service("catSubmissions", {token: device.token});
      state.mySubmissions = Array.isArray(reply?.photos) ? reply.photos : [];
    } catch {
      state.mySubmissionsError = "投稿状态读取失败，请稍后重试";
    } finally {
      state.mySubmissionsLoading = false;
      if (state.mode === "mine") render();
    }
  }

  function aboutPage() {
    return `<section class="cat-page cat-detail">${catHeading("关于与隐私")}
      <article class="cat-panel cat-about-copy">
        <h2>资料来源</h2>
        <p>首批资料来自抖音用户「咪在南师的一天」。如需更正、删除或反馈侵权，可在档案里提交纠错。</p>
        <h2>上传与公审</h2>
        <p>请上传自己拍摄或已获授权的猫照片，避开人脸、宿舍内部和其他个人信息。照片可能用于完善档案和训练识别模型，公审通过后才公开展示。</p>
        <h2>隐私</h2>
        <p>浏览无需登录。投稿和纠错使用随机设备码。服务器会移除照片的 EXIF 和 GPS 信息并生成缩略图。</p>
        <h2>设备绑定</h2>
        <p>设备码使用本机 Android ID 的 SHA-256 哈希生成，重装或清除数据后仍可恢复同一设备码；服务器不保存原始 Android ID。</p>
      </article></section>`;
  }

  function showViewer() {
    const view = state.viewer;
    view.scale = 1;
    view.x = view.y = 0;
    $("sheet").innerHTML = `<div class="cat-viewer">
      <div class="cat-viewer-bar">
        <button type="button" data-act="close" aria-label="关闭照片">×</button>
        <div class="cat-viewer-heading"><strong></strong><span aria-live="polite"></span></div>
        <button type="button" class="cat-viewer-menu-btn" data-act="cat-view-menu" aria-label="更多照片操作">⋯</button>
      </div>
      <div class="cat-viewer-menu" hidden>
        <button type="button" data-act="cat-view-save">保存原图</button>
        ${view.allowAppeal ? `<button type="button" data-act="cat-view-identities" hidden>帮忙认猫</button>
          <button type="button" data-act="cat-view-appeal">照片有误</button>` : ""}
        ${device.role === "admin" && view.catId ? `<div class="cat-viewer-admin" role="group" aria-label="管理照片">
          <button type="button" data-act="cat-view-cover">设为猫咪封面</button>
          <button type="button" data-act="cat-view-edit-identities">编辑猫咪关联</button>
          <button type="button" data-act="cat-view-detach">从当前相册移除</button>
          <button type="button" class="danger" data-act="cat-view-delete">删除整张照片</button></div>` : ""}
      </div>
      <div class="cat-viewer-stage"><div class="cat-viewer-track"></div></div>
      <div class="cat-viewer-controls">
        <button type="button" data-act="cat-view-original">查看原图</button>
        <button type="button" class="cat-like-btn" data-act="cat-view-like" aria-label="点赞照片"><span class="cat-like-heart">♥</span><span class="cat-like-num">0</span></button>
      </div>
      <div class="cat-viewer-more" hidden><button type="button" data-act="cat-view-more">加载更多</button></div></div>`;
    showSheetDialog($("dialog"), "cat-viewer");
    view.track = $("sheet").querySelector(".cat-viewer-track");
    view.slides = new Map();
    updateViewerPage(view);
    bindViewerGestures(view);
  }

  function hideViewerMenu() {
    const menu = $("sheet").querySelector(".cat-viewer-menu");
    if (menu) menu.hidden = true;
  }

  function openViewer(items, index, title, source, allowAppeal = false, catId = "", cover = null, referenceTask = null) {
    if (!items[index]?.url) return;
    const from = source?.getBoundingClientRect();
    state.viewer = {
      items: items.map((item) => ({...item})), index, title, allowAppeal, catId, cover, referenceTask,
      gallery: state.gallery[catId],
      total: catId ? (state.galleryTotal[catId] ?? items.length) : items.length,
      direction: 1,
      moreLoading: false, moreError: false,
    };
    showViewer();
    if (!from || swipeMotion.matches) return;
    const image = state.viewer.slides.get(index);
    image.decode().then(() => {
      if (!image.isConnected || !$("dialog").open || state.viewer?.scale !== 1 ||
          state.viewer.index !== index || state.viewer.motion) return;
      const to = image.getBoundingClientRect();
      const width = Math.min(to.width, to.height * image.naturalWidth / image.naturalHeight);
      const height = width * image.naturalHeight / image.naturalWidth;
      const scale = Math.max(from.width / width, from.height / height);
      const x = from.left + from.width / 2 - to.left - to.width / 2;
      const y = from.top + from.height / 2 - to.top - to.height / 2;
      image.animate([
        {transform: `translate3d(${x}px,${y}px,0) scale(${scale})`, opacity: .7},
        {transform: "none", opacity: 1},
      ], {duration: 200, easing: "cubic-bezier(.22,.7,.34,1)"});
    }).catch(() => {});
  }

  function viewerOffset(index, drag = 0) {
    return `translate3d(calc(${-index * 100}% + ${drag}px),0,0)`;
  }

  function openCoverEditor() {
    const view = state.viewer;
    const item = view?.items[view.index];
    const cat = seed.find((value) => value.id === view?.catId);
    if (!item?.id || !cat || device.role !== "admin") return;
    openCatSheet("设置" + cat.name + "的封面",
      `<div class="cat-cover-editor"><div class="cat-cover-stage" hidden>
        <div class="cat-cover-frame"><img id="cover-image" alt="封面裁剪预览">
        <div id="cover-box" class="cat-cover-box" role="slider" tabindex="0" aria-label="封面裁剪框大小">
          <span class="cat-cover-resize" aria-hidden="true"></span>
        </div></div>
      </div><p class="cat-muted">拖动方框移动，双指捏合或拖右下角调整大小。</p></div>`,
      btn("保存封面", "cat-save-cover", "cat-action"));
    const form = $("sheet").querySelector(".cat-sheet");
    state.coverEditor = {cat, item, form, ready:false, busy:false};
    void loadCoverEditor();
  }

  async function loadCoverEditor() {
    const editor = state.coverEditor;
    if (!editor || editor.busy || device.role !== "admin") return;
    const {item, form} = editor;
    const img = form.querySelector("#cover-image");
    const button = form.querySelector(".cat-sheet-actions button");
    editor.busy = true;
    formBusy(form, true, "正在加载裁剪图片…");
    try {
      // The existing native service requests return image bytes without a cross-origin WebView fetch.
      const payload = {token: device.token, photo_id: item.id};
      let source = item.full;
      if (!source) {
        source = await service("catPreview", payload).then(reply => reply?.image, () => null);
        if (!source) source = (await service("catPhoto", payload))?.image;
      }
      if (!/^data:image\/(?:jpeg|webp|png);base64,/i.test(source || "")) throw new Error("cover image");
      if (!form.isConnected || !$("dialog").open || state.coverEditor !== editor) return;
      img.src = source;
      await img.decode();
      if (!form.isConnected || !$("dialog").open || state.coverEditor !== editor) return;
      form.querySelector(".cat-cover-stage").hidden = false;
      initCoverEditor(img, form.querySelector("#cover-box"));
      editor.ready = true;
      button.textContent = "保存封面";
      button.dataset.act = "cat-save-cover";
      formBusy(form, false);
    } catch {
      button.textContent = "重试加载";
      button.dataset.act = "cat-cover-retry";
      formBusy(form, false, "裁剪图片加载失败，请重试。");
    } finally {
      editor.busy = false;
    }
  }

  function initCoverEditor(img, box) {
    const frame = img.parentElement;
    const width = img.clientWidth;
    const height = img.clientHeight;
    frame.style.width = width + "px";
    frame.style.height = height + "px";
    const maxSize = Math.min(width, height);
    const minSize = Math.min(40, maxSize);
    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    let crop;
    const place = (x, y, size) => {
      size = clamp(Math.round(size), minSize, maxSize);
      crop = {
        x: clamp(Math.round(x), 0, width - size),
        y: clamp(Math.round(y), 0, height - size),
        size,
      };
      Object.assign(box.style, {left: crop.x + "px", top: crop.y + "px", width: size + "px", height: size + "px"});
      box.setAttribute("aria-valuenow", String(size));
    };
    box.setAttribute("aria-valuemin", String(minSize));
    box.setAttribute("aria-valuemax", String(maxSize));
    const initialSize = clamp(Math.round(maxSize * .62), minSize, maxSize);
    place((width - initialSize) / 2, (height - initialSize) / 2, initialSize);

    const pointers = new Map();
    let gesture;
    function begin(mode) {
      const points = [...pointers.values()];
      const [first, second] = points;
      gesture = first ? {
        mode, crop,
        x: second ? (first.x + second.x) / 2 : first.x,
        y: second ? (first.y + second.y) / 2 : first.y,
        distance: second ? Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)) : 0,
      } : null;
    }

    frame.addEventListener("pointerdown", event => {
      if (event.button !== 0 || pointers.size >= 2) return;
      const onBox = box.contains(event.target);
      pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
      frame.setPointerCapture?.(event.pointerId);
      if (pointers.size === 2) begin("pinch");
      else if (onBox) begin(event.target.closest(".cat-cover-resize") ? "resize" : "move");
    });
    frame.addEventListener("pointermove", event => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
      if (!gesture) return;
      const start = gesture.crop;
      if (gesture.mode === "pinch") {
        const [first, second] = pointers.values();
        const distance = Math.hypot(first.x - second.x, first.y - second.y);
        const size = clamp(Math.round(start.size * distance / gesture.distance), minSize, maxSize);
        const centerX = start.x + start.size / 2 + (first.x + second.x) / 2 - gesture.x;
        const centerY = start.y + start.size / 2 + (first.y + second.y) / 2 - gesture.y;
        place(centerX - size / 2, centerY - size / 2, size);
      } else {
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (gesture.mode === "resize") {
          place(start.x, start.y, Math.min(start.size + (dx + dy) / 2, width - start.x, height - start.y));
        } else {
          place(start.x + dx, start.y + dy, start.size);
        }
      }
    });
    const end = event => {
      if (!pointers.delete(event.pointerId)) return;
      if (gesture && pointers.size) begin("move");
      else gesture = null;
    };
    frame.addEventListener("pointerup", end);
    frame.addEventListener("pointercancel", end);
    frame.addEventListener("lostpointercapture", end);

    box.addEventListener("keydown", event => {
      const sizes = {
        ArrowLeft: crop.size - 8, ArrowDown: crop.size - 8,
        ArrowRight: crop.size + 8, ArrowUp: crop.size + 8,
        Home: minSize, End: maxSize,
      };
      if (!Object.hasOwn(sizes, event.key)) return;
      event.preventDefault();
      const size = clamp(sizes[event.key], minSize, maxSize);
      place(crop.x + (crop.size - size) / 2, crop.y + (crop.size - size) / 2, size);
    });
  }

  async function saveCoverEditor() {
    const editor = state.coverEditor;
    if (!editor?.ready || editor.busy || device.role !== "admin") return;
    const {cat, form} = editor;
    const img = form.querySelector("#cover-image");
    const box = form.querySelector("#cover-box");
    if (!img.clientWidth || !img.naturalWidth || !box.offsetWidth) {
      formBusy(form, false, "裁剪区域未准备好，请重新打开这张照片。");
      return;
    }
    editor.busy = true;
    formBusy(form, true, "正在裁剪…");
    try {
      const scale = img.naturalWidth / img.clientWidth;
      const size = Math.min(img.naturalWidth, img.naturalHeight, Math.round(box.offsetWidth * scale));
      const sx = Math.max(0, Math.min(img.naturalWidth - size, Math.round(box.offsetLeft * scale)));
      const sy = Math.max(0, Math.min(img.naturalHeight - size, Math.round(box.offsetTop * scale)));
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 600;
      canvas.getContext("2d").drawImage(img, sx, sy, size, size, 0, 0, 600, 600);
      const image = canvas.toDataURL("image/jpeg", .88);
      formBusy(form, true, "正在保存封面…");
      const reply = await service("catCover", {token: device.token, cat_id: cat.id, image});
      if (reply?.cat_id !== cat.id || !reply.cover) throw new Error("服务器未确认保存，请重试。");
      cat.serverCover = reply.cover;
      clearCatPageCache();
      if (form.isConnected && $("dialog").open && state.coverEditor === editor) {
        formBusy(form, true, "封面已更新");
        closeSheet();
        notice("封面已更新");
      }
      state.catalogAt = 0;
      if (tab === "cats") render();
      if (state.catalogBusy) await state.catalogBusy.done;
      loadCatalog(true);
    } catch (error) {
      formBusy(form, false, error?.name === "SecurityError"
        ? "无法裁剪这张图片，请重新打开照片。" : error?.message || "封面保存失败，请重试。");
    } finally {
      editor.busy = false;
    }
  }

  function openPhotoIdentities() {
    const view = state.viewer;
    const item = view?.items[view.index];
    if (!view?.catId || !item?.id) return;
    const identities = item.identities || [];
    const names = identities.map(mark => mark.name).join("、");
    const excluded = new Set([view.catId, ...identities.map(mark => mark.cat_id)]);
    const options = seed.filter(cat => !excluded.has(cat.id) && !cat.id.startsWith("cat-multi"));
    openCatSheet("帮忙认猫",
      markedPhoto(item.preview || item.url, identities) +
      (names ? `<p>已确认 ${esc(names)}</p>` : "") +
      (options.length ? catIdentityPicker(options, "cat-suggest-pick-") : "<p>暂无其他猫咪可选。</p>"),
      options.length ? btn("提交公审", "cat-suggest-identity", "cat-action") : btn("关闭", "close", "cat-action"),
      "cat-upload-sheet");
    $("sheet").querySelector(".cat-sheet").photoIdentity = {photoId: item.id, catId: ""};
  }

  async function suggestPhotoIdentity() {
    const form = $("sheet").querySelector(".cat-sheet");
    if (!form?.photoIdentity || form.getAttribute("aria-busy") === "true") return;
    const {catId, photoId} = form.photoIdentity;
    if (!catId) { formBusy(form, false, "请先选择猫咪。"); return; }
    formBusy(form, true, "正在提交…");
    try {
      await service("catTag", {token: device.token, photo_id: photoId, cat_id: catId});
      if (form.isConnected) {
        openCatSheet("已提交公审", "<p>确认身份后，这张照片会出现在这只猫的相册里。</p>",
          btn("完成", "close", "cat-action"));
      }
    } catch (error) {
      formBusy(form, false, error?.message || "提交失败，请重试。");
    }
  }

  async function editPhotoIdentities(item = state.viewer?.items[state.viewer.index]) {
    if (!item?.id || device.role !== "admin") return;
    openCatSheet("编辑猫咪关联", "<p>正在读取照片关联…</p>", "", "cat-upload-sheet cat-admin-identity-sheet");
    const loading = $("sheet").querySelector(".cat-admin-identity-sheet");
    try {
      const reply = await service("catManageIdentities", {token: device.token, photo_id: item.id});
      if (!loading.isConnected || !$("dialog").open) return;
      if (!Array.isArray(reply?.cat_ids) || !reply.version) throw new Error("photo identities");
      const selected = new Set(reply.cat_ids);
      const cats = seed.filter(cat => !cat.id.startsWith("cat-multi"));
      const ordered = [...cats.filter(cat => selected.has(cat.id)), ...cats.filter(cat => !selected.has(cat.id))];
      openCatSheet("编辑猫咪关联", `<img class="cat-upload-preview" src="${esc(item.preview || item.url)}" alt="所选照片">
          <div class="cat-upload-picker-heading"><p>选择照片中的猫咪</p><span class="cat-upload-count"></span></div>
          ${catIdentityPicker(ordered, "cat-admin-identity-pick-")}
          <button type="button" class="cat-upload-unknown" data-act="cat-admin-identity-unknown" aria-pressed="${!!reply.unknown_cats}">
            <span aria-hidden="true" class="cat-upload-unknown-check"></span>还有猫咪待确认
          </button>`,
        btn("保存关联", "cat-admin-identity-save", "cat-action"), "cat-upload-sheet cat-admin-identity-sheet");
      const form = $("sheet").querySelector(".cat-admin-identity-sheet");
      form.adminIdentity = {item, selected, version: reply.version, unknown: !!reply.unknown_cats};
      renderPhotoIdentityChoices(form);
    } catch {
      if (loading.isConnected && $("dialog").open) openCatSheet("编辑猫咪关联", "<p>暂时无法读取照片关联。</p>",
        btn("重试", "cat-view-edit-identities", "cat-action"), "cat-admin-identity-sheet");
    }
  }

  function renderPhotoIdentityChoices(form) {
    const {selected, unknown} = form.adminIdentity;
    updateCatIdentityPicker(form, [...selected]);
    form.querySelector(".cat-upload-count").textContent = `已选 ${selected.size} 只`;
    form.querySelector('[data-act="cat-admin-identity-unknown"]').setAttribute("aria-pressed", String(unknown));
  }

  async function savePhotoIdentities(form) {
    const {item, selected, unknown, version} = form.adminIdentity;
    if (!selected.size) { formBusy(form, false, "请至少选择一只猫。"); return; }
    formBusy(form, true, "正在保存关联…");
    try {
      const reply = await service("catManageIdentities", {token: device.token, photo_id: item.id,
        cat_ids: [...selected], unknown_cats: unknown, version});
      if (reply?.conflict) {
        if (form.isConnected) {
          // Refresh from the server before applying a change made against old memberships.
          await editPhotoIdentities(item);
          notice("关联有更新，已重新读取");
        }
        return;
      }
      if (!Array.isArray(reply?.cat_ids)) throw new Error("保存失败，请重试。");
      if (form.isConnected) closeSheet();
      notice("照片关联已更新");
      await loadCatalog(true);
      if (state.open) loadGallery(state.open, "refresh");
    } catch (error) {
      formBusy(form, false, error?.message || "保存失败，请重试。");
    }
  }

  async function deleteViewerPhoto(detach = false) {
    const view = state.viewer;
    if (!view || device.role !== "admin") return;
    const item = view.items[view.index];
    const catId = state.open;
    if (!item?.id || !catId) return;
    const question = detach ? "从当前猫咪的相册移除这张照片？"
      : "删除整张照片？这也会从其他猫咪的相册中移除，并删除原图和各尺寸版本。";
    if (!window.confirm(question)) return;
    const generation = state.cacheGeneration;
    try {
      const reply = await service("catDelete", {token: device.token, photo_id: item.id,
        ...(detach ? {cat_id: catId} : {})});
      if (!(detach ? reply?.removed : reply?.deleted)) throw new Error("删除失败");
      if (generation !== state.cacheGeneration) {
        notice("照片已删除");
        return;
      }
      state.gallery[catId] = (state.gallery[catId] || []).filter((photo) => photo.id !== item.id);
      state.galleryTotal[catId] = Math.max(0, (state.galleryTotal[catId] || 1) - 1);
      const cat = seed.find((value) => value.id === catId);
      if (cat?.serverPhotoCount) cat.serverPhotoCount = Math.max(0, cat.serverPhotoCount - 1);
      delete state.galleryBusy[catId];
      state.galleryNext[catId] = undefined;
      if (!detach) await deletePreviewCache(item.id);
      await writeGalleryCache(catId);
      loadCatalog(true);
      closeSheet();
      notice(detach ? "已从当前相册移除" : "照片已删除");
      if (tab === "cats" && state.mode === "detail" && state.open === catId) render();
      loadGallery(catId, "refresh");
    } catch (error) {
      notice(error?.message || "删除失败，请稍后重试");
    }
  }

  function decodePhoto(url) {
    const image = new Image();
    image.src = url;
    return image.decode();
  }

  function loadPreviewViewer(view) {
    const current = view.items[view.index];
    const task = loadPreviewItem(view, view.index);
    Promise.resolve(task).then(() => {
      if (state.viewer === view && view.items[view.index] === current) preloadViewerNeighbors(view);
    });
  }

  function preloadViewerNeighbors(view) {
    const step = view.direction < 0 ? -1 : 1;
    const index = view.index + step;
    if (index < 0 || index >= view.items.length) return;
    const item = view.items[index];
    if (!item?.id || item.preview || item.full || item.previewLoading) return;
    loadPreviewItem(view, index);
  }

  async function loadPreviewItem(view, index) {
    const item = view.items[index];
    if (!item?.id || item.preview || item.full || item.previewLoading || !item.browse) return;
    item.previewLoading = true;
    try {
      await decodePhoto(item.browse);
      if (state.viewer !== view || view.items[index] !== item) return;
      item.preview = item.browse;
      if (!view.motion && !view.gestureActive) {
        const image = view.slides.get(index);
        if (image?.isConnected && !item.full) image.src = item.browse;
      }
    } catch {}
    finally {
      item.previewLoading = false;
    }
  }

  async function saveViewerPhoto() {
    if (state.savingPhoto) return;
    const view = state.viewer;
    const item = view?.items[view.index];
    if (!item?.id) return;
    const index = view.index;
    if (typeof window.CampusAccount?.savePhoto !== "function") {
      notice("当前安装包不支持保存原图");
      return;
    }
    state.savingPhoto = true;
    const button = $("sheet").querySelector('[data-act="cat-view-save"]');
    const label = button?.textContent;
    if (button) { button.disabled = true; button.textContent = "正在保存…"; }
    try {
      let image = item.full;
      if (!image) {
        const reply = await service("catPhoto", { token: device.token, photo_id: item.id });
        image = reply?.image;
      }
      if (!image) throw new Error("原图读取失败");
      item.full = image;
      if (state.viewer === view && view.items[view.index] === item) {
        const imageEl = view.slides.get(index);
        if (imageEl?.isConnected) imageEl.src = image;
        updateViewerOriginalButton(view);
      }
      const cat = seed.find((value) => value.id === state.open);
      const name = (cat?.name || "猫咪") + "-" + item.id.slice(0, 8) + ".jpg";
      const ok = window.CampusAccount.savePhoto(image, name);
      notice(ok ? "原图已保存到手机相册" : "保存失败，请检查存储空间");
    } catch {
      notice("原图保存失败，请稍后重试");
    } finally {
      state.savingPhoto = false;
      if (button?.isConnected) { button.disabled = false; button.textContent = label || "保存原图"; }
    }
  }

  async function loadFullViewer(view) {
    const item = view.items[view.index];
    if (!item?.id || item.full || view.originalLoading) return;
    const index = view.index;
    view.originalLoading = true;
    updateViewerOriginalButton(view);
    try {
      const reply = await service("catPhoto", { token: device.token, photo_id: item.id });
      if (!reply?.image || !view.track.isConnected || state.viewer !== view) return;
      await decodePhoto(reply.image);
      const image = view.slides.get(index);
      if (image?.isConnected && state.viewer === view && view.items[index] === item) {
        item.full = reply.image;
        image.src = reply.image;
      }
    } catch {
      if (state.viewer === view) notice("原图加载失败，请稍后重试");
    } finally {
      view.originalLoading = false;
      if (state.viewer === view) updateViewerOriginalButton(view);
    }
  }

  function updateViewerLikeButton(view) {
    const button = $("sheet").querySelector('[data-act="cat-view-like"]');
    if (!button) return;
    const item = view.items[view.index];
    button.hidden = !item?.id;
    button.classList.toggle("active", !!item?.liked);
    button.classList.toggle("pending", !!view.likeBusy);
    button.setAttribute("aria-pressed", String(!!item?.liked));
    const heart = button.querySelector(".cat-like-heart");
    const count = button.querySelector(".cat-like-num");
    if (heart) heart.textContent = "♥";
    if (count) count.textContent = String(Number(item?.likes) || 0);
  }

  async function toggleViewerLike() {
    const view = state.viewer;
    const item = view?.items[view.index];
    if (!item?.id || view.likeBusy) return;
    const previousLiked = !!item.liked;
    const previousLikes = Number(item.likes) || 0;
    view.likeBusy = true;
    item.liked = !previousLiked;
    item.likes = Math.max(0, previousLikes + (item.liked ? 1 : -1));
    updateViewerLikeButton(view);
    try {
      const reply = await service("catLike", { token: device.token, photo_id: item.id });
      item.likes = Number(reply?.likes) || 0;
      item.liked = !!reply?.liked;
      if (view.catId) {
        const cached = state.gallery[view.catId]?.find((photo) => photo.id === item.id);
        if (cached) { cached.likes = item.likes; cached.liked = item.liked; }
        writeGalleryCache(view.catId);
      }
    } catch {
      item.liked = previousLiked;
      item.likes = previousLikes;
      notice("点赞失败，请稍后重试");
    } finally {
      view.likeBusy = false;
      if (state.viewer === view) updateViewerLikeButton(view);
    }
  }

  function updateViewerOriginalButton(view) {
    const button = $("sheet").querySelector('[data-act="cat-view-original"]');
    if (!button) return;
    const item = view.items[view.index];
    button.hidden = !item?.id;
    button.disabled = !!view.originalLoading || !!item?.full;
    button.textContent = view.originalLoading ? "加载中…" : item?.full ? "已显示原图" : "查看原图";
  }

  function syncViewerGallery(view) {
    const gallery = state.gallery[view.catId];
    if (!view.catId || !gallery || gallery === view.gallery) return;
    const oldItems = view.items;
    const current = oldItems[view.index];
    const previous = new Map(oldItems.filter((item) => item.id).map((item) => [item.id, item]));
    const items = gallery.map((item) => {
      const old = previous.get(item.id);
      return old?.url === item.url && old.caption === item.caption && old.browse === item.browse ? old : {...item};
    });
    if (view.cover) items.unshift(oldItems[0]);
    view.gallery = gallery;
    view.items = items;
    if (!items.length) {
      closeSheet();
      return;
    }
    const index = items.findIndex((item) => item === current || (current.id && item.id === current.id));
    const selected = index < 0 ? Math.min(view.index, items.length - 1) : index;
    if (items[selected] !== current || view.index !== selected) {
      view.scale = 1;
      view.x = view.y = 0;
      for (const slide of view.slides.values()) slide.remove();
      view.slides.clear();
    }
    view.index = selected;
    for (const [position, slide] of view.slides) {
      if (items[position] === oldItems[position]) continue;
      slide.remove();
      view.slides.delete(position);
    }
  }

  function viewerHasMore(view) {
    return view.referenceTask ? hasMoreReviewReferences(view.referenceTask)
      : !!view.catId && (state.galleryNext[view.catId] != null || !!state.galleryBusy[view.catId]);
  }

  function viewerMoreError(view) {
    return view.referenceTask ? view.referenceTask.referenceError : state.galleryError[view.catId];
  }

  function updateViewerPage(view) {
    syncViewerGallery(view);
    if (!view.items.length) return;
    for (const [index, slide] of view.slides) {
      if (Math.abs(index - view.index) <= 1) continue;
      slide.remove();
      view.slides.delete(index);
      delete view.items[index].full;
    }
    const nearest = [view.index, view.index - 1, view.index + 1];
    for (const index of nearest) {
      if (index < 0 || index >= view.items.length) continue;
      const item = view.items[index];
      let slide = view.slides.get(index);
      if (!slide) {
        slide = document.createElement("img");
        slide.draggable = false;
        slide.style.left = (index * 100) + "%";
        slide.alt = item.label || view.title;
        slide.decoding = "async";
        slide.src = item.full || item.preview || item.url;
        view.track.append(slide);
        view.slides.set(index, slide);
      }
      if (slide.getAttribute("src") !== (item.full || item.preview || item.url) &&
          !view.motion && !view.gestureActive) {
        slide.src = item.full || item.preview || item.url;
      }
      slide.setAttribute("aria-hidden", String(index !== view.index));
    }
    view.track.style.transform = viewerOffset(view.index);
    const bar = $("sheet").querySelector(".cat-viewer-bar");
    const current = view.items[view.index];
    bar.querySelector("strong").textContent = current.caption?.startsWith("拍摄区域：")
      ? view.title + " · " + current.caption.replace("拍摄区域：", "")
      : current.label || view.title;
    const management = $("sheet").querySelector(".cat-viewer-admin");
    if (management) management.hidden = !current.id;
    const identityButton = $("sheet").querySelector('[data-act="cat-view-identities"]');
    if (identityButton) identityButton.hidden = !current.id;
    updateViewerOriginalButton(view);
    loadPreviewViewer(view);
    updateViewerLikeButton(view);
    const coverCount = view.cover ? 1 : 0;
    const total = Math.max(view.referenceTask?.reference_total ?? state.galleryTotal[view.catId] ?? 0, view.items.length - coverCount);
    const label = (current.identities?.length > 1 || current.unknownCats) ? " · 合照" : "";
    bar.querySelector("span").textContent = view.index < coverCount ? "封面" : `${view.index + 1 - coverCount} / ${total}${label}`;
    const more = $("sheet").querySelector('[data-act="cat-view-more"]');
    updateViewerPageMoreButton(view);
    if (view.advanceFrom && view.advanceFrom !== current) view.advanceFrom = null;
    if (view.advanceFrom && view.items[view.index + 1]) {
      view.advanceFrom = null;
      queueMicrotask(() => {
        if (state.viewer === view && view.items[view.index] === current) stepViewer(1);
      });
    }
    if (view.index >= view.items.length - 2 && viewerHasMore(view) && !viewerMoreError(view)) {
      queueMicrotask(() => loadMoreViewer(view));
    }
  }

  async function loadMoreViewer(view, retry = false) {
    if (state.viewer !== view || !view?.track?.isConnected || view.moreLoading || (!view.catId && !view.referenceTask)) return;
    const catId = view.catId;
    const error = viewerMoreError(view);
    if (retry ? !error : error || !viewerHasMore(view)) return;
    view.moreLoading = true;
    updateViewerPageMoreButton(view);
    try {
      if (view.referenceTask) {
        await loadMoreReviewReferences(view.referenceTask);
        const references = reviewReferences(view.referenceTask);
        for (const reference of references.slice(view.items.length)) {
          view.items.push({url: reference.thumb, label: "档案参考照"});
        }
      } else {
        await loadGallery(catId, retry ? error : "more");
      }
    } finally {
      view.moreLoading = false;
      if (state.viewer === view && view.track.isConnected && !view.motion && !view.gestureActive) updateViewerPage(view);
    }
  }

  function updateViewerPageMoreButton(view) {
    const more = $("sheet").querySelector('[data-act="cat-view-more"]');
    const error = viewerMoreError(view);
    more.parentElement.hidden = view.index < view.items.length - 1 || !(viewerHasMore(view) || error);
    more.disabled = !!view.moreLoading;
    more.textContent = view.moreLoading ? "加载中…" : error ? "加载失败，重试" : "加载更多";
  }

  function settleViewer(view, step, drag = 0) {
    if (view.motion || !view.track.isConnected) return;
    const index = view.index + step;
    if (step && (index < 0 || index >= view.items.length)) return;
    const finish = () => {
      if (!view.track.isConnected || state.viewer !== view) return;
      if (index !== view.index) {
        transformViewer(1);
        view.index = index;
      }
      updateViewerPage(view);
    };
    if (swipeMotion.matches || (!step && !drag)) { finish(); return; }
    const motion = view.track.animate([
      {transform: viewerOffset(view.index, drag)},
      {transform: viewerOffset(index)},
    ], {duration: step ? 230 : 170, easing: "cubic-bezier(.22,.7,.34,1)", fill: "both"});
    view.motion = motion;
    motion.onfinish = () => {
      view.motion = null;
      finish();
      motion.cancel();
    };
  }

  function stepViewer(step, drag = 0) {
    const view = state.viewer;
    if (!view || view.motion || view.gestureActive) return;
    if (step) view.direction = step > 0 ? 1 : -1;
    if (!view.items[view.index + step]) {
      if (step > 0 && viewerHasMore(view) && !viewerMoreError(view)) {
        view.advanceFrom = view.items[view.index];
        loadMoreViewer(view);
      }
      settleViewer(view, 0, drag);
      return;
    }
    view.advanceFrom = null;
    settleViewer(view, step, drag);
  }

  function transformViewer(scale, x = 0, y = 0) {
    const view = state.viewer;
    if (!view?.track.isConnected) return;
    const stage = view.track.parentElement;
    const image = view.slides.get(view.index);
    image.getAnimations().forEach((animation) => animation.cancel());
    view.scale = Math.min(4, Math.max(1, scale));
    const ratio = image.naturalWidth / image.naturalHeight || 1;
    const width = Math.min(stage.clientWidth, stage.clientHeight * ratio);
    const height = width / ratio;
    const maxX = Math.max(0, (width * view.scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (height * view.scale - stage.clientHeight) / 2);
    view.x = Math.max(-maxX, Math.min(maxX, x));
    view.y = Math.max(-maxY, Math.min(maxY, y));
    image.style.transform = `translate3d(${view.x}px,${view.y}px,0) scale(${view.scale})`;
    const zoom = $("sheet").querySelector('[data-act="cat-view-zoom"]');
    if (zoom) {
      const zoomed = view.scale > 1;
      if (zoom.getAttribute("aria-pressed") !== String(zoomed)) {
        zoom.textContent = zoomed ? "还原" : "放大";
        zoom.setAttribute("aria-label", zoomed ? "还原照片大小" : "放大照片");
        zoom.setAttribute("aria-pressed", String(zoomed));
      }
    }
  }

  function bindViewerGestures(view) {
    const stage = view.track.parentElement;
    let start;
    const distance = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    stage.addEventListener("touchstart", (event) => {
      hideViewerMenu();
      if (view.motion || event.touches.length > 2) return;
      const touch = event.touches[0];
      const pinching = event.touches.length === 2;
      view.gestureActive = true;
      view.track.style.transform = viewerOffset(view.index);
      start = {x: touch.clientX, y: touch.clientY, scale: view.scale, drag: 0,
        offsetX: view.x, offsetY: view.y, span: pinching ? distance(event.touches) : 0,
        axis: pinching ? "pinch" : view.scale > 1 ? "pan" : "", time: event.timeStamp};
    }, {passive: true});
    stage.addEventListener("touchmove", (event) => {
      if (!start) return;
      if (event.touches.length === 2 && start.axis === "pinch" && start.span > 0) {
        transformViewer(start.scale * distance(event.touches) / start.span, start.offsetX, start.offsetY);
        return;
      }
      if (event.touches.length !== 1 || start.axis === "pinch") return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (start.axis === "pan") {
        transformViewer(start.scale, start.offsetX + dx, start.offsetY + dy);
        return;
      }
      if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 7) {
        start.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      }
      if (start.axis === "x" && (view.items.length > 1 || viewerHasMore(view))) {
        const width = stage.clientWidth;
        const hasNeighbor = view.items[view.index + (dx < 0 ? 1 : -1)];
        start.drag = hasNeighbor ? Math.max(-width, Math.min(width, dx)) : dx * .22;
        view.track.style.transform = viewerOffset(view.index, start.drag);
      }
    }, {passive: true});
    const end = (event) => {
      if (!start || (event.type === "touchend" && event.touches.length)) return;
      const gesture = start;
      start = null;
      view.gestureActive = false;
      if (event.type === "touchcancel") { settleViewer(view, 0, gesture.drag); return; }
      const touch = event.changedTouches[0];
      const dx = touch.clientX - gesture.x;
      const dy = touch.clientY - gesture.y;
      if (gesture.axis === "y" && dy > 75) { closeSheet(); return; }
      if (gesture.axis !== "x") { updateViewerPage(view); return; }
      const step = dx < 0 ? 1 : -1;
      const speed = Math.abs(dx) / Math.max(1, event.timeStamp - gesture.time);
      const turn = Math.abs(dx) > stage.clientWidth * .24 || (Math.abs(dx) > 24 && speed > .48);
      if (turn) stepViewer(step, gesture.drag);
      else settleViewer(view, 0, gesture.drag);
    };
    stage.addEventListener("touchend", end, {passive: true});
    stage.addEventListener("touchcancel", end, {passive: true});
    stage.addEventListener("dblclick", () => {
      if (!view.motion) transformViewer(view.scale > 1 ? 1 : 2);
    });
  }

  function back() {
    if (state.mode === "list") return false;
    if (state.mode === "review") { openReview(""); return true; }
    const leavingReview = state.mode === "review-overview";
    state.reviewRequest++;
    state.reviewLoading = false;
    state.mode = "list";
    state.open = "";
    state.detailPreview = "";
    clearCatPageCache();
    state.reviewTask = null;
    state.reviewMessage = "";
    render();
    window.scrollTo(0, state.listTop);
    if (leavingReview) animatePageEntry("cats");
    const origin = $("main").querySelector(`[data-act="${state.listFocus}"]`);
    origin?.focus({preventScroll: true});
    return true;
  }

  async function copyDeviceCode() {
    try {
      await navigator.clipboard.writeText(device.code);
      notice("设备码已复制");
    } catch { notice("可长按设备码手动复制"); }
  }

  function action(name) {
    if (name === "cat-browse") {
      tab = "cats";
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (name === "cat-back" || name === "cat-review-back") { back(); return; }
    if (name === "cat-clear") {
      const input = document.getElementById("cat-search");
      if (input) input.value = "";
      updateSearch("");
      return;
    }
    if (name === "cat-more") {
      openCatSheet("咪咪", "", btn("我的投稿", "cat-mine", "cat-action ghost") +
        btn("关于与隐私", "cat-about", "cat-action ghost") +
        btn("清除咪咪缓存", "cat-clear-cache", "cat-action ghost") +
        (device.role === "admin" ? `<div class="cat-sheet-admin" role="group" aria-label="管理档案">
          ${btn("新增小猫", "cat-admin-new", "cat-action ghost")}</div>` : ""));
      return;
    }
    if (name === "cat-clear-cache") { clearCatCache(); return; }
    if (name === "cat-mine" || name === "cat-about") {
      closeSheet();
      leaveList(name === "cat-mine" ? "mine" : "about", "cat-more");
      if (name === "cat-mine") void loadMySubmissions();
      return;
    }
    if (name === "cat-device") {
      openCatSheet("设备码", '<p>投稿、纠错时用于识别这台设备。</p><p class="cat-device-code">' +
        esc(device.code) + '</p>', btn("复制设备码", "cat-copy-code", "cat-action"));
      return;
    }
    if (name === "cat-copy-code") { copyDeviceCode(); return; }
    if (name === "cat-ranking") { openCatRanking(); return; }
    if (name === "cat-ranking-refresh") { loadRanking(true); return; }
    if (name.startsWith("cat-rank-vote-")) {
      voteRankingCat(name.slice("cat-rank-vote-".length));
      return;
    }
    if (name.startsWith("cat-rank-cancel-")) {
      voteRankingCat(name.slice("cat-rank-cancel-".length), true);
      return;
    }
    if (name.startsWith("cat-cancel-activity-appeal-")) {
      const ticket = name.slice("cat-cancel-activity-appeal-".length);
      openCatSheet("撤销这条纠错",
        "<p>撤销后，这条纠错会从公审队列移除，其他审核者不会再看到。</p>",
        btn("保留", "close", "cat-action ghost") +
        btn("确认撤销", "cat-confirm-activity-appeal-" + ticket, "cat-action"));
      return;
    }
    if (name.startsWith("cat-confirm-activity-appeal-")) {
      cancelAppealTicket(name.slice("cat-confirm-activity-appeal-".length));
      return;
    }
    if (name.startsWith("cat-cancel-submission-")) {
      const photoId = name.slice("cat-cancel-submission-".length);
      openCatSheet("撤销投稿",
        '<p>撤销后这张照片会从公审队列移除，不能再恢复。</p>',
        btn("保留", "close", "cat-action ghost") +
        btn("确认撤销", "cat-confirm-submission-" + photoId, "cat-action"));
      return;
    }
    if (name.startsWith("cat-confirm-submission-")) {
      cancelSubmission(name.slice("cat-confirm-submission-".length));
      return;
    }
    if (name === "cat-review") {
      state.listTop = window.scrollY;
      state.listFocus = name;
      window.scrollTo(0, 0);
      openReview("");
      return;
    }
    if (name.startsWith("cat-queue-")) {
      const kind = name.slice("cat-queue-".length);
      if (Object.keys(reviewKinds).includes(kind)) openReview(kind);
      return;
    }
    if (name === "cat-review-retry") { openReview(); return; }
    if (name === "cat-review-help") {
      openCatSheet("公审说明",
        `<div class="cat-review-guide">
          <section><h3>照片认猫</h3><p>判断照片中是否有这只猫。累计至少 5 票，其中 4 票同意或否定时得出结果。</p></section>
          <section><h3>介绍修改</h3><p>比较原介绍和修改建议。累计至少 3 票，其中 2 票同意或否定时得出结果。</p></section>
          <section><h3>信息纠错</h3><p>核对提交的理由。累计至少 5 票，其中 3 票同意或否定时得出结果。</p></section>
          <p class="cat-review-guide-tip">左右滑动浏览同类待审。滑过表示暂不表态，可以滑回去继续审核。自己提交的内容可以查看。</p>
        </div>`,
        btn("知道了", "close", "cat-action"), "cat-review-guide-sheet");
      return;
    }
    if (name === "cat-review-prev" || name === "cat-review-next") {
      browseReview(name === "cat-review-prev" ? -1 : 1); return;
    }
    if (name === "cat-review-more-references") { loadMoreReviewReferences(); return; }
    if (name === "cat-review-cancel-appeal") { openReviewAppealCancel(); return; }
    if (name === "cat-review-cancel-appeal-confirm") { cancelReviewAppeal(); return; }
    if (name === "cat-upload-single" || name === "cat-upload-multiple" ||
        name === "cat-upload-unknown" || name.startsWith("cat-upload-pick-")) {
      const upload = state.upload;
      const form = $("sheet").querySelector(".cat-upload-sheet");
      if (!upload || !form || state.uploadBusy) return;
      if (name === "cat-upload-single" || name === "cat-upload-multiple") {
        upload.mode = name === "cat-upload-single" ? "single" : "multiple";
      } else if (name === "cat-upload-unknown") {
        upload.unknownCats = !upload.unknownCats;
      } else {
        const id = name.slice("cat-upload-pick-".length);
        const index = upload.selected.indexOf(id);
        if (index >= 0) upload.selected.splice(index, 1);
        else if (upload.selected.length < 8) upload.selected.push(id);
        else { formBusy(form, false, "一张照片最多选 8 只猫。"); return; }
      }
      formBusy(form, false);
      updateUploadChoices(form, upload);
      return;
    }
    if (name === "cat-upload" || name === "cat-admin-upload") {
      const direct = name === "cat-admin-upload";
      const picker = $("cat-photo-input");
      if (picker && !state.uploadBusy && (!direct || device.role === "admin")) {
        picker.dataset.direct = String(direct);
        picker.click();
      }
      return;
    }
    if (name === "cat-repick") {
      if (!state.uploadBusy) $("cat-repick-input")?.click();
      return;
    }
    if (name === "cat-confirm-upload") { uploadPhoto(); return; }
    if (name === "cat-admin-menu") {
      const cat = seed.find((item) => item.id === state.open);
      if (!cat || device.role !== "admin") return;
      openCatSheet("管理" + cat.name, "",
        btn("修改状态", "cat-admin-status", "cat-action ghost") +
        btn("编辑介绍", "cat-admin-edit-note", "cat-action ghost") +
        btn("直接发布照片", "cat-admin-upload", "cat-action ghost"));
      return;
    }
    if (name === "cat-edit-note" || name === "cat-admin-edit-note") { editNote(name === "cat-admin-edit-note"); return; }
    if (name === "cat-admin-new") { openAdminNewCat(); return; }
    if (name === "cat-admin-create") { createAdminCat(); return; }
    if (name === "cat-admin-status") { openAdminStatus(); return; }
    if (name === "cat-admin-save-status") { saveAdminStatus(); return; }
    if (name === "cat-admin-save-note") { saveAdminNote(); return; }
    if (name === "cat-gallery-more" || name === "cat-gallery-retry") {
      const mode = name === "cat-gallery-more" ? "more" : state.galleryError[state.open];
      loadGallery(state.open, mode || "open");
      return;
    }
    if (name === "cat-save-note") { saveNote(); return; }
    if (name === "cat-appeal") { openAppeal(); return; }
    if (name === "cat-submit-appeal") { submitAppeal(); return; }
    if (name === "cat-cancel-appeal") { cancelAppeal(); return; }
    if (name === "cat-view-prev" || name === "cat-view-next") { hideViewerMenu(); stepViewer(name === "cat-view-prev" ? -1 : 1); return; }
    if (name === "cat-view-like") { toggleViewerLike(); return; }
    if (name === "cat-view-menu") {
      const menu = $("sheet").querySelector(".cat-viewer-menu");
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    if (name === "cat-view-save") { hideViewerMenu(); saveViewerPhoto(); return; }
    if (name === "cat-view-more") {
      const view = state.viewer;
      if (view) loadMoreViewer(view, !!viewerMoreError(view));
      return;
    }
    if (name === "cat-toggle-follow") {
      const cat = seed.find((item) => item.id === state.open);
      if (!cat) return;
      const followed = !isFollowed(cat);
      if (followed) state.followed.add(cat.id);
      else state.followed.delete(cat.id);
      saveFollows();
      clearCatPageCache();
      const button = $("main").querySelector('[data-act="cat-toggle-follow"]');
      button.classList.toggle("active", followed);
      button.setAttribute("aria-pressed", String(followed));
      button.setAttribute("aria-label", (followed ? "取消关注" : "关注") + cat.name);
      button.textContent = followed ? "★" : "☆";
      return;
    }
    if (name === "cat-view-original") { hideViewerMenu(); loadFullViewer(state.viewer); return; }
    if (name === "cat-view-save") { hideViewerMenu(); saveViewerPhoto(); return; }
    if (name === "cat-view-cover") { hideViewerMenu(); openCoverEditor(); return; }
    if (name === "cat-save-cover") { saveCoverEditor(); return; }
    if (name === "cat-cover-retry") { loadCoverEditor(); return; }
    if (name === "cat-view-edit-identities") { editPhotoIdentities(); return; }
    if (name === "cat-admin-identity-save" || name === "cat-admin-identity-unknown" ||
        name.startsWith("cat-admin-identity-pick-")) {
      const form = $("sheet").querySelector(".cat-admin-identity-sheet");
      if (!form?.adminIdentity || form.getAttribute("aria-busy") === "true" || device.role !== "admin") return;
      if (name === "cat-admin-identity-save") { savePhotoIdentities(form); return; }
      const {selected} = form.adminIdentity;
      if (name === "cat-admin-identity-unknown") {
        form.adminIdentity.unknown = !form.adminIdentity.unknown;
      } else {
        const id = name.slice("cat-admin-identity-pick-".length);
        if (selected.has(id)) selected.delete(id);
        else if (selected.size < 8) selected.add(id);
        else { formBusy(form, false, "一张照片最多选 8 只猫。"); return; }
      }
      formBusy(form, false);
      renderPhotoIdentityChoices(form);
      return;
    }
    if (name === "cat-view-identities") { openPhotoIdentities(); return; }
    if (name.startsWith("cat-suggest-pick-")) {
      const form = $("sheet").querySelector(".cat-upload-sheet");
      if (form?.photoIdentity && form.getAttribute("aria-busy") !== "true") {
        form.photoIdentity.catId = name.slice("cat-suggest-pick-".length);
        updateCatIdentityPicker(form, [form.photoIdentity.catId]);
      }
      return;
    }
    if (name === "cat-suggest-identity") { suggestPhotoIdentity(); return; }
    if (name === "cat-view-delete" || name === "cat-view-detach") {
      hideViewerMenu(); deleteViewerPhoto(name === "cat-view-detach"); return;
    }
    if (name === "cat-view-zoom") {
      if (!state.viewer?.motion && !state.viewer?.gestureActive) transformViewer(state.viewer?.scale > 1 ? 1 : 2);
      return;
    }
    if (name === "cat-view-appeal") { hideViewerMenu(); openAppeal(state.viewer?.items[state.viewer.index]); return; }
    if (name.startsWith("cat-review-reference-")) {
      const task = state.reviewTask;
      if (!task) return;
      const available = reviewReferences(task).map(item => ({url: item.thumb, label: "档案参考照"}));
      if (!available.length && !task.reference_total && reviewReference(task)) {
        available.push({url: reviewReference(task), label: "档案参考照"});
      }
      const index = Number(name.slice("cat-review-reference-".length));
      openViewer(available, index, task.cat_name, $("main").querySelector(`[data-act="${name}"]`),
        false, "", null, task);
      return;
    }
    if (name.startsWith("cat-review-photo-")) {
      const task = state.reviewTask;
      if (!task) return;
      if (task.mark) {
        openCatSheet("标记的猫咪", '<div class="cat-mark-detail">' +
          markedPhoto(task.thumb, [{...task.mark, name: task.cat_name}]) + '</div>',
          btn("返回审核", "close", "cat-action"));
        return;
      }
      const images = [{url: task.thumb, label: "待审照片"}, {url: reviewReference(task), label: "档案参考照"}];
      const selected = images[Number(name.slice("cat-review-photo-".length))];
      const available = images.filter((item) => item.url);
      openViewer(available, available.indexOf(selected), task.cat_name, $("main").querySelector(`[data-act="${name}"]`));
      return;
    }
    if (name.startsWith("cat-view-")) {
      const cat = seed.find((item) => item.id === state.open);
      if (!cat) return;
      const source = $("main").querySelector(`[data-act="${name}"]`);
      const gallery = state.gallery[cat.id] || [];
      if (name === "cat-view-cover-photo") {
        const url = source?.querySelector("img")?.getAttribute("src");
        if (!url) return;
        const index = gallery.findIndex((item) => item.url === url);
        if (index < 0) openViewer([{url}, ...gallery], 0, cat.name, source, true, cat.id, {url});
        else openViewer(gallery, index, cat.name, source, true, cat.id);
      } else {
        openViewer(gallery, Number(name.slice("cat-view-".length)), cat.name, source, true, cat.id);
      }
      return;
    }
    if (name === "cat-vote-yes") { vote("yes"); return; }
    if (name === "cat-vote-no") { vote("no"); return; }
    if (name.startsWith("cat-filter-")) {
      if (typeof selectSwipeFilter === "function" && selectSwipeFilter(name)) return;
      setCatFilter(name.slice("cat-filter-".length));
      render();
      return;
    }
    if (name.startsWith("cat-open-")) {
      const catId = name.slice("cat-open-".length);
      const source = $("main").querySelector(`[data-act="${name}"] .cat-thumb`);
      const sourceImage = source?.querySelector("img");
      const previewUrl = sourceImage?.currentSrc || sourceImage?.getAttribute("src") || "";
      const openDetail = () => {
        state.open = catId;
        state.detailPreview = previewUrl;
        state.noteStatus = "";
        state.uploadStatus = "";
        state.detailSeen = Object.hasOwn(state.seen, catId) ? state.seen[catId] : undefined;
        state.detailNewCount = 0;
        leaveList("detail", name);
        loadGallery(catId);
        loadDetailVote(catId);
      };
      if (typeof document.startViewTransition !== "function" || !source) {
        openDetail();
        return;
      }
      source.style.viewTransitionName = "cat-cover";
      const transition = document.startViewTransition(() => {
        openDetail();
        const target = $("main").querySelector('[data-act="cat-view-cover-photo"] img');
        if (target) target.style.viewTransitionName = "cat-cover";
      });
      transition.finished.finally(() => {
        source.style.viewTransitionName = "";
        const target = $("main").querySelector('[data-act="cat-view-cover-photo"] img');
        if (target) target.style.viewTransitionName = "";
      });
    }
  }

  let prefetchGesture = null;

  function cancelPrefetchGesture() {
    if (prefetchGesture?.timer) clearTimeout(prefetchGesture.timer);
    prefetchGesture = null;
  }

  function prefetchCardAt(target) {
    if (tab !== "cats" || state.mode !== "list") return "";
    const card = target?.closest?.(".cat-card");
    const act = card?.dataset.act || "";
    return act.startsWith("cat-open-") ? act.slice("cat-open-".length) : "";
  }

  function startPrefetchGesture(event) {
    if (event.button > 0) return;
    const catId = prefetchCardAt(event.target);
    if (!catId) return;
    cancelPrefetchGesture();
    const gesture = {id: event.pointerId, x: event.clientX, y: event.clientY, catId,
      moved: false, fired: false, timer: null};
    gesture.timer = setTimeout(() => {
      if (prefetchGesture !== gesture || gesture.moved) return;
      gesture.fired = true;
      prefetchCatGallery(gesture.catId);
    }, 140);
    prefetchGesture = gesture;
  }

  function movePrefetchGesture(event) {
    const gesture = prefetchGesture;
    if (!gesture || event.pointerId !== gesture.id || gesture.moved) return;
    if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) {
      gesture.moved = true;
      if (gesture.timer) clearTimeout(gesture.timer);
      prefetchGesture = null;
    }
  }

  function finishPrefetchGesture(event, cancelled = false) {
    const gesture = prefetchGesture;
    if (!gesture || event.pointerId !== gesture.id) return;
    if (gesture.timer) clearTimeout(gesture.timer);
    if (!cancelled && !gesture.moved && !gesture.fired) prefetchCatGallery(gesture.catId);
    prefetchGesture = null;
  }

  document.addEventListener("scroll", event => {
    const rail = event.target;
    if (!rail.matches?.(".cat-review-reference-grid") || !rail.isConnected) return;
    const task = state.reviewTask;
    if (!task || task.referenceError || !hasMoreReviewReferences(task)) return;
    if (rail.scrollWidth - rail.scrollLeft - rail.clientWidth <= 90) void loadMoreReviewReferences(task);
  }, {capture: true, passive: true});

  document.addEventListener("pointerdown", startPrefetchGesture, {passive: true});
  document.addEventListener("pointermove", movePrefetchGesture, {passive: true});
  document.addEventListener("pointerup", (event) => finishPrefetchGesture(event), {passive: true});
  document.addEventListener("pointercancel", (event) => finishPrefetchGesture(event, true), {passive: true});
  document.addEventListener("scroll", cancelPrefetchGesture, {capture: true, passive: true});

  function updateSearch(value) {
    const viewport = $("main").querySelector(".cat-swipe");
    if (!viewport || state.query === value) return;
    cancelPageSwipe();
    state.query = value;
    viewport.outerHTML = swipeViewport(catListContent(), false, " cat-swipe");
    queueSwipePreparation();
  }

  document.addEventListener("load", (event) => {
    const image = event.target;
    if (!image.matches?.(".cat-photo-arriving img")) return;
    image.parentElement.classList.remove("cat-photo-arriving");
    if (!swipeMotion.matches) image.animate([{opacity: 0}, {opacity: 1}], {duration: 150, easing: "ease-out"});
  }, true);

  document.addEventListener("input", (event) => {
    if (event.target.id === "cat-search" && !event.isComposing) updateSearch(event.target.value);
  });
  document.addEventListener("compositionend", (event) => {
    if (event.target.id === "cat-search") updateSearch(event.target.value);
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.id === "cat-search" && event.key === "Enter") event.target.blur();
    if (!$("dialog").open && tab === "cats" && state.mode === "review" &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      browseReview(event.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (!$("dialog").open || !$("sheet").querySelector(".cat-viewer")) return;
    if (event.key === "ArrowLeft") stepViewer(-1);
    if (event.key === "ArrowRight") stepViewer(1);
  });

  document.addEventListener("change", (event) => {
    if (!["cat-photo-input", "cat-repick-input"].includes(event.target.id) || !event.target.files?.[0]) return;
    const direct = event.target.id === "cat-repick-input"
      ? state.upload?.direct === true : event.target.dataset.direct === "true";
    previewUpload(event.target.files[0], direct && device.role === "admin");
    event.target.value = "";
  });
  document.getElementById("dialog").addEventListener("close", () => {
    if (document.getElementById("dialog").open) return;
    state.upload = null;
    state.viewer = null;
    state.coverEditor = null;
  });

  window.catsPage = page;
  window.cats = { page, action, back, reviewSwipePage, commitReviewSwipe };
})();
