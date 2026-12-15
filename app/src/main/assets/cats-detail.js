"use strict";
/**
 * 猫咪详情页与相册：详情骨架、图片位、点赞徽标、相册分页加载与预取。
 * 依赖通过 create(env) 注入。
 *
 * 需要的 env 键：
 *  - state            猫咪档案的共享状态对象（gallery/galleryBusy/detailNewCount…）
 *  - seed             猫目录数组（window.CATS_SEED 派生的可变列表）
 *  - esc              HTML 转义
 *  - btn              小按钮渲染
 *  - icon             图标渲染（detailCover 的字母封面）
 *  - $                document.getElementById 简写
 *  - tabOf()          当前页签（"cats" / "grid" …）
 *  - device           设备身份（device.role / device.token）
 *  - service(op, p)   原生服务调用
 *  - catCover(cat)    封面地址选择
 *  - listPage()       列表页渲染（detailPage 找不到猫时的回退）
 *  - isFollowed(cat)  关注判定
 *  - markGallerySeen(catId, total) 记录已读照片数
 *  - readGalleryCache(catId)      读相册缓存
 *  - writeGalleryCache(catId)     写相册缓存
 *  - decodePhoto(url)             缩略图预解码
 *
 * 函数体逐字搬自 cats.js；不在本文件作用域的标识符统一加上 env 前缀。
 * 全局对象（document / window / Date / IntersectionObserver / Promise…）保持原样。
 *
 * 另注：statusLabel 状态文案表与 GALLERY_FIRST_PAGE_SIZE / GALLERY_PAGE_SIZE 两个分页常量
 * 原样抄进来（cats.js 里是常量而非注入项，搬走后仍逐字一致）。
 */
window.CatsDetail = (function () {
  function create(env) {
    const {state} = env;

    const statusLabel = {
      campus: "在校",
      adopted: "已领养",
      missing: "失踪",
      deceased: "已离世",
      pending: "待确认",
    };

    // 相册分页大小，与 cats.js 保持同一数值。
    const GALLERY_FIRST_PAGE_SIZE = 6;
    const GALLERY_PAGE_SIZE = 12;

    function catHeading(title, backAction = "cat-back") {
      return `<div class="cat-subhead">${env.btn("‹ 返回咪咪", backAction)}<h1>${env.esc(title)}</h1></div>`;
    }

    function photoButton(url, label, action, className = "", priority = false, likes = 0) {
      if (!url) return '<span class="cat-photo-unavailable">暂无照片</span>';
      return `<button class="cat-image-button ${className}" type="button" data-act="${action}" aria-label="${env.esc(label)}">
      <img src="${env.esc(url)}" alt="${env.esc(label)}" decoding="async"
        ${priority ? 'fetchpriority="high"' : 'loading="lazy"'}>
      ${likes > 0 ? `<span class="cat-like-count">♥ ${likes}</span>` : ""}</button>`;
    }

    function description(cat) {
      const note = (state.serverNotes[cat.id] ?? cat.description ?? "").trim();
      return note === "校园猫档案整理中" ? "" : note;
    }

    function detailCover(cat, gallery) {
      const cover = env.catCover(cat);
      const url = cover || state.detailPreview || gallery[0]?.url;
      const className = "cat-detail-photo" + (cover || state.detailPreview ? "" : " cat-cover-fallback");
      return url ? photoButton(url, "查看" + cat.name + "的封面", "cat-view-cover-photo", className, true)
        : '<div class="' + className + ' cat-letter">' + env.icon("cats") + "</div>";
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
      if (state.galleryError[catId]) return env.btn("加载失败，点击重试", "cat-gallery-retry");
      return state.galleryNext[catId] == null ? "" : env.btn("加载更多照片", "cat-gallery-more");
    }

    const galleryObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
      const button = entries[0]?.target;
      if (entries[0]?.isIntersecting && button.isConnected && env.tabOf() === "cats" && state.mode === "detail") {
        galleryObserver.unobserve(button);
        loadGallery(state.open, "more");
      }
    }, {rootMargin: "0px 0px 160px"}) : null;

    function observeGalleryEnd() {
      galleryObserver?.disconnect();
      window.removeEventListener("scroll", observeGalleryEnd);
      const button = env.$("main").querySelector('.cat-photo-region [data-act="cat-gallery-more"]');
      if (!button || !galleryObserver) return;
      if (window.scrollY > 0) galleryObserver.observe(button);
      else window.addEventListener("scroll", observeGalleryEnd, {once: true, passive: true});
    }

    function detailNote(note) {
      return `<section class="cat-panel"><div class="cat-panel-head"><h2>介绍</h2>
      ${env.btn("建议修改", "cat-edit-note", "cat-textbtn")}</div><p class="cat-description">${env.esc(note || "暂无介绍，欢迎补充。")}</p></section>`;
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
      data-act="${action}${env.esc(cat.id)}" ${disabled ? "disabled" : ""}>${voted ? "取消投票" : "投 1 票 · " + (item?.votes || 0) + " 票"}</button>`;
    }

    function detailPage() {
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat) return env.listPage();
      const gallery = state.gallery[cat.id] || [];
      const note = description(cat);
      return `<section class="cat-page cat-detail">
      <div class="cat-subhead cat-detail-top">${env.btn("‹ 返回咪咪", "cat-back")}<div class="cat-detail-top-actions">${env.btn("信息有误", "cat-appeal", "cat-detail-topbtn")}${env.device.role === "admin" ? '<button type="button" class="cat-admin-trigger" data-act="cat-admin-menu">管理</button>' : ""}</div></div>
      <section class="cat-detail-card">
        <div class="cat-detail-head">${detailCover(cat, gallery)}<div class="cat-detail-copy">
          <div class="cat-name-row"><h1>${env.esc(cat.name)}</h1>
          <button type="button" class="cat-follow${env.isFollowed(cat) ? " active" : ""}" data-act="cat-toggle-follow"
            aria-label="${env.isFollowed(cat) ? "取消关注" : "关注"}${env.esc(cat.name)}" aria-pressed="${env.isFollowed(cat)}">${env.isFollowed(cat) ? "★" : "☆"}</button></div>
          <p class="cat-detail-status">${env.esc(statusLabel[cat.status] || cat.status)}</p>
          ${cat.aliases ? `<p class="cat-detail-alias">别名 ${env.esc(cat.aliases)}</p>` : ""}
        </div></div>
      <div class="cat-photo-tools"><span class="cat-photo-count">${detailPhotoCount(gallery, cat)}</span>
        ${cat.status === "campus" ? detailVoteButton(cat) : ""}
        ${env.btn("上传照片", "cat-upload", "cat-action ghost")}</div>
      </section>
      <div class="cat-note-region">${detailNote(note)}</div>
      <div class="cat-photo-region">${detailPhotos(cat, gallery)}</div>
      <input id="cat-photo-input" type="file" accept="image/*" hidden>
      ${state.uploadStatus ? `<p class="cat-review-message" role="status">${env.esc(state.uploadStatus)}</p>` : ""}
      ${state.noteStatus ? `<p class="cat-review-message" role="status">${env.esc(state.noteStatus)}</p>` : ""}
    </section>`;
    }

    function updateDetailGallery(catId, oldGallery, oldNote, animatePhotos) {
      const cat = env.seed.find((item) => item.id === catId);
      const main = env.$("main");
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
      const cat = env.seed.find((item) => item.id === catId);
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
      const cat = env.seed.find((item) => item.id === catId);
      if (!cat) return;
      const generation = state.cacheGeneration;
      const job = {at: Date.now(), usable: false, done: null};
      state.galleryPrefetch[catId] = job;
      job.done = (async () => {
        try {
          const reply = await env.service("catGallery", {
            token: env.device.token, cat_id: catId,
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
          env.writeGalleryCache(catId);
          if (state.open === catId && env.tabOf() === "cats") {
            updateDetailGallery(catId, incoming, description(cat), false);
            env.markGallerySeen(catId, total);
          }
          if (incoming[0]?.url) env.decodePhoto(incoming[0].url).catch(() => {});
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
        if (env.tabOf() === "cats" && state.mode === "detail" && state.open === catId) {
          updateDetailGallery(catId, shown, note, animatePhotos);
        }
        shown = state.gallery[catId] || [];
        note = description(cat);
      };
      update();
      try {
        if (mode === "open" && !state.gallery[catId]) {
          const cached = await env.readGalleryCache(catId);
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
        const reply = await env.service("catGallery", {
          token: env.device.token, cat_id: catId, before: cursor,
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
        if (replacing && env.tabOf() === "cats" && state.mode === "detail" && state.open === catId) {
          // Keep cached photos visible until the replacement thumbnails can be painted.
          await Promise.all(incoming.filter((item) => item.url !== oldById.get(item.id)?.url).map((item) =>
            env.decodePhoto(item.url).catch(() => {})));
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
        env.markGallerySeen(catId, total);
        env.writeGalleryCache(catId);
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

    return {
      catHeading, photoButton, description, statusLabel, cover: detailCover,
      placeholders: galleryPlaceholders, photos: detailPhotos, photoLabel: galleryPhotoLabel,
      likeBadge: syncLikeBadge, panelHidden: galleryPanelHidden, progress: galleryProgress,
      status: galleryStatus, observeEnd: observeGalleryEnd, note: detailNote,
      photoCount: detailPhotoCount, voteButton: detailVoteButton, page: detailPage,
      updateGallery: updateDetailGallery, loadGallery, prefetchGallery: prefetchCatGallery,
      fetchGallery,
    };
  }
  return {create};
})();
