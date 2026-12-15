"use strict";
/**
 * 猫咪 tab 的事件分派：data-act 名称 → 具体动作。
 * 从 cats.js 的 action(name) 逐字搬出，跨模块依赖全部通过 create(env) 注入。
 * 需要的 env 键（字母序，共 70 个，均为 cats.js 模块作用域里现有的实现）：
 *   $, back, browseReview, btn, cancelAppeal
 *   cancelAppealTicket, cancelReviewAppeal, cancelSubmission, clearCatCache, clearCatPageCache
 *   closeSheet, copyDeviceCode, createAdminCat, deleteViewerPhoto, device
 *   editNote, editPhotoIdentities, esc, formBusy, hideViewerMenu
 *   isFollowed, leaveList, loadCoverEditor, loadDetailVote, loadFullViewer
 *   loadGallery, loadMoreReviewReferences, loadMoreViewer, loadMySubmissions, loadRanking
 *   markedPhoto, openAdminNewCat, openAdminStatus, openAppeal, openCatRanking
 *   openCatSheet, openCoverEditor, openPhotoIdentities, openReview, openReviewAppealCancel
 *   openViewer, redraw, renderPhotoIdentityChoices, reviewKinds, reviewReference
 *   reviewReferences, saveAdminNote, saveAdminStatus, saveCoverEditor, saveFollows
 *   saveNote, savePhotoIdentities, saveViewerPhoto, seed, selectSwipeFilter
 *   setCatFilter, setTab, state, stepViewer, submitAppeal
 *   suggestPhotoIdentity, toggleViewerLike, transformViewer, updateCatIdentityPicker, updateSearch
 *   updateUploadChoices, uploadPhoto, viewerMoreError, vote, voteRankingCat
 *
 * 约定：原 render() → env.redraw()；原 tab = "cats" → env.setTab("cats")
 *      （action 只写 tab、不读 tab，所以不需要 tabOf）。
 * document / window / localStorage / setTimeout / queueMicrotask 保持原样，不经 env。
 */
window.CatsActions = (function () {
  function create(env) {
  function action(name) {
    if (name === "cat-browse") {
      env.setTab("cats");
      env.redraw();
      window.scrollTo(0, 0);
      return;
    }
    if (name === "cat-env.back" || name === "cat-review-env.back") { env.back(); return; }
    if (name === "cat-clear") {
      const input = document.getElementById("cat-search");
      if (input) input.value = "";
      env.updateSearch("");
      return;
    }
    if (name === "cat-more") {
      env.openCatSheet("咪咪", "", env.btn("我的投稿", "cat-mine", "cat-action ghost") +
        env.btn("关于与隐私", "cat-about", "cat-action ghost") +
        env.btn("清除咪咪缓存", "cat-clear-cache", "cat-action ghost") +
        (env.device.role === "admin" ? `<div class="cat-sheet-admin" role="group" aria-label="管理档案">
          ${env.btn("新增小猫", "cat-admin-new", "cat-action ghost")}</div>` : ""));
      return;
    }
    if (name === "cat-clear-cache") { env.clearCatCache(); return; }
    if (name === "cat-mine" || name === "cat-about") {
      env.closeSheet();
      env.leaveList(name === "cat-mine" ? "mine" : "about", "cat-more");
      if (name === "cat-mine") void env.loadMySubmissions();
      return;
    }
    if (name === "cat-env.device") {
      env.openCatSheet("设备码", '<p>投稿、纠错时用于识别这台设备。</p><p class="cat-env.device-code">' +
        env.esc(env.device.code) + '</p>', env.btn("复制设备码", "cat-copy-code", "cat-action"));
      return;
    }
    if (name === "cat-copy-code") { env.copyDeviceCode(); return; }
    if (name === "cat-ranking") { env.openCatRanking(); return; }
    if (name === "cat-ranking-refresh") { env.loadRanking(true); return; }
    if (name.startsWith("cat-rank-vote-")) {
      env.voteRankingCat(name.slice("cat-rank-vote-".length));
      return;
    }
    if (name.startsWith("cat-rank-cancel-")) {
      env.voteRankingCat(name.slice("cat-rank-cancel-".length), true);
      return;
    }
    if (name.startsWith("cat-cancel-activity-appeal-")) {
      const ticket = name.slice("cat-cancel-activity-appeal-".length);
      env.openCatSheet("撤销这条纠错",
        "<p>撤销后，这条纠错会从公审队列移除，其他审核者不会再看到。</p>",
        env.btn("保留", "close", "cat-action ghost") +
        env.btn("确认撤销", "cat-confirm-activity-appeal-" + ticket, "cat-action"));
      return;
    }
    if (name.startsWith("cat-confirm-activity-appeal-")) {
      env.cancelAppealTicket(name.slice("cat-confirm-activity-appeal-".length));
      return;
    }
    if (name.startsWith("cat-cancel-submission-")) {
      const photoId = name.slice("cat-cancel-submission-".length);
      env.openCatSheet("撤销投稿",
        '<p>撤销后这张照片会从公审队列移除，不能再恢复。</p>',
        env.btn("保留", "close", "cat-action ghost") +
        env.btn("确认撤销", "cat-confirm-submission-" + photoId, "cat-action"));
      return;
    }
    if (name.startsWith("cat-confirm-submission-")) {
      env.cancelSubmission(name.slice("cat-confirm-submission-".length));
      return;
    }
    if (name === "cat-review") {
      env.state.listTop = window.scrollY;
      env.state.listFocus = name;
      window.scrollTo(0, 0);
      env.openReview("");
      return;
    }
    if (name.startsWith("cat-queue-")) {
      const kind = name.slice("cat-queue-".length);
      if (Object.keys(env.reviewKinds).includes(kind)) env.openReview(kind);
      return;
    }
    if (name === "cat-review-retry") { env.openReview(); return; }
    if (name === "cat-review-help") {
      env.openCatSheet("公审说明",
        `<div class="cat-review-guide">
          <section><h3>照片认猫</h3><p>判断照片中是否有这只猫。累计至少 5 票，其中 4 票同意或否定时得出结果。</p></section>
          <section><h3>介绍修改</h3><p>比较原介绍和修改建议。累计至少 3 票，其中 2 票同意或否定时得出结果。</p></section>
          <section><h3>信息纠错</h3><p>核对提交的理由。累计至少 5 票，其中 3 票同意或否定时得出结果。</p></section>
          <p class="cat-review-guide-tip">左右滑动浏览同类待审。滑过表示暂不表态，可以滑回去继续审核。自己提交的内容可以查看。</p>
        </div>`,
        env.btn("知道了", "close", "cat-action"), "cat-review-guide-sheet");
      return;
    }
    if (name === "cat-review-prev" || name === "cat-review-next") {
      env.browseReview(name === "cat-review-prev" ? -1 : 1); return;
    }
    if (name === "cat-review-more-references") { env.loadMoreReviewReferences(); return; }
    if (name === "cat-review-cancel-appeal") { env.openReviewAppealCancel(); return; }
    if (name === "cat-review-cancel-appeal-confirm") { env.cancelReviewAppeal(); return; }
    if (name === "cat-upload-single" || name === "cat-upload-multiple" ||
        name === "cat-upload-unknown" || name.startsWith("cat-upload-pick-")) {
      const upload = env.state.upload;
      const form = env.$("sheet").querySelector(".cat-upload-sheet");
      if (!upload || !form || env.state.uploadBusy) return;
      if (name === "cat-upload-single" || name === "cat-upload-multiple") {
        upload.mode = name === "cat-upload-single" ? "single" : "multiple";
      } else if (name === "cat-upload-unknown") {
        upload.unknownCats = !upload.unknownCats;
      } else {
        const id = name.slice("cat-upload-pick-".length);
        const index = upload.selected.indexOf(id);
        if (index >= 0) upload.selected.splice(index, 1);
        else if (upload.selected.length < 8) upload.selected.push(id);
        else { env.formBusy(form, false, "一张照片最多选 8 只猫。"); return; }
      }
      env.formBusy(form, false);
      env.updateUploadChoices(form, upload);
      return;
    }
    if (name === "cat-upload" || name === "cat-admin-upload") {
      const direct = name === "cat-admin-upload";
      const picker = env.$("cat-photo-input");
      if (picker && !env.state.uploadBusy && (!direct || env.device.role === "admin")) {
        picker.dataset.direct = String(direct);
        picker.click();
      }
      return;
    }
    if (name === "cat-repick") {
      if (!env.state.uploadBusy) env.$("cat-repick-input")?.click();
      return;
    }
    if (name === "cat-confirm-upload") { env.uploadPhoto(); return; }
    if (name === "cat-admin-menu") {
      const cat = env.seed.find((item) => item.id === env.state.open);
      if (!cat || env.device.role !== "admin") return;
      env.openCatSheet("管理" + cat.name, "",
        env.btn("修改状态", "cat-admin-status", "cat-action ghost") +
        env.btn("编辑介绍", "cat-admin-edit-note", "cat-action ghost") +
        env.btn("直接发布照片", "cat-admin-upload", "cat-action ghost"));
      return;
    }
    if (name === "cat-edit-note" || name === "cat-admin-edit-note") { env.editNote(name === "cat-admin-edit-note"); return; }
    if (name === "cat-admin-new") { env.openAdminNewCat(); return; }
    if (name === "cat-admin-create") { env.createAdminCat(); return; }
    if (name === "cat-admin-status") { env.openAdminStatus(); return; }
    if (name === "cat-admin-save-status") { env.saveAdminStatus(); return; }
    if (name === "cat-admin-save-note") { env.saveAdminNote(); return; }
    if (name === "cat-gallery-more" || name === "cat-gallery-retry") {
      const mode = name === "cat-gallery-more" ? "more" : env.state.galleryError[env.state.open];
      env.loadGallery(env.state.open, mode || "open");
      return;
    }
    if (name === "cat-save-note") { env.saveNote(); return; }
    if (name === "cat-appeal") { env.openAppeal(); return; }
    if (name === "cat-submit-appeal") { env.submitAppeal(); return; }
    if (name === "cat-cancel-appeal") { env.cancelAppeal(); return; }
    if (name === "cat-view-prev" || name === "cat-view-next") { env.hideViewerMenu(); env.stepViewer(name === "cat-view-prev" ? -1 : 1); return; }
    if (name === "cat-view-like") { env.toggleViewerLike(); return; }
    if (name === "cat-view-menu") {
      const menu = env.$("sheet").querySelector(".cat-viewer-menu");
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    if (name === "cat-view-save") { env.hideViewerMenu(); env.saveViewerPhoto(); return; }
    if (name === "cat-view-more") {
      const view = env.state.viewer;
      if (view) env.loadMoreViewer(view, !!env.viewerMoreError(view));
      return;
    }
    if (name === "cat-toggle-follow") {
      const cat = env.seed.find((item) => item.id === env.state.open);
      if (!cat) return;
      const followed = !env.isFollowed(cat);
      if (followed) env.state.followed.add(cat.id);
      else env.state.followed.delete(cat.id);
      env.saveFollows();
      env.clearCatPageCache();
      const button = env.$("main").querySelector('[data-act="cat-toggle-follow"]');
      button.classList.toggle("active", followed);
      button.setAttribute("aria-pressed", String(followed));
      button.setAttribute("aria-label", (followed ? "取消关注" : "关注") + cat.name);
      button.textContent = followed ? "★" : "☆";
      return;
    }
    if (name === "cat-view-original") { env.hideViewerMenu(); env.loadFullViewer(env.state.viewer); return; }
    if (name === "cat-view-save") { env.hideViewerMenu(); env.saveViewerPhoto(); return; }
    if (name === "cat-view-cover") { env.hideViewerMenu(); env.openCoverEditor(); return; }
    if (name === "cat-save-cover") { env.saveCoverEditor(); return; }
    if (name === "cat-cover-retry") { env.loadCoverEditor(); return; }
    if (name === "cat-view-edit-identities") { env.editPhotoIdentities(); return; }
    if (name === "cat-admin-identity-save" || name === "cat-admin-identity-unknown" ||
        name.startsWith("cat-admin-identity-pick-")) {
      const form = env.$("sheet").querySelector(".cat-admin-identity-sheet");
      if (!form?.adminIdentity || form.getAttribute("aria-busy") === "true" || env.device.role !== "admin") return;
      if (name === "cat-admin-identity-save") { env.savePhotoIdentities(form); return; }
      const {selected} = form.adminIdentity;
      if (name === "cat-admin-identity-unknown") {
        form.adminIdentity.unknown = !form.adminIdentity.unknown;
      } else {
        const id = name.slice("cat-admin-identity-pick-".length);
        if (selected.has(id)) selected.delete(id);
        else if (selected.size < 8) selected.add(id);
        else { env.formBusy(form, false, "一张照片最多选 8 只猫。"); return; }
      }
      env.formBusy(form, false);
      env.renderPhotoIdentityChoices(form);
      return;
    }
    if (name === "cat-view-identities") { env.openPhotoIdentities(); return; }
    if (name.startsWith("cat-suggest-pick-")) {
      const form = env.$("sheet").querySelector(".cat-upload-sheet");
      if (form?.photoIdentity && form.getAttribute("aria-busy") !== "true") {
        form.photoIdentity.catId = name.slice("cat-suggest-pick-".length);
        env.updateCatIdentityPicker(form, [form.photoIdentity.catId]);
      }
      return;
    }
    if (name === "cat-suggest-identity") { env.suggestPhotoIdentity(); return; }
    if (name === "cat-view-delete" || name === "cat-view-detach") {
      env.hideViewerMenu(); env.deleteViewerPhoto(name === "cat-view-detach"); return;
    }
    if (name === "cat-view-zoom") {
      if (!env.state.viewer?.motion && !env.state.viewer?.gestureActive) env.transformViewer(env.state.viewer?.scale > 1 ? 1 : 2);
      return;
    }
    if (name === "cat-view-appeal") { env.hideViewerMenu(); env.openAppeal(env.state.viewer?.items[env.state.viewer.index]); return; }
    if (name.startsWith("cat-review-reference-")) {
      const task = env.state.reviewTask;
      if (!task) return;
      const available = env.reviewReferences(task).map(item => ({url: item.thumb, label: "档案参考照"}));
      if (!available.length && !task.reference_total && env.reviewReference(task)) {
        available.push({url: env.reviewReference(task), label: "档案参考照"});
      }
      const index = Number(name.slice("cat-review-reference-".length));
      env.openViewer(available, index, task.cat_name, env.$("main").querySelector(`[data-act="${name}"]`),
        false, "", null, task);
      return;
    }
    if (name.startsWith("cat-review-photo-")) {
      const task = env.state.reviewTask;
      if (!task) return;
      if (task.mark) {
        env.openCatSheet("标记的猫咪", '<div class="cat-mark-detail">' +
          env.markedPhoto(task.thumb, [{...task.mark, name: task.cat_name}]) + '</div>',
          env.btn("返回审核", "close", "cat-action"));
        return;
      }
      const images = [{url: task.thumb, label: "待审照片"}, {url: env.reviewReference(task), label: "档案参考照"}];
      const selected = images[Number(name.slice("cat-review-photo-".length))];
      const available = images.filter((item) => item.url);
      env.openViewer(available, available.indexOf(selected), task.cat_name, env.$("main").querySelector(`[data-act="${name}"]`));
      return;
    }
    if (name.startsWith("cat-view-")) {
      const cat = env.seed.find((item) => item.id === env.state.open);
      if (!cat) return;
      const source = env.$("main").querySelector(`[data-act="${name}"]`);
      const gallery = env.state.gallery[cat.id] || [];
      if (name === "cat-view-cover-photo") {
        const url = source?.querySelector("img")?.getAttribute("src");
        if (!url) return;
        const index = gallery.findIndex((item) => item.url === url);
        if (index < 0) env.openViewer([{url}, ...gallery], 0, cat.name, source, true, cat.id, {url});
        else env.openViewer(gallery, index, cat.name, source, true, cat.id);
      } else {
        env.openViewer(gallery, Number(name.slice("cat-view-".length)), cat.name, source, true, cat.id);
      }
      return;
    }
    if (name === "cat-vote-yes") { env.vote("yes"); return; }
    if (name === "cat-vote-no") { env.vote("no"); return; }
    if (name.startsWith("cat-filter-")) {
      if (typeof env.selectSwipeFilter === "function" && env.selectSwipeFilter(name)) return;
      env.setCatFilter(name.slice("cat-filter-".length));
      env.redraw();
      return;
    }
    if (name.startsWith("cat-open-")) {
      const catId = name.slice("cat-open-".length);
      const source = env.$("main").querySelector(`[data-act="${name}"] .cat-thumb`);
      const sourceImage = source?.querySelector("img");
      const previewUrl = sourceImage?.currentSrc || sourceImage?.getAttribute("src") || "";
      const openDetail = () => {
        env.state.open = catId;
        env.state.detailPreview = previewUrl;
        env.state.noteStatus = "";
        env.state.uploadStatus = "";
        env.state.detailSeen = Object.hasOwn(env.state.seen, catId) ? env.state.seen[catId] : undefined;
        env.state.detailNewCount = 0;
        env.leaveList("detail", name);
        env.loadGallery(catId);
        env.loadDetailVote(catId);
      };
      if (typeof document.startViewTransition !== "function" || !source) {
        openDetail();
        return;
      }
      source.style.viewTransitionName = "cat-cover";
      const transition = document.startViewTransition(() => {
        openDetail();
        const target = env.$("main").querySelector('[data-act="cat-view-cover-photo"] img');
        if (target) target.style.viewTransitionName = "cat-cover";
      });
      transition.finished.finally(() => {
        source.style.viewTransitionName = "";
        const target = env.$("main").querySelector('[data-act="cat-view-cover-photo"] img');
        if (target) target.style.viewTransitionName = "";
      });
    }
  }
    return {action};
  }
  return {create};
})();