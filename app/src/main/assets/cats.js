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
  const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
  const MAX_UPLOAD_DIMENSION = 8000;
  const catPageCache = new Map();
  const failedCovers = new Set();
  const preloadedCatImages = new Set();
  // 缓存层在 cats-cache.js 里，这里只做注入与别名，保持原有调用点不变。
  const Caches = window.CatsCache.create({ state });
  const {
    galleryDb, previewDb, previewKey, readPreviewCache, writePreviewCache,
    deletePreviewCache, clearPreviewCache, readCatalogCache, writeCatalogCache,
    readGalleryCache, writeGalleryCache, randomToken, randomCode,
  } = Caches;

  // 排行榜在 cats-ranking.js 里，依赖以惰性方式注入（openCatSheet/btn/render 都在 cats.js 之后加载）。
  const Ranking = window.CatsRanking.create({
    state, seed,
    esc: (...args) => esc(...args),
    photo: (...args) => photo(...args),
    service: (operation, payload) => service(operation, payload),
    device: () => device,
    redraw: () => render(),
    tabOf: () => tab,
    sheet: (...args) => openCatSheet(...args),
    button: (...args) => btn(...args),
    notice: (...args) => notice(...args),
  });
  const {
    content: rankingContent, render: renderRanking, readCache: readRankingCache,
    saveCache: saveRankingCache, load: loadRanking, loadDetailVote, prefetch: prefetchRanking,
    open: openCatRanking, voteCat: voteRankingCat,
  } = Ranking;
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

  // 投稿与编辑在 cats-edit.js 里，依赖全部惰性注入（openCatSheet/btn 等在本文件后面才定义）。
  const Edit = window.CatsEdit.create({
    state, seed, device,
    service: (operation, payload) => service(operation, payload),
    redraw: () => render(),
    tabOf: () => tab,
    $: (...args) => $(...args), icon: (...args) => icon(...args),
    esc: (...args) => esc(...args),
    btn: (...args) => btn(...args),
    notice: (...args) => notice(...args),
    showSheetDialog: (...args) => showSheetDialog(...args),
    closeSheet: (...args) => closeSheet(...args),
    photo: (...args) => photo(...args),
    catHeading: (...args) => catHeading(...args),
    statusLabel: (...args) => statusLabel(...args),
    description: (...args) => description(...args),
    clearCatPageCache: (...args) => clearCatPageCache(...args),
    primeCatImages: (...args) => primeCatImages(...args),
    leaveList: (...args) => leaveList(...args),
    loadGallery: (...args) => loadGallery(...args),
    loadDetailVote: (...args) => loadDetailVote(...args),
    openReview: (...args) => openReview(...args),
    MAX_UPLOAD_BYTES, MAX_UPLOAD_DIMENSION,
  });
  const {
    openSheet: openCatSheet, formBusy, markedPhoto,
    identityPicker: catIdentityPicker, updateIdentityPicker: updateCatIdentityPicker,
    updateUploadChoices, previewUpload, jpegBytes, compressedPhoto: compressedCatPhoto,
    uploadPhoto, choiceGroup, choiceValue, adminStatusOptions, adminStatusChoices,
    editNote, saveAdminNote, openAdminStatus, saveAdminStatus, openAdminNewCat, createAdminCat,
    saveNote, openAppeal, submitAppeal, removeActivityTicket, cancelAppealTicket, cancelAppeal,
    openReviewAppealCancel, cancelReviewAppeal, minePage, cancelSubmission, loadMySubmissions,
    readActivity, recordActivity,
  } = Edit;

  // 公审在 cats-review.js 里；page 路由也一并搬过去了，这里做别名。
  const Review = window.CatsReview.create({
    state, seed,
    esc: (...args) => esc(...args),
    btn: (...args) => btn(...args),
    notice: (...args) => notice(...args),
    service: (operation, payload) => service(operation, payload),
    device,
    redraw: () => render(),
    tabOf: () => tab,
    $: (...args) => $(...args),
    statusLabel: (...args) => statusLabel(...args),
    photoButton: (...args) => photoButton(...args),
    markedPhoto: (...args) => markedPhoto(...args),
    swipeViewport: (...args) => swipeViewport(...args),
    animatePageEntry: (...args) => animatePageEntry(...args),
    selectReviewSwipe: (...args) => selectReviewSwipe(...args),
    queueSwipePreparation: (...args) => queueSwipePreparation(...args),
    loadCatalog: (force) => loadCatalog(force),
    observeGalleryEnd: (...args) => observeGalleryEnd(...args),
    aboutPage: (...args) => aboutPage(...args),
    minePage: (...args) => minePage(...args),
    listPage: (...args) => listPage(...args),
    detailPage: (...args) => detailPage(...args),
  });
  const {
    overview: reviewOverview, page, card: reviewCard,
    open: openReview, showTask: showReviewTask,
    swipePage: reviewSwipePage, commitSwipe: commitReviewSwipe, browse: browseReview,
    refreshReferences: refreshReviewReferences, loadMoreReferences: loadMoreReviewReferences,
    loadNextTask: loadNextReviewTask, warmNeighbor: warmReviewNeighbor, fetchNeighbor: fetchReviewNeighbor,
    vote,
    reference: reviewReference, references: reviewReferences,
    referenceOffset: reviewReferenceOffset, hasMoreReferences: hasMoreReviewReferences,
    referenceRail: reviewReferenceRail,
  } = Review;
  const reviewKinds = Review.kinds;

  // 大图查看器 / 封面编辑器 / 照片身份在 cats-viewer.js 里。
  const Viewer = window.CatsViewer.create({
    state, seed, device,
    esc: (...args) => esc(...args),
    btn: (...args) => btn(...args),
    notice: (...args) => notice(...args),
    $: (...args) => $(...args),
    openCatSheet: (...args) => openCatSheet(...args),
    formBusy: (...args) => formBusy(...args),
    closeSheet: (...args) => closeSheet(...args),
    showSheetDialog: (...args) => showSheetDialog(...args),
    redraw: () => render(),
    tabOf: () => tab,
    service: (operation, payload) => service(operation, payload),
    loadCatalog: (force) => loadCatalog(force),
    loadGallery: (...args) => loadGallery(...args),
    clearCatPageCache: (...args) => clearCatPageCache(...args),
    deletePreviewCache: (...args) => deletePreviewCache(...args),
    writeGalleryCache: (...args) => writeGalleryCache(...args),
    markedPhoto: (...args) => markedPhoto(...args),
    catIdentityPicker: (...args) => catIdentityPicker(...args),
    updateCatIdentityPicker: (...args) => updateCatIdentityPicker(...args),
    hasMoreReviewReferences: (...args) => hasMoreReviewReferences(...args),
    reviewReferences: (...args) => reviewReferences(...args),
    loadMoreReviewReferences: (...args) => loadMoreReviewReferences(...args),
  });
  const {
    show: showViewer, hideMenu: hideViewerMenu, open: openViewer, offset: viewerOffset,
    openCoverEditor, loadCoverEditor, initCoverEditor, saveCoverEditor,
    openIdentities: openPhotoIdentities, suggestIdentity: suggestPhotoIdentity,
    editIdentities: editPhotoIdentities, renderIdentityChoices: renderPhotoIdentityChoices,
    saveIdentities: savePhotoIdentities, deletePhoto: deleteViewerPhoto,
    decode: decodePhoto, loadPreview: loadPreviewViewer,
    preloadNeighbors: preloadViewerNeighbors, loadPreviewItem,
    savePhoto: saveViewerPhoto, loadFull: loadFullViewer,
    updateLikeButton: updateViewerLikeButton, toggleLike: toggleViewerLike,
    updateOriginalButton: updateViewerOriginalButton, syncGallery: syncViewerGallery,
    hasMore: viewerHasMore, moreError: viewerMoreError, updatePage: updateViewerPage,
    loadMore: loadMoreViewer, updatePageMore: updateViewerPageMoreButton,
    settle: settleViewer, step: stepViewer, transform: transformViewer,
    bindGestures: bindViewerGestures,
  } = Viewer;

  // 目录同步与关注/已读在 cats-catalog.js 里。
  const Catalog = window.CatsCatalog.create({
    state, seed, device,
    service: (operation, payload) => service(operation, payload),
    redraw: () => render(),
    tabOf: () => tab,
    $: (...args) => $(...args),
    notice: (...args) => notice(...args),
    formBusy: (...args) => formBusy(...args),
    closeSheet: (...args) => closeSheet(...args),
    galleryDb, clearPreviewCache, readCatalogCache, writeCatalogCache,
    catPageCache, failedCovers, CODE_KEY, LEGACY_TOKEN_KEY,
  });
  const {
    applyCatalog, pruneSeedToServer, catalogIds,
    register: registerDevice, load: loadCatalog, refresh: refreshCatalog,
    clearCache: clearCatCache,
    loadFollows, saveFollows, loadSeen, saveSeen, isFollowed, newPhotoCount,
    markSeen: markGallerySeen, clearPageCache: clearCatPageCache,
    catLocal, cacheCovers, catCover, primeImages: primeCatImages,
  } = Catalog;
  state.followed = loadFollows();
  state.seen = loadSeen();

  // 详情页与相册在 cats-detail.js 里。
  const Detail = window.CatsDetail.create({
    state, seed, device,
    esc: (...args) => esc(...args),
    btn: (...args) => btn(...args),
    icon: (...args) => icon(...args),
    $: (...args) => $(...args),
    tabOf: () => tab,
    service: (operation, payload) => service(operation, payload),
    catCover: (...args) => catCover(...args),
    listPage: (...args) => listPage(...args),
    isFollowed: (...args) => isFollowed(...args),
    markGallerySeen: (...args) => markGallerySeen(...args),
    readGalleryCache: (...args) => readGalleryCache(...args),
    writeGalleryCache: (...args) => writeGalleryCache(...args),
    decodePhoto: (...args) => decodePhoto(...args),
  });
  const {
    catHeading, photoButton, description, statusLabel: detailStatusLabel,
    cover: detailCover, placeholders: galleryPlaceholders, photos: detailPhotos,
    photoLabel: galleryPhotoLabel, likeBadge: syncLikeBadge,
    panelHidden: galleryPanelHidden, progress: galleryProgress, status: galleryStatus,
    observeEnd: observeGalleryEnd, note: detailNote, photoCount: detailPhotoCount,
    voteButton: detailVoteButton, page: detailPage, updateGallery: updateDetailGallery,
    loadGallery, prefetchGallery: prefetchCatGallery, fetchGallery,
  } = Detail;

  function service(operation, payload) {
    return new Promise((resolve, reject) => {
      if (typeof window.campusServiceCall !== "function") {
        reject(new Error("当前版本不支持服务请求"));
        return;
      }
      window.campusServiceCall(operation, payload).then(resolve, reject);
    });
  }

  let registered = false;
  const GALLERY_FIRST_PAGE_SIZE = 6;
  const GALLERY_PAGE_SIZE = 12;

  // 服务器是猫名单的唯一来源：内置 seed 只提供海报和别名，服务器没有的猫就不显示。
  let galleryConnection;
  let previewConnection;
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

  const galleryObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    const button = entries[0]?.target;
    if (entries[0]?.isIntersecting && button.isConnected && tab === "cats" && state.mode === "detail") {
      galleryObserver.unobserve(button);
      loadGallery(state.open, "more");
    }
  }, {rootMargin: "0px 0px 160px"}) : null;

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

  function leaveList(mode, action) {
    state.listTop = window.scrollY;
    state.listFocus = action;
    state.mode = mode;
    render();
    window.scrollTo(0, 0);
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



  // 事件分派在 cats-actions.js 里。所有依赖走惰性包装，避免 TDZ。
  const Actions = window.CatsActions.create({
    state, seed, device, reviewKinds,
    redraw: () => render(),
    setTab: (value) => { tab = value; },
    $: (...args) => $(...args),
    back: (...args) => back(...args),
    browseReview: (...args) => browseReview(...args),
    btn: (...args) => btn(...args),
    cancelAppeal: (...args) => cancelAppeal(...args),
    cancelAppealTicket: (...args) => cancelAppealTicket(...args),
    cancelReviewAppeal: (...args) => cancelReviewAppeal(...args),
    cancelSubmission: (...args) => cancelSubmission(...args),
    clearCatCache: (...args) => clearCatCache(...args),
    clearCatPageCache: (...args) => clearCatPageCache(...args),
    closeSheet: (...args) => closeSheet(...args),
    copyDeviceCode: (...args) => copyDeviceCode(...args),
    createAdminCat: (...args) => createAdminCat(...args),
    deleteViewerPhoto: (...args) => deleteViewerPhoto(...args),
    editNote: (...args) => editNote(...args),
    editPhotoIdentities: (...args) => editPhotoIdentities(...args),
    esc: (...args) => esc(...args),
    formBusy: (...args) => formBusy(...args),
    hideViewerMenu: (...args) => hideViewerMenu(...args),
    isFollowed: (...args) => isFollowed(...args),
    leaveList: (...args) => leaveList(...args),
    loadCoverEditor: (...args) => loadCoverEditor(...args),
    loadDetailVote: (...args) => loadDetailVote(...args),
    loadFullViewer: (...args) => loadFullViewer(...args),
    loadGallery: (...args) => loadGallery(...args),
    loadMoreReviewReferences: (...args) => loadMoreReviewReferences(...args),
    loadMoreViewer: (...args) => loadMoreViewer(...args),
    loadMySubmissions: (...args) => loadMySubmissions(...args),
    loadRanking: (...args) => loadRanking(...args),
    markedPhoto: (...args) => markedPhoto(...args),
    openAdminNewCat: (...args) => openAdminNewCat(...args),
    openAdminStatus: (...args) => openAdminStatus(...args),
    openAppeal: (...args) => openAppeal(...args),
    openCatRanking: (...args) => openCatRanking(...args),
    openCatSheet: (...args) => openCatSheet(...args),
    openCoverEditor: (...args) => openCoverEditor(...args),
    openPhotoIdentities: (...args) => openPhotoIdentities(...args),
    openReview: (...args) => openReview(...args),
    openReviewAppealCancel: (...args) => openReviewAppealCancel(...args),
    openViewer: (...args) => openViewer(...args),
    renderPhotoIdentityChoices: (...args) => renderPhotoIdentityChoices(...args),
    reviewReference: (...args) => reviewReference(...args),
    reviewReferences: (...args) => reviewReferences(...args),
    saveAdminNote: (...args) => saveAdminNote(...args),
    saveAdminStatus: (...args) => saveAdminStatus(...args),
    saveCoverEditor: (...args) => saveCoverEditor(...args),
    saveFollows: (...args) => saveFollows(...args),
    saveNote: (...args) => saveNote(...args),
    savePhotoIdentities: (...args) => savePhotoIdentities(...args),
    saveViewerPhoto: (...args) => saveViewerPhoto(...args),
    selectSwipeFilter: (...args) => selectSwipeFilter(...args),
    setCatFilter: (...args) => setCatFilter(...args),
    stepViewer: (...args) => stepViewer(...args),
    submitAppeal: (...args) => submitAppeal(...args),
    suggestPhotoIdentity: (...args) => suggestPhotoIdentity(...args),
    toggleViewerLike: (...args) => toggleViewerLike(...args),
    transformViewer: (...args) => transformViewer(...args),
    updateCatIdentityPicker: (...args) => updateCatIdentityPicker(...args),
    updateSearch: (...args) => updateSearch(...args),
    updateUploadChoices: (...args) => updateUploadChoices(...args),
    uploadPhoto: (...args) => uploadPhoto(...args),
    viewerMoreError: (...args) => viewerMoreError(...args),
    vote: (...args) => vote(...args),
    voteRankingCat: (...args) => voteRankingCat(...args),
  });
  const action = Actions.action;
  window.catsPage = page;
  window.cats = { page, action, back, reviewSwipePage, commitReviewSwipe };
})();
