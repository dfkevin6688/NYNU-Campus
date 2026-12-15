"use strict";
/**
 * 猫咪「累计人气榜」：榜单渲染 + 服务端加载 + 投票。
 *
 * 只做这一块，不持有全局状态；渲染依赖的 esc/photo/btn/notice 由 cats.js 注入，
 * 因此本文件不直接依赖 cats.js 的内部实现，方便以后单独移植或重写。
 */
window.CatsRanking = (function () {
  const CACHE_KEY = "nynu-cat-ranking-v1";
  const CACHE_MS = 10 * 60 * 1000;

  function create(env) {
    const {state} = env;
    const day = () => new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai"}).format(new Date());

    function content() {
      if (state.rankingLoading && !state.ranking) return '<p class="cat-rank-loading">正在读取排行榜…</p>';
      if (!state.ranking) {
        return '<div class="cat-rank-empty"><p>' + env.esc(state.rankingError || "暂时没有排行数据") +
          "</p></div>";
      }
      const voted = new Set(state.ranking.voted || []);
      const remaining = Math.max(0, Number(state.ranking.remaining) || 0);
      const rows = (state.ranking.cats || []).map((item, index) => {
        const cat = env.seed.find((value) => value.id === item.id) || {id: item.id, name: item.name};
        const isVoted = voted.has(item.id);
        const disabled = !isVoted && remaining <= 0;
        const action = isVoted ? "cat-rank-cancel-" : "cat-rank-vote-";
        return `<div class="cat-rank-row${index < 3 ? " cat-rank-top" : ""}">
        <span class="cat-rank-no">${index + 1}</span>
        ${env.photo(cat, "cat-rank-photo")}
        <span class="cat-rank-main"><strong>${env.esc(cat.name || item.name)}</strong><small>${item.votes} 票</small></span>
        <button type="button" class="cat-rank-vote${isVoted ? " cancel" : ""}" data-act="${action}${env.esc(item.id)}"
          ${disabled ? "disabled" : ""}>${isVoted ? "取消" : "投 1 票"}</button>
      </div>`;
      }).join("");
      return `<div class="cat-rank-summary"><strong>今日剩余 ${remaining} 票</strong>
      <span>在校猫专属 · 每天 5 票 · 同一只猫每天 1 票 · 实时更新</span></div>
      <div class="cat-rank-list">${rows || '<p class="cat-rank-loading">还没有猫收到票。</p>'}</div>`;
    }

    function render() {
      const body = document.getElementById("cat-ranking-body");
      if (body) body.innerHTML = content();
    }

    function readCache() {
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
        if (!cached || !Array.isArray(cached.cats) || !Array.isArray(cached.voted) ||
            !Number.isFinite(cached.savedAt) || Date.now() - cached.savedAt > CACHE_MS ||
            cached.day !== day()) return null;
        return cached;
      } catch {
        return null;
      }
    }

    function saveCache(data) {
      if (!data) return;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({...data, savedAt: Date.now()}));
      } catch {}
    }

    async function load(showLoading = false) {
      const request = ++state.rankingRequest;
      if (showLoading) {
        state.rankingLoading = true;
        state.rankingError = "";
        render();
      }
      try {
        const reply = await env.service("catRanking", {token: env.device().token});
        if (request !== state.rankingRequest) return;
        state.ranking = reply;
        state.rankingError = "";
        saveCache(reply);
      } catch {
        if (request !== state.rankingRequest) return;
        state.rankingError = "排行榜读取失败，请稍后重试";
      } finally {
        if (request === state.rankingRequest) {
          state.rankingLoading = false;
          render();
          if (env.tabOf() === "cats" && state.mode === "detail" && state.open) env.redraw();
        }
      }
    }

    async function loadDetailVote(catId) {
      if (!state.ranking) state.ranking = readCache();
      state.detailVoteLoading = !state.ranking;
      state.detailVoteError = "";
      try {
        const reply = await env.service("catRanking", {token: env.device().token});
        state.ranking = reply;
        saveCache(reply);
      } catch {
        if (!state.ranking) state.detailVoteError = "投票暂不可用";
      } finally {
        state.detailVoteLoading = false;
        if (env.tabOf() === "cats" && state.mode === "detail" && state.open === catId) env.redraw();
      }
    }

    async function prefetch() {
      if (state.ranking || state.rankingPrefetched) return;
      state.rankingPrefetched = true;
      try {
        const reply = await env.service("catRanking", {token: env.device().token});
        if (!state.ranking) {
          state.ranking = reply;
          saveCache(reply);
        }
      } catch {}
    }

    function open() {
      if (state.rankingTimer) clearInterval(state.rankingTimer);
      const cached = readCache();
      state.ranking = cached;
      state.rankingLoading = false;
      state.rankingError = "";
      const body = cached ? content() : '<p class="cat-rank-loading">正在读取排行榜…</p>';
      env.sheet("累计人气榜 · 前 50 名",
        '<div id="cat-ranking-body" class="cat-ranking-body">' + body + "</div>",
        env.button("刷新排行榜", "cat-ranking-refresh", "cat-action ghost"));
      load(!cached);
      state.rankingTimer = setInterval(() => {
        if (!document.getElementById("dialog").open || !document.getElementById("cat-ranking-body")) {
          clearInterval(state.rankingTimer);
          state.rankingTimer = null;
          return;
        }
        load(false);
      }, 8000);
    }

    async function voteCat(catId, cancel = false) {
      if (!catId || state.rankingBusy || !state.ranking) return;
      const cat = env.seed.find((value) => value.id === catId);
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
      saveCache(state.ranking);
      const renderVote = () => {
        render();
        if (env.tabOf() === "cats" && state.mode === "detail" && state.open) env.redraw();
      };
      renderVote();
      try {
        const reply = await env.service("catVote", {
          token: env.device().token, cat_id: catId, cat_name: cat?.name || "", votes: 1, cancel,
        });
        if (state.ranking && Number.isFinite(Number(reply?.remaining))) {
          state.ranking.remaining = Math.max(0, Number(reply.remaining));
          saveCache(state.ranking);
        }
        env.notice(cancel ? "已取消投票" : "已投 1 票");
      } catch {
        state.ranking = previous;
        saveCache(previous);
        env.notice(cancel ? "取消投票失败，请稍后重试" : "投票失败，可能已投过这只猫或今日票数已用完");
      } finally {
        state.rankingBusy = false;
        renderVote();
      }
    }

    return {content, render, readCache, saveCache, load, loadDetailVote, prefetch, open, voteCat};
  }

  return {create};
})();
