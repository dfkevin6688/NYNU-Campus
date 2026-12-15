"use strict";
/**
 * 猫咪公审：概览、分类队列、卡片、参考照、滑动表决、投票。
 * 依赖全部通过 create(env) 注入，模块本身不持有全局状态。
 *
 * 需要的 env 键（逐个列全，全部为 cats.js 内的原名，这里只改了取值方式）：
 *   state                  cats.js 里的 state 对象（读写 review* / voteBusy / mode / catalogCleared / catalogAt / gallery / open）
 *   esc                    (value) => string            cats.js:152 的转义函数
 *   btn                    (label, action, cl) => html  ui-kit.js 的按钮生成器
 *   notice                 (message, duration) => void  ui-kit.js 的 toast
 *   service                (operation, payload) => Promise   cats.js:184
 *   device                 {token, code, legacyToken} 对象（不是函数），这里只用 device.token
 *   redraw                 () => void   代替 cats.js 的 render()
 *   tabOf                  () => string 代替 cats.js 的 tab 变量
 *   $                      (id) => Element  app.js:2 的 getElementById 简写
 *   seed                   猫档案数组（window.CATS_SEED）
 *   statusLabel            {campus|adopted|missing|deceased|pending: 文案}  cats.js:131
 *   photoButton            (url, label, action, className, priority, likes) => html  cats.js:535
 *   markedPhoto            (url, identities) => html    cats.js:1124
 *   swipeViewport          (content, scoped, extraClass) => html  gestures.js:47
 *   animatePageEntry       (name, {target, direction}) => void   sheets-page.js:4
 *   selectReviewSwipe      (direction) => boolean       gestures.js:253
 *   queueSwipePreparation  () => void                   gestures.js:94
 *   loadCatalog            (force) => void              cats.js:306
 *   observeGalleryEnd      () => void                   cats.js:718
 *   aboutPage              () => html                   cats.js:1851
 *   minePage               () => html                   cats.js:1779
 *   listPage               () => html                   cats.js:511
 *   detailPage             () => html                   cats.js:755
 */
window.CatsReview = (function () {
  const reviewKinds = {photo: "照片认猫", note: "介绍修改", appeal: "信息纠错"};

  function create(env) {
    const {state} = env;
    // 以下函数逐字复制自 cats.js，仅把跨模块标识符改成 env.xxx
    function reviewOverview() {
      const groups = state.reviewGroups;
      const total = groups && Object.keys(reviewKinds).reduce((n, key) => n + groups[key].count, 0);
      const cards = groups ? Object.entries(reviewKinds).map(([kind, title]) => {
        const group = groups[kind];
        const names = [...new Set(group.names)].join("、");
        return `<button type="button" class="cat-review-category" data-act="cat-queue-${kind}">
          <strong>${title}</strong><span>${group.count} 条 ›</span>
          <small>${env.esc(names || "暂无待审内容")}</small></button>`;
      }).join("") : "";
      return `<section class="cat-page cat-detail">
        <div class="cat-review-top">${env.btn("‹ 返回咪咪", "cat-review-back", "cat-review-back")}${env.btn("公审说明", "cat-review-help", "cat-review-help")}</div>
        <div class="cat-review-overview-title"><h1>公审</h1>${groups ? `<p>待查看 ${total} 条</p>` : ""}</div>
        ${cards}${!groups ? `<div class="cat-empty"><strong role="status">${env.esc(state.reviewMessage || "正在读取待审内容…")}</strong>
        ${state.reviewMessage ? env.btn("重试", "cat-review-retry") : ""}</div>` : ""}</section>`;
    }

    function reviewPage() {
      const head = `<div class="cat-review-top">${env.btn("‹ 返回公审", "cat-review-back", "cat-review-back")}<button type="button" class="cat-review-help" data-act="cat-review-help">公审说明</button></div>`;
      const task = state.reviewTask;
      if (!task) {
        const message = state.reviewLoading ? "正在加载待审内容…" : state.reviewMessage || (state.reviewAdvancing ? "正在加载下一条…" : `没有待查看的${reviewKinds[state.reviewKind]}`);
        const button = state.reviewLoading || state.reviewAdvancing ? "" : state.reviewMessage
          ? env.btn("重试", "cat-review-retry") : env.btn("返回公审", "cat-review-back");
        return `<section class="cat-page cat-detail">${head}
          <div class="cat-empty" role="status"><strong>${env.esc(message)}</strong>${button}</div></section>`;
      }
      return `<section class="cat-page cat-detail cat-review-page">${head}
        ${env.swipeViewport(reviewCard(task), false, " cat-review-swipe")}</section>`;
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
              ${env.markedPhoto(task.thumb, [{...task.mark, name: task.cat_name}])}</button>`
            : env.photoButton(task.thumb, "查看待审照片", "cat-review-photo-0", "cat-review-main-photo", true)) : '<p class="cat-review-empty-ref">没有随附照片</p>'}
        </div>
        <div class="cat-review-refs">${reviewReferenceRail(task)}</div>
      </div>`;
      const correction = appeal ? `<dl class="cat-review-correction">
        <div><dt>问题类型</dt><dd>${env.esc(reasonLabel)}</dd></div>
        ${task.suggest_name ? `<div><dt>建议名称</dt><dd class="cat-review-change">${env.esc(task.suggest_name)}</dd></div>` : ""}
        ${task.suggest_status ? `<div><dt>建议状态</dt><dd class="cat-review-change">
          <span>${env.esc(env.statusLabel[task.old_status] || task.old_status || "待确认")}</span>
          <span aria-hidden="true">→</span>
          <strong>${env.esc(env.statusLabel[task.suggest_status] || task.suggest_status)}</strong>
        </dd></div>` : ""}
        <div><dt>提交说明</dt><dd>${env.esc(task.detail || "未填写")}</dd></div>
      </dl>` : "";
      const body = note
        ? `<div class="cat-note-diff">
            <div><h3>原介绍</h3><p>${env.esc(task.old_text || "暂无介绍")}</p></div>
            <div><h3>建议改为</h3><p>${env.esc(task.text || "")}</p></div>
          </div>`
        : correction + (!appeal || task.target_type === "photo" ? compare : "");
      return `<article class="cat-review-card" tabindex="0">
          <div class="cat-review-head">
            <div class="cat-review-heading">
              <span class="cat-kicker">${reviewKinds[state.reviewKind]}</span>
              <h2>${env.esc(task.cat_name)}</h2>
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
        (state.reviewMessage ? '<p class="cat-review-message" role="status">' + env.esc(state.reviewMessage) + "</p>" : "") +
        '</article>';
    }

    function reviewReference(task) {
      return env.seed.find((cat) => cat.id === task.cat_id)?.photo || state.gallery[task.cat_id]?.[0]?.url || "";
    }

    function page() {
      if (!state.cacheClearing && !env.$("main").querySelector(".cat-page")) {
        state.catalogCleared = false;
        if (Date.now() - state.catalogAt >= 60000) queueMicrotask(env.loadCatalog);
      }
      if (state.mode === "review-overview") return reviewOverview();
      if (state.mode === "review") return reviewPage();
      if (state.mode === "about") return env.aboutPage();
      if (state.mode === "mine") return env.minePage();
      if (!state.open) return env.listPage();
      if (!env.seed.some((cat) => cat.id === state.open)) {
        // 正在看的猫被服务器删掉了，退回列表
        state.open = "";
        state.gallery = {};
        return env.listPage();
      }
      queueMicrotask(env.observeGalleryEnd);
      return env.detailPage();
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
      const label = `<div class="cat-review-label">${env.esc(task.cat_name)}的参考照
        <em>${visible.length}/${Number(task.reference_total || visible.length)}</em></div>`;
      if (!visible.length && !hasMoreReviewReferences(task)) {
        return label + '<p class="cat-review-empty-ref">暂无参考照片</p>';
      }
      const items = visible.map((item, index) =>
        env.photoButton(item.thumb, "查看档案参考照 " + (index + 1), "cat-review-reference-" + index)).join("");
      const more = hasMoreReviewReferences(task) ? `<button type="button" class="cat-review-more"
        data-act="cat-review-more-references" ${task.referenceRequest ? "disabled" : ""}>${task.referenceRequest
          ? "正在加载…" : task.referenceError ? "加载失败，重试" : "更多参考照"}</button>` : "";
      return label + `<div class="cat-review-reference-grid" aria-label="参考照，可横向滑动">${items}${more}</div>`;
    }

    function refreshReviewReferences(task) {
      if (state.reviewTask !== task || env.tabOf() !== "cats") return;
      const container = env.$("main").querySelector(".cat-review-swipe .swipe-current .cat-review-refs");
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
      task.referenceRequest = env.service("reviewReferences", {token: env.device.token, task_id: task.task_id, offset})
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
      const button = env.$("main").querySelector(".cat-review-more");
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
      env.redraw();
      window.scrollTo(0, 0);
      env.animatePageEntry("cats");
      try {
        const reply = await env.service("reviewNext", {token: env.device.token, kind: kind || "overview"});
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
          if (env.tabOf() === "cats") env.redraw();
          warmReviewNeighbor();
        }
      }
    }

    function showReviewTask(task, direction) {
      state.reviewTask = task;
      state.reviewMessage = "";
      if (env.tabOf() !== "cats") return;
      env.redraw();
      window.scrollTo(0, 0);
      env.animatePageEntry("cats", {target: env.$("main").querySelector(".cat-review-card") || env.$("main"), direction});
      warmReviewNeighbor();
    }

    function fetchReviewNeighbor() {
      if (state.reviewNeighborRequest) return state.reviewNeighborRequest;
      const generation = state.reviewRequest;
      const kind = state.reviewKind;
      const viewed = state.reviewTrail.slice(-100).map(task => task.task_id);
      const request = env.service("reviewNext", {token: env.device.token, kind, viewed}).then(reply => {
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
      if (env.tabOf() !== "cats" || state.mode !== "review" || !state.reviewTask ||
          state.reviewLoading || state.reviewAdvancing || state.reviewReachedEnd ||
          state.reviewPending <= state.reviewTrail.length ||
          state.reviewTask !== state.reviewTrail[state.reviewTrail.length - 1]) return;
      fetchReviewNeighbor().then(task => {
        if (task && env.tabOf() === "cats") env.queueSwipePreparation();
      }).catch(() => {});
    }

    async function loadNextReviewTask() {
      const request = state.reviewRequest;
      state.reviewAdvancing = true;
      state.reviewMessage = "";
      env.redraw();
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
          if (env.tabOf() === "cats") env.redraw();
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
      if (env.selectReviewSwipe(direction)) return;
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
      env.redraw();
      try {
        const reply = await env.service("reviewVote", {
          token: env.device.token, task_id: task.task_id, vote: value,
        });
        if (state.reviewRequest !== request) {
          if (state.mode === "review-overview") openReview("");
          return;
        }
        env.notice(reply?.decision === "approved" ? "已通过，感谢确认。" :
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
          if (env.tabOf() === "cats") {
            state.voteBusy = false;
            env.redraw();
          }
        }
      } finally {
        state.voteBusy = false;
      }
    }

    return {
      kinds: reviewKinds,
      overview: reviewOverview,
      page,
      card: reviewCard,
      open: openReview,
      showTask: showReviewTask,
      swipePage: reviewSwipePage,
      commitSwipe: commitReviewSwipe,
      browse: browseReview,
      refreshReferences: refreshReviewReferences,
      loadMoreReferences: loadMoreReviewReferences,
      loadNextTask: loadNextReviewTask,
      warmNeighbor: warmReviewNeighbor,
      fetchNeighbor: fetchReviewNeighbor,
      vote,
      // 以下为内部辅助（约定清单未列，按原函数名额外暴露，接线时可忽略）
      reference: reviewReference,
      references: reviewReferences,
      referenceOffset: reviewReferenceOffset,
      hasMoreReferences: hasMoreReviewReferences,
      referenceRail: reviewReferenceRail,
    };
  }
  return {create};
})();
