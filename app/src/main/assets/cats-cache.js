"use strict";
/**
 * 猫咪档案的本地缓存层。
 *
 * 只负责「存/取」，不碰 DOM、不发网络请求：
 *  - IndexedDB：相册（galleries）与预览图（previews）
 *  - localStorage：目录快照（nynu-cat-catalog-v1）
 *
 * 依赖注入：create({ state }) —— 需要读 state.catalogVersion / galleryTotal 等字段，
 * 因此由 cats.js 把自己的 state 传进来，模块本身不持有全局状态。
 */
window.CatsCache = (function () {
  const CATALOG_CACHE_KEY = "nynu-cat-catalog-v1";
  const GALLERY_DB = "nynu-cat-gallery-v1";
  const PREVIEW_DB = "nynu-cat-previews-v1";

  function randomToken() {
    const bytes = new Uint8Array(24);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function randomCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const pick = () => Array.from({ length: 3 }, () =>
      alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
    return pick() + "-" + pick();
  }

  function create({ state }) {
    let galleryConnection;
    let previewConnection;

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
        localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({at: Date.now(), version: state.catalogVersion, cats}));
      } catch {}
    }

    async function readGalleryCache(catId) {
      try {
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

    return {
      galleryDb, previewDb, previewKey,
      readPreviewCache, writePreviewCache, deletePreviewCache, clearPreviewCache,
      readCatalogCache, writeCatalogCache,
      readGalleryCache, writeGalleryCache,
      randomToken, randomCode,
    };
  }

  return {create};
})();
