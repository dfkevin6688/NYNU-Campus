"use strict";
/**
 * 猫咪大图查看器：翻页、点赞、原图、封面编辑器、照片身份编辑。
 * 依赖通过 create(env) 注入。
 *
 * 需要的 env 键：
 *   state                     共享状态（viewer / gallery / galleryTotal / galleryNext /
 *                             galleryBusy / galleryError / coverEditor / open / mode /
 *                             catalogAt / catalogBusy / cacheGeneration / savingPhoto）
 *   seed                      猫咪档案数组（window.CATS_SEED），按 id 找猫、筛可认领的猫
 *   device                    设备/身份对象，读取 role、token
 *   $                         id → 元素（cats.js 里来自 app.js 的全局 $）
 *   esc                       (value) => string  HTML 转义
 *   btn                       (label, action, cl) => string  按钮 HTML（ui-kit.js）
 *   notice                    (message) => void  顶部提示
 *   openCatSheet              (title, body, actions, className) 底部弹层
 *   formBusy                  (form, busy, message) 弹层忙碌态/提示
 *   closeSheet                () => void  关闭当前底部弹层
 *   showSheetDialog           (dialog, view) 打开 dialog 并切换视图
 *   redraw                    () => void  代替 cats.js 的 render()
 *   tabOf                     () => string  代替 cats.js 的 tab 变量
 *   service                   (operation, payload) => Promise  调原生服务
 *   loadCatalog               (force) => void  刷新档案目录
 *   loadGallery               (catId, mode) => void|Promise  拉取/刷新相册
 *   clearCatPageCache         () => void  清空猫咪页面 HTML 缓存
 *   deletePreviewCache        (photoId) => Promise  删除本地预览缓存
 *   writeGalleryCache         (catId) => Promise  写入相册缓存
 *   markedPhoto               (url, identities) => string  带身份标记的照片 HTML
 *   catIdentityPicker         (cats, action) => string  猫咪多选器 HTML
 *   updateCatIdentityPicker   (form, selected) => void  同步多选器勾选态
 *   hasMoreReviewReferences   (task) => boolean  公审参考照是否还有更多
 *   reviewReferences          (task) => array    公审参考照列表
 *   loadMoreReviewReferences  (task) => Promise  追加公审参考照
 *
 * 仍然直接使用的外部绑定（与 cats.js 一致，不由 env 注入）：
 *   swipeMotion（gestures.js 顶层 const）、document、window、Image、queueMicrotask、Map/Set/Math。
 */
window.CatsViewer = (function () {
  function create(env) {
    const {state} = env;
    // 以下 33 个函数逐字复制自 cats.js 1865–2670，仅把跨作用域标识符改成注入的 env 键。
  function showViewer() {
    const view = state.viewer;
    view.scale = 1;
    view.x = view.y = 0;
    env.$("sheet").innerHTML = `<div class="cat-viewer">
      <div class="cat-viewer-bar">
        <button type="button" data-act="close" aria-label="关闭照片">×</button>
        <div class="cat-viewer-heading"><strong></strong><span aria-live="polite"></span></div>
        <button type="button" class="cat-viewer-menu-btn" data-act="cat-view-menu" aria-label="更多照片操作">⋯</button>
      </div>
      <div class="cat-viewer-menu" hidden>
        <button type="button" data-act="cat-view-save">保存原图</button>
        ${view.allowAppeal ? `<button type="button" data-act="cat-view-identities" hidden>帮忙认猫</button>
          <button type="button" data-act="cat-view-appeal">照片有误</button>` : ""}
        ${env.device.role === "admin" && view.catId ? `<div class="cat-viewer-admin" role="group" aria-label="管理照片">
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
    env.showSheetDialog(env.$("dialog"), "cat-viewer");
    view.track = env.$("sheet").querySelector(".cat-viewer-track");
    view.slides = new Map();
    updateViewerPage(view);
    bindViewerGestures(view);
  }

  function hideViewerMenu() {
    const menu = env.$("sheet").querySelector(".cat-viewer-menu");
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
      if (!image.isConnected || !env.$("dialog").open || state.viewer?.scale !== 1 ||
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
    const cat = env.seed.find((value) => value.id === view?.catId);
    if (!item?.id || !cat || env.device.role !== "admin") return;
    env.openCatSheet("设置" + cat.name + "的封面",
      `<div class="cat-cover-editor"><div class="cat-cover-stage" hidden>
        <div class="cat-cover-frame"><img id="cover-image" alt="封面裁剪预览">
        <div id="cover-box" class="cat-cover-box" role="slider" tabindex="0" aria-label="封面裁剪框大小">
          <span class="cat-cover-resize" aria-hidden="true"></span>
        </div></div>
      </div><p class="cat-muted">拖动方框移动，双指捏合或拖右下角调整大小。</p></div>`,
      env.btn("保存封面", "cat-save-cover", "cat-action"));
    const form = env.$("sheet").querySelector(".cat-sheet");
    state.coverEditor = {cat, item, form, ready:false, busy:false};
    void loadCoverEditor();
  }

  async function loadCoverEditor() {
    const editor = state.coverEditor;
    if (!editor || editor.busy || env.device.role !== "admin") return;
    const {item, form} = editor;
    const img = form.querySelector("#cover-image");
    const button = form.querySelector(".cat-sheet-actions button");
    editor.busy = true;
    env.formBusy(form, true, "正在加载裁剪图片…");
    try {
      // The existing native service requests return image bytes without a cross-origin WebView fetch.
      const payload = {token: env.device.token, photo_id: item.id};
      let source = item.full;
      if (!source) {
        source = await env.service("catPreview", payload).then(reply => reply?.image, () => null);
        if (!source) source = (await env.service("catPhoto", payload))?.image;
      }
      if (!/^data:image\/(?:jpeg|webp|png);base64,/i.test(source || "")) throw new Error("cover image");
      if (!form.isConnected || !env.$("dialog").open || state.coverEditor !== editor) return;
      img.src = source;
      await img.decode();
      if (!form.isConnected || !env.$("dialog").open || state.coverEditor !== editor) return;
      form.querySelector(".cat-cover-stage").hidden = false;
      initCoverEditor(img, form.querySelector("#cover-box"));
      editor.ready = true;
      button.textContent = "保存封面";
      button.dataset.act = "cat-save-cover";
      env.formBusy(form, false);
    } catch {
      button.textContent = "重试加载";
      button.dataset.act = "cat-cover-retry";
      env.formBusy(form, false, "裁剪图片加载失败，请重试。");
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
    if (!editor?.ready || editor.busy || env.device.role !== "admin") return;
    const {cat, form} = editor;
    const img = form.querySelector("#cover-image");
    const box = form.querySelector("#cover-box");
    if (!img.clientWidth || !img.naturalWidth || !box.offsetWidth) {
      env.formBusy(form, false, "裁剪区域未准备好，请重新打开这张照片。");
      return;
    }
    editor.busy = true;
    env.formBusy(form, true, "正在裁剪…");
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
      env.formBusy(form, true, "正在保存封面…");
      const reply = await env.service("catCover", {token: env.device.token, cat_id: cat.id, image});
      if (reply?.cat_id !== cat.id || !reply.cover) throw new Error("服务器未确认保存，请重试。");
      cat.serverCover = reply.cover;
      env.clearCatPageCache();
      if (form.isConnected && env.$("dialog").open && state.coverEditor === editor) {
        env.formBusy(form, true, "封面已更新");
        env.closeSheet();
        env.notice("封面已更新");
      }
      state.catalogAt = 0;
      if (env.tabOf() === "cats") env.redraw();
      if (state.catalogBusy) await state.catalogBusy.done;
      env.loadCatalog(true);
    } catch (error) {
      env.formBusy(form, false, error?.name === "SecurityError"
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
    const options = env.seed.filter(cat => !excluded.has(cat.id) && !cat.id.startsWith("cat-multi"));
    env.openCatSheet("帮忙认猫",
      env.markedPhoto(item.preview || item.url, identities) +
      (names ? `<p>已确认 ${env.esc(names)}</p>` : "") +
      (options.length ? env.catIdentityPicker(options, "cat-suggest-pick-") : "<p>暂无其他猫咪可选。</p>"),
      options.length ? env.btn("提交公审", "cat-suggest-identity", "cat-action") : env.btn("关闭", "close", "cat-action"),
      "cat-upload-sheet");
    env.$("sheet").querySelector(".cat-sheet").photoIdentity = {photoId: item.id, catId: ""};
  }

  async function suggestPhotoIdentity() {
    const form = env.$("sheet").querySelector(".cat-sheet");
    if (!form?.photoIdentity || form.getAttribute("aria-busy") === "true") return;
    const {catId, photoId} = form.photoIdentity;
    if (!catId) { env.formBusy(form, false, "请先选择猫咪。"); return; }
    env.formBusy(form, true, "正在提交…");
    try {
      await env.service("catTag", {token: env.device.token, photo_id: photoId, cat_id: catId});
      if (form.isConnected) {
        env.openCatSheet("已提交公审", "<p>确认身份后，这张照片会出现在这只猫的相册里。</p>",
          env.btn("完成", "close", "cat-action"));
      }
    } catch (error) {
      env.formBusy(form, false, error?.message || "提交失败，请重试。");
    }
  }

  async function editPhotoIdentities(item = state.viewer?.items[state.viewer.index]) {
    if (!item?.id || env.device.role !== "admin") return;
    env.openCatSheet("编辑猫咪关联", "<p>正在读取照片关联…</p>", "", "cat-upload-sheet cat-admin-identity-sheet");
    const loading = env.$("sheet").querySelector(".cat-admin-identity-sheet");
    try {
      const reply = await env.service("catManageIdentities", {token: env.device.token, photo_id: item.id});
      if (!loading.isConnected || !env.$("dialog").open) return;
      if (!Array.isArray(reply?.cat_ids) || !reply.version) throw new Error("photo identities");
      const selected = new Set(reply.cat_ids);
      const cats = env.seed.filter(cat => !cat.id.startsWith("cat-multi"));
      const ordered = [...cats.filter(cat => selected.has(cat.id)), ...cats.filter(cat => !selected.has(cat.id))];
      env.openCatSheet("编辑猫咪关联", `<img class="cat-upload-preview" src="${env.esc(item.preview || item.url)}" alt="所选照片">
          <div class="cat-upload-picker-heading"><p>选择照片中的猫咪</p><span class="cat-upload-count"></span></div>
          ${env.catIdentityPicker(ordered, "cat-admin-identity-pick-")}
          <button type="button" class="cat-upload-unknown" data-act="cat-admin-identity-unknown" aria-pressed="${!!reply.unknown_cats}">
            <span aria-hidden="true" class="cat-upload-unknown-check"></span>还有猫咪待确认
          </button>`,
        env.btn("保存关联", "cat-admin-identity-save", "cat-action"), "cat-upload-sheet cat-admin-identity-sheet");
      const form = env.$("sheet").querySelector(".cat-admin-identity-sheet");
      form.adminIdentity = {item, selected, version: reply.version, unknown: !!reply.unknown_cats};
      renderPhotoIdentityChoices(form);
    } catch {
      if (loading.isConnected && env.$("dialog").open) env.openCatSheet("编辑猫咪关联", "<p>暂时无法读取照片关联。</p>",
        env.btn("重试", "cat-view-edit-identities", "cat-action"), "cat-admin-identity-sheet");
    }
  }

  function renderPhotoIdentityChoices(form) {
    const {selected, unknown} = form.adminIdentity;
    env.updateCatIdentityPicker(form, [...selected]);
    form.querySelector(".cat-upload-count").textContent = `已选 ${selected.size} 只`;
    form.querySelector('[data-act="cat-admin-identity-unknown"]').setAttribute("aria-pressed", String(unknown));
  }

  async function savePhotoIdentities(form) {
    const {item, selected, unknown, version} = form.adminIdentity;
    if (!selected.size) { env.formBusy(form, false, "请至少选择一只猫。"); return; }
    env.formBusy(form, true, "正在保存关联…");
    try {
      const reply = await env.service("catManageIdentities", {token: env.device.token, photo_id: item.id,
        cat_ids: [...selected], unknown_cats: unknown, version});
      if (reply?.conflict) {
        if (form.isConnected) {
          // Refresh from the server before applying a change made against old memberships.
          await editPhotoIdentities(item);
          env.notice("关联有更新，已重新读取");
        }
        return;
      }
      if (!Array.isArray(reply?.cat_ids)) throw new Error("保存失败，请重试。");
      if (form.isConnected) env.closeSheet();
      env.notice("照片关联已更新");
      await env.loadCatalog(true);
      if (state.open) env.loadGallery(state.open, "refresh");
    } catch (error) {
      env.formBusy(form, false, error?.message || "保存失败，请重试。");
    }
  }

  async function deleteViewerPhoto(detach = false) {
    const view = state.viewer;
    if (!view || env.device.role !== "admin") return;
    const item = view.items[view.index];
    const catId = state.open;
    if (!item?.id || !catId) return;
    const question = detach ? "从当前猫咪的相册移除这张照片？"
      : "删除整张照片？这也会从其他猫咪的相册中移除，并删除原图和各尺寸版本。";
    if (!window.confirm(question)) return;
    const generation = state.cacheGeneration;
    try {
      const reply = await env.service("catDelete", {token: env.device.token, photo_id: item.id,
        ...(detach ? {cat_id: catId} : {})});
      if (!(detach ? reply?.removed : reply?.deleted)) throw new Error("删除失败");
      if (generation !== state.cacheGeneration) {
        env.notice("照片已删除");
        return;
      }
      state.gallery[catId] = (state.gallery[catId] || []).filter((photo) => photo.id !== item.id);
      state.galleryTotal[catId] = Math.max(0, (state.galleryTotal[catId] || 1) - 1);
      const cat = env.seed.find((value) => value.id === catId);
      if (cat?.serverPhotoCount) cat.serverPhotoCount = Math.max(0, cat.serverPhotoCount - 1);
      delete state.galleryBusy[catId];
      state.galleryNext[catId] = undefined;
      if (!detach) await env.deletePreviewCache(item.id);
      await env.writeGalleryCache(catId);
      env.loadCatalog(true);
      env.closeSheet();
      env.notice(detach ? "已从当前相册移除" : "照片已删除");
      if (env.tabOf() === "cats" && state.mode === "detail" && state.open === catId) env.redraw();
      env.loadGallery(catId, "refresh");
    } catch (error) {
      env.notice(error?.message || "删除失败，请稍后重试");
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
      env.notice("当前安装包不支持保存原图");
      return;
    }
    state.savingPhoto = true;
    const button = env.$("sheet").querySelector('[data-act="cat-view-save"]');
    const label = button?.textContent;
    if (button) { button.disabled = true; button.textContent = "正在保存…"; }
    try {
      let image = item.full;
      if (!image) {
        const reply = await env.service("catPhoto", { token: env.device.token, photo_id: item.id });
        image = reply?.image;
      }
      if (!image) throw new Error("原图读取失败");
      item.full = image;
      if (state.viewer === view && view.items[view.index] === item) {
        const imageEl = view.slides.get(index);
        if (imageEl?.isConnected) imageEl.src = image;
        updateViewerOriginalButton(view);
      }
      const cat = env.seed.find((value) => value.id === state.open);
      const name = (cat?.name || "猫咪") + "-" + item.id.slice(0, 8) + ".jpg";
      const ok = window.CampusAccount.savePhoto(image, name);
      env.notice(ok ? "原图已保存到手机相册" : "保存失败，请检查存储空间");
    } catch {
      env.notice("原图保存失败，请稍后重试");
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
      const reply = await env.service("catPhoto", { token: env.device.token, photo_id: item.id });
      if (!reply?.image || !view.track.isConnected || state.viewer !== view) return;
      await decodePhoto(reply.image);
      const image = view.slides.get(index);
      if (image?.isConnected && state.viewer === view && view.items[index] === item) {
        item.full = reply.image;
        image.src = reply.image;
      }
    } catch {
      if (state.viewer === view) env.notice("原图加载失败，请稍后重试");
    } finally {
      view.originalLoading = false;
      if (state.viewer === view) updateViewerOriginalButton(view);
    }
  }

  function updateViewerLikeButton(view) {
    const button = env.$("sheet").querySelector('[data-act="cat-view-like"]');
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
      const reply = await env.service("catLike", { token: env.device.token, photo_id: item.id });
      item.likes = Number(reply?.likes) || 0;
      item.liked = !!reply?.liked;
      if (view.catId) {
        const cached = state.gallery[view.catId]?.find((photo) => photo.id === item.id);
        if (cached) { cached.likes = item.likes; cached.liked = item.liked; }
        env.writeGalleryCache(view.catId);
      }
    } catch {
      item.liked = previousLiked;
      item.likes = previousLikes;
      env.notice("点赞失败，请稍后重试");
    } finally {
      view.likeBusy = false;
      if (state.viewer === view) updateViewerLikeButton(view);
    }
  }

  function updateViewerOriginalButton(view) {
    const button = env.$("sheet").querySelector('[data-act="cat-view-original"]');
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
      env.closeSheet();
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
    return view.referenceTask ? env.hasMoreReviewReferences(view.referenceTask)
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
    const bar = env.$("sheet").querySelector(".cat-viewer-bar");
    const current = view.items[view.index];
    bar.querySelector("strong").textContent = current.caption?.startsWith("拍摄区域：")
      ? view.title + " · " + current.caption.replace("拍摄区域：", "")
      : current.label || view.title;
    const management = env.$("sheet").querySelector(".cat-viewer-admin");
    if (management) management.hidden = !current.id;
    const identityButton = env.$("sheet").querySelector('[data-act="cat-view-identities"]');
    if (identityButton) identityButton.hidden = !current.id;
    updateViewerOriginalButton(view);
    loadPreviewViewer(view);
    updateViewerLikeButton(view);
    const coverCount = view.cover ? 1 : 0;
    const total = Math.max(view.referenceTask?.reference_total ?? state.galleryTotal[view.catId] ?? 0, view.items.length - coverCount);
    const label = (current.identities?.length > 1 || current.unknownCats) ? " · 合照" : "";
    bar.querySelector("span").textContent = view.index < coverCount ? "封面" : `${view.index + 1 - coverCount} / ${total}${label}`;
    const more = env.$("sheet").querySelector('[data-act="cat-view-more"]');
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
        await env.loadMoreReviewReferences(view.referenceTask);
        const references = env.reviewReferences(view.referenceTask);
        for (const reference of references.slice(view.items.length)) {
          view.items.push({url: reference.thumb, label: "档案参考照"});
        }
      } else {
        await env.loadGallery(catId, retry ? error : "more");
      }
    } finally {
      view.moreLoading = false;
      if (state.viewer === view && view.track.isConnected && !view.motion && !view.gestureActive) updateViewerPage(view);
    }
  }

  function updateViewerPageMoreButton(view) {
    const more = env.$("sheet").querySelector('[data-act="cat-view-more"]');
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
    const zoom = env.$("sheet").querySelector('[data-act="cat-view-zoom"]');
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
      if (gesture.axis === "y" && dy > 75) { env.closeSheet(); return; }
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

    return {
      show: showViewer,
      hideMenu: hideViewerMenu,
      open: openViewer,
      offset: viewerOffset,
      openCoverEditor,
      loadCoverEditor,
      initCoverEditor,
      saveCoverEditor,
      openIdentities: openPhotoIdentities,
      suggestIdentity: suggestPhotoIdentity,
      editIdentities: editPhotoIdentities,
      renderIdentityChoices: renderPhotoIdentityChoices,
      saveIdentities: savePhotoIdentities,
      deletePhoto: deleteViewerPhoto,
      decode: decodePhoto,
      loadPreview: loadPreviewViewer,
      preloadNeighbors: preloadViewerNeighbors,
      loadPreviewItem,
      savePhoto: saveViewerPhoto,
      loadFull: loadFullViewer,
      updateLikeButton: updateViewerLikeButton,
      toggleLike: toggleViewerLike,
      updateOriginalButton: updateViewerOriginalButton,
      syncGallery: syncViewerGallery,
      hasMore: viewerHasMore,
      moreError: viewerMoreError,
      updatePage: updateViewerPage,
      loadMore: loadMoreViewer,
      updatePageMore: updateViewerPageMoreButton,
      settle: settleViewer,
      step: stepViewer,
      transform: transformViewer,
      bindGestures: bindViewerGestures,
    };
  }

  return {create};
})();
