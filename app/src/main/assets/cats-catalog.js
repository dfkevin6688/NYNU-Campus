"use strict";
/**
 * 猫咪目录同步与本地关注/已读状态。
 * 依赖通过 create(env) 注入。
 * 需要的 env 键：state、seed、device、service、redraw、tabOf、$、
 * notice、formBusy、closeSheet、galleryDb、clearPreviewCache、
 * readCatalogCache、writeCatalogCache、catPageCache、failedCovers、
 * CODE_KEY、LEGACY_TOKEN_KEY。
 */
window.CatsCatalog = (function () {
  function create(env) {
    const {state} = env;
    const seed = env.seed;
    const device = env.device;
    // 设备绑定信息沿用 cats.js 里的 localStorage 键（device 初始化也在那边用）。
    const CODE_KEY = env.CODE_KEY;
    const LEGACY_TOKEN_KEY = env.LEGACY_TOKEN_KEY;
    // 关注与已读状态只在本文件使用，随函数一起搬过来。
    const FOLLOW_KEY = "nynu-cat-follows-v1";
    const SEEN_KEY = "nynu-cat-seen-v1";
    const catPageCache = env.catPageCache;
    const failedCovers = env.failedCovers;
    const preloadedCatImages = new Set();

    function clearCatPageCache() { catPageCache.clear(); }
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
      if (env.tabOf() !== "cats" || state.mode !== "detail" || state.open !== catId || total == null) return;
      state.detailSeen ??= total;
      state.detailNewCount = Math.max(0, total - state.detailSeen);
      if (state.seen[catId] === total) return;
      state.seen[catId] = total;
      saveSeen();
    }

    let registered = false;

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
    async function registerDevice() {
      if (registered) return;
      registered = true;
      try {
        const payload = { token: device.token, code: device.code };
        if (device.legacyToken) payload.legacy_token = device.legacyToken;
        const reply = await env.service("device", payload);
        device.role = reply?.role || "user";
        if (env.tabOf() === "cats") env.redraw();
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
        const cached = env.readCatalogCache();
        if (state.catalogItems === null && cached) {
          state.catalogVersion = cached.version || "";
          state.catalogItems = new Map(cached.cats.map((cat) => [cat.cat_id, cat]));
          applyCatalog(cached.cats);
          pruneSeedToServer(catalogIds(cached.cats), {keepLocal: true});
          if (env.tabOf() === "cats" && state.mode === "list" && !state.open) env.redraw();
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
        const reply = await env.service(checking ? "catUpdates" : "catCatalog", payload);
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
          env.writeCatalogCache(Array.from(items.values()));
          if (env.tabOf() === "cats" && state.mode === "list" && !state.open) env.redraw();
        }
        const coverIds = Array.from(items.values())
          .filter((item) => item.cover_revision && item.cover_revision !== item.cachedCoverRevision)
          .map((item) => item.cat_id);
        request.finishMetadata();
        for (let start = 0; start < coverIds.length; start += 24) {
          const covers = await env.service("catCatalog", {token: device.token, cover_ids: coverIds.slice(start, start + 24)});
          if (state.catalogBusy !== request || state.cacheClearing || !Array.isArray(covers?.cats)) return;
          applyCatalog(covers.cats.map(merge));
          env.writeCatalogCache(Array.from(items.values()));
          if (env.tabOf() === "cats" && state.mode === "list" && !state.open) env.redraw();
        }
      } catch {}
      finally {
        request.finishMetadata();
        if (state.catalogBusy === request) state.catalogBusy = null;
      }
    }

    async function clearCatCache() {
      if (state.cacheClearing) return;
      const form = env.$("sheet").querySelector(".cat-sheet");
      state.cacheClearing = true;
      state.cacheGeneration++;
      env.formBusy(form, true, "正在清除缓存…");
      try {
        if (window.indexedDB) {
          const db = await env.galleryDb();
          await new Promise((resolve, reject) => {
            const tx = db.transaction("galleries", "readwrite");
            tx.objectStore("galleries").clear();
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
          });
          await env.clearPreviewCache();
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
        if (form?.isConnected && env.$("dialog").open) env.closeSheet();
        if (env.tabOf() === "cats") {
          if (state.mode === "detail") {
            state.mode = "list";
            state.open = "";
          }
          env.redraw();
        }
        env.notice("照片缓存已清除，猫目录已保留");
      } catch {
        env.formBusy(form, false, "缓存清除失败，请重试");
      } finally {
        state.cacheClearing = false;
      }
    }

    return {applyCatalog, pruneSeedToServer, catalogIds, register: registerDevice, load: loadCatalog,
            refresh: refreshCatalog, clearCache: clearCatCache,
            loadFollows, saveFollows, loadSeen, saveSeen, isFollowed, newPhotoCount, markSeen: markGallerySeen,
            clearPageCache: clearCatPageCache, catLocal, cacheCovers, catCover, primeImages: primeCatImages};
  }
  return {create};
})();
