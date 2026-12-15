// 图书馆（馆藏检索）页面：从 app.js 拆出，依赖 app.js 的全局函数，调用发生在渲染时。
// 加载顺序：library-page.js → app.js。

const library = (() => {
  const sorts = [["relevance", "相关度"], ["publishYear", "出版年"], ["title", "题名"]];
  const searchCacheKey = "nynu-library-search-v1";
  const state = {q: "", page: 1, rows: 10, location: null, years: 0, sort: "relevance",
    items: [], total: 0, loading: false, error: "", done: false};

  function saveSearchCache() {
    try {
      localStorage.setItem(searchCacheKey, JSON.stringify({
        at: Date.now(), q: state.q, sort: state.sort, years: state.years,
        location: state.location, total: state.total, items: state.items.slice(0, 30)
      }));
    } catch {}
  }

  function restoreSearchCache() {
    // 检索进行中不能恢复旧缓存：search() 刚把 state.items 清空，恢复会把 q 换回上一次的关键词。
    if (searchActive || state.items.length) return;
    try {
      const raw = JSON.parse(localStorage.getItem(searchCacheKey) || "null");
      if (!raw || !Array.isArray(raw.items) || !raw.items.length) return;
      Object.assign(state, {
        q: raw.q || "", sort: raw.sort || "relevance", years: raw.years || 0,
        location: raw.location || null, total: raw.total || raw.items.length,
        items: raw.items, done: true, loading: false, error: ""
      });
    } catch {}
  }

  let serial = 0, locations = null, revision = 0, next = null, fetching = false, moreError = false, frame = 0;
  let searchActive = false;
  const pending = new Map();
  let warmImages = [];
  let detail = null;
  const holdingsPageSize = 50;
  const supported = () => nativeApp && typeof window.CampusAccount?.libraryCall === "function";
  const sortLabel = () => (sorts.find(([id]) => id === state.sort) || sorts[0])[1];

  window.libraryResult = (id, data, error) => {
    const job = pending.get(id);
    if (!job) return;
    pending.delete(id); clearTimeout(job.timer);
    if (error || !data) job.reject(new Error(error || "查询失败"));
    else job.resolve(data);
  };
  function call(op, params) {
    if (!supported()) return Promise.reject(new Error("需要更新应用"));
    return new Promise((resolve, reject) => {
      const id = "lib-" + Date.now() + "-" + (++serial);
      const timer = setTimeout(() => window.libraryResult(id, null, "请求超时，请重试"), 20000);
      pending.set(id, {resolve, reject, timer});
      try { window.CampusAccount.libraryCall(id, op, JSON.stringify(params)); }
      catch { window.libraryResult(id, null, "查询失败"); }
    });
  }

  function requestBody(page) {
    const year = Number(zhDate().slice(0, 4));
    return {
      docCode: [null], litCode: [], searchFieldContent: state.q, searchField: "keyWord", matchMode: "2",
      resourceType: [], subject: [], discode1: [], publisher: [],
      locationId: state.location ? [state.location.code] : [],
      collectionName: [], author: [], langCode: [], countryCode: [],
      publishBegin: state.years ? year - state.years : null, publishEnd: null,
      coreInclude: [], ddType: [], verifyStatus: [], group: [],
      sortField: state.sort, sortClause: null, page, rows: state.rows, onlyOnShelf: null,
      campusId: [], curLocationId: [], eCollectionIds: [], kindNo: [], libCode: [],
      neweCollectionIds: [], searchItems: null, newCoreInclude: [], customSub: [], customSub0: [], indexSearch: 1,
    };
  }

  // 封面是另一支批量接口，失败就不显示，不影响检索结果。
  async function loadCovers(list) {
    const need = list.filter(item => item && !item.coverTried);
    if (!need.length) return;
    need.forEach(item => { item.coverTried = true; });
    try {
      const reply = await call("covers", {items: need.map(item =>
        ({title: item.title, isbn: item.isbn, recordId: item.recordId}))});
      const map = reply.data || {};
      for (const item of need) {
        const hit = map[String(item.recordId)];
        if (hit && hit.duxiuImageUrl) item.image = String(hit.duxiuImageUrl);
      }
    } catch (e) { /* 没有封面也能用 */ }
  }

  function readPage(reply) {
    const data = reply.data || {};
    return {list: Array.isArray(data.searchResult) ? data.searchResult : [], total: Number(data.numFound) || 0};
  }
  function isEnd(list) {
    return list.length < state.rows || (state.total > 0 && state.items.length >= state.total);
  }
  async function search() {
    const q = ($("lib-q")?.value ?? state.q).trim();
    if (!q) { notice("请输入书名、作者或 ISBN"); return; }
    const token = ++revision;
    next = null; fetching = moreError = false; warmImages = [];
    searchActive = true;
    Object.assign(state, {q, page: 1, items: [], done: false, total: 0, loading: true, error: ""});
    try {
      if (tab === "library") render();
      const page = readPage(await call("search", requestBody(1)));
      if (token !== revision) return;
      state.total = page.total; state.items = page.list; state.done = isEnd(page.list);
      state.loading = false;
      saveSearchCache();
      if (tab === "library") render();
      void prepareCovers(page.list, 0, token);
      queueMore();
    } catch (e) {
      if (token !== revision) return;
      state.error = e.message || "查询失败"; state.loading = false;
      if (tab === "library") render();
    } finally {
      searchActive = false;
    }
  }

  async function prepareCovers(list, first, token) {
    await loadCovers(list);
    if (revision === token && tab === "libraryDetail" && list.includes(detail?.item) && detail.item.image) {
      const cover = $("lib-book-cover");
      if (cover && !cover.querySelector("img")) cover.insertAdjacentHTML("beforeend", coverMarkup(detail.item));
    }
    if (revision !== token || tab !== "library") return;
    if (first >= state.items.length) {
      if (next?.list !== list) return;
      warmImages = list.slice(0, 4).filter(item => item.image).map(item => {
        const image = new Image(); image.decoding = "async"; image.src = item.image; return image;
      });
      return;
    }
    list.forEach((item, index) => {
      if (state.items[first + index] !== item || !item.image) return;
      const row = document.querySelector("[data-act=\"lib-open-" + (first + index) + "\"] .lib-cover-empty");
      if (row) row.outerHTML = coverMarkup(item);
    });
  }

  function bibliography(item) {
    const rows = [];
    const isbn = Array.isArray(item.isbns) && item.isbns.length ? item.isbns.join(" / ") : item.isbn;
    if (isbn) rows.push(["ISBN", isbn]);
    if (Array.isArray(item.chiClassNo) && item.chiClassNo.length) rows.push(["中图分类", item.chiClassNo.join("、")]);
    if (item.subjectWord) rows.push(["主题", item.subjectWord]);
    if (item.price) rows.push(["定价", item.price + " 元"]);
    if (item.pagesNum || item.bookPage) rows.push(["页数", item.pagesNum || item.bookPage]);
    const list = rows.map(([key, value]) =>
      "<dt>" + esc(key) + "</dt><dd>" + esc(value) + "</dd>").join("");
    return list ? '<section class="card lib-fold">' +
      foldTrigger("书目资料", "bibliography", detail.bibliographyOpen) +
      foldBody("bibliography", '<dl class="lib-detail">' + list + '</dl>', detail.bibliographyOpen) +
      '</section>' : "";
  }

  function foldTrigger(label, key, open) {
    return '<button type="button" class="lib-fold-trigger" data-act="lib-toggle-' + key +
      '" aria-expanded="' + open + '" aria-controls="lib-fold-' + key + '"><span>' + label + '</span>' +
      icon("arrow") + '</button>';
  }

  function foldBody(key, content, open) {
    return '<div id="lib-fold-' + key + '" class="lib-fold-body' + (open ? ' expanded"' : '" inert aria-hidden="true"') +
      '><div class="lib-fold-content">' + content + '</div></div>';
  }

  function toggleBookFold(key) {
    const body = $("lib-fold-" + key);
    const trigger = document.querySelector('[data-act="lib-toggle-' + key + '"]');
    if (!body || !trigger) return;
    const open = trigger.getAttribute("aria-expanded") !== "true";
    if (key === "abstract") {
      const height = body.getBoundingClientRect().height;
      detail.abstractMotion?.cancel();
      detail.abstractOpen = open;
      body.classList.toggle("expanded", open);
      trigger.setAttribute("aria-expanded", String(open));
      trigger.firstElementChild.textContent = open ? "收起全文" : "展开全文";
      if (!swipeMotion.matches && body.animate) {
        detail.abstractMotion = body.animate(
          [{maxHeight: height + "px"}, {maxHeight: body.getBoundingClientRect().height + "px"}],
          {duration: 225, easing: "cubic-bezier(.22,.7,.34,1)"}
        );
      }
      return;
    }
    if (key === "bibliography") detail.bibliographyOpen = open;
    else {
      const groupKey = detail.groups[Number(key.slice("holdings-".length))].key;
      if (open) detail.expandedHoldings.add(groupKey);
      else detail.expandedHoldings.delete(groupKey);
    }
    setDisclosureExpanded(trigger, body, open);
  }

  function copyStatus(value) {
    const text = String(value || "").trim();
    if (/^(在架|可借|在架可借)$/.test(text)) return {kind: "available", label: "在架可借"};
    if (/^(已?借出|已外借)(?:$|\s|[-－（(：:])/.test(text)) {
      const due = text.match(/应还日期\s*[:：]?\s*(\d{4}-\d{2}-\d{2})(?!\d)/)?.[1];
      return {kind: "loaned", label: "已借出", note: due ? "应还日期 " + due : text === "已借出" || text === "借出" ? "" : text};
    }
    return {kind: "other", label: text || "状态待确认"};
  }

  function groupHoldings(rows) {
    const groups = new Map();
    for (const row of rows) {
      const location = String(row.locationName || row.curLocationName || "").trim();
      const call = Array.isArray(row.callNo) ? row.callNo[0] : row.callNo;
      const callNo = String(call || "").trim();
      const key = JSON.stringify([location, callNo]);
      if (!groups.has(key)) groups.set(key, {key, location, callNo, copies: [], available: 0, loaned: 0});
      const group = groups.get(key);
      const status = copyStatus(row.processType);
      group.copies.push(status);
      group.available += Number(status.kind === "available");
      group.loaned += Number(status.kind === "loaned");
    }
    return [...groups.values()].sort((a, b) => Number(b.available > 0) - Number(a.available > 0));
  }

  function holdingGroup(group, index) {
    const {location, callNo, copies, available, loaned} = group;
    const count = copies.length;
    const rest = count - available - loaned;
    const statuses = [
      available ? '<span class="lib-stock-pill lib-stock-available">在架可借 ' + available + " 册</span>" : "",
      loaned ? '<span class="lib-stock-pill">已借出 ' + loaned + " 册</span>" : "",
      rest ? '<span class="lib-stock-pill">其他状态 ' + rest + " 册</span>" : ""
    ].join("");
    const copyButton = typeof window.CampusAccount?.copyLibraryCallNumber === "function"
      ? btn("复制", "lib-copy-" + index, "tinybtn lib-copy") : "";
    const foldKey = "holdings-" + index;
    const open = detail.expandedHoldings.has(group.key);
    return '<li class="lib-holding-group"><h3>' + esc(location || "馆藏地未提供") + '</h3>' +
      (callNo ? '<div class="lib-shelfmark"><span>索书号 <strong>' + esc(callNo) + '</strong></span>' + copyButton + '</div>' : "") +
      '<div class="lib-stock">' + statuses + '</div>' +
      foldTrigger("查看 " + count + " 册借阅状态", foldKey, open) +
      foldBody(foldKey, '<ul class="lib-copy-list">' + copies.map(status => '<li><span>' + esc(status.label) + '</span>' +
        (status.note ? '<span class="lib-meta">' + esc(status.note) + '</span>' : "") + '</li>').join("") +
      '</ul>', open) + '</li>';
  }

  function holdingsMarkup() {
    const {groups, rows, total, loading, error} = detail;
    const available = groups.reduce((sum, group) => sum + group.available, 0);
    const loaned = groups.reduce((sum, group) => sum + group.loaned, 0);
    let summary = total == null ? "" : "共 " + total + " 册";
    if (total > 0 && loaned === total) summary += " · 全部借出";
    else if (total > 0 && available + loaned === total) summary += " · 在架可借 " + available + " 册";
    else if (available) summary += " · 已查到 " + available + " 册在架";
    return '<div class="lib-holdings-head"><h2 id="lib-holdings-title">馆藏信息</h2>' +
      (summary ? '<span class="lib-meta">' + esc(summary) + '</span>' : "") + '</div>' +
      (groups.length ? '<ul class="lib-holdings">' + groups.map(holdingGroup).join("") + '</ul>' : "") +
      (loading ? '<p class="lib-holdings-message" role="status">正在读取馆藏…</p>' :
        error ? '<p class="lib-holdings-message" role="alert">' + esc(error) + '</p>' + btn("重试", "lib-load-holdings") :
        total > rows.length ? btn("加载更多馆藏", "lib-load-holdings") :
        !groups.length ? '<p class="lib-holdings-message">没有查到纸本馆藏。</p>' : "");
  }

  function detailPage() {
    const item = detail.item;
    const fullTitle = item.title || "未命名";
    const edition = fullTitle.match(/^(.+?)[.．。\s]+(第\s*[0-9一二三四五六七八九十]+\s*版)$/);
    const subtitle = [edition?.[2], item.author].filter(Boolean).join(" · ");
    const publication = [item.publisher, item.publishYear].filter(Boolean).join(" · ");
    const abstract = String(item.adstract || "").trim();
    return '<div class="lib-book-toolbar">' + btn("‹ 返回检索", "lib-back-detail") +
      '<span>图书详情</span></div>' +
      '<section class="card lib-book-head" aria-labelledby="lib-book-title"><div id="lib-book-cover" aria-hidden="true">' +
      icon("book") + (item.image ? coverMarkup(item) : "") + '</div>' +
      '<div class="lib-book-heading"><h1 id="lib-book-title" tabindex="-1">' + esc(edition?.[1] || fullTitle) + '</h1>' +
      (subtitle ? '<p>' + esc(subtitle) + '</p>' : "") +
      (publication ? '<p class="lib-meta">' + esc(publication) + '</p>' : "") + '</div></section>' +
      '<section id="lib-book-holdings" class="card lib-book-holdings" aria-labelledby="lib-holdings-title">' +
      holdingsMarkup() + '</section>' +
      (abstract ? '<section class="card lib-book-summary"><h2>内容简介</h2>' +
        '<p id="lib-fold-abstract" class="lib-abstract' + (detail.abstractOpen ? ' expanded' : '') + '">' +
        esc(abstract) + '</p>' + foldTrigger(detail.abstractOpen ? "收起全文" : "展开全文", "abstract", detail.abstractOpen) +
        '</section>' : "") + bibliography(item);
  }

  function openItems(index) {
    const item = state.items[index];
    if (!item || tab !== "library") return;
    detail = {item, index, query: $("lib-q").value, scrollY: window.scrollY,
      page: 0, rows: [], groups: [], total: null, loading: true, error: "", expandedHoldings: new Set(),
      bibliographyOpen: false, abstractOpen: false, abstractMotion: null};
    got("libraryDetail", false);
    $("lib-book-title")?.focus({preventScroll: true});
    void loadHoldings(detail);
  }

  function updateHoldings() {
    const section = $("lib-book-holdings");
    if (!section) return;
    section.innerHTML = holdingsMarkup();
  }

  async function loadHoldings(book) {
    try {
      const reply = await call("items", {page: book.page + 1, rows: holdingsPageSize,
        entrance: null, recordId: String(book.item.recordId), isUnify: true});
      if (book !== detail) return;
      const data = reply.data;
      if (!Array.isArray(data?.list)) throw new Error("馆藏数据读取失败");
      const total = Number(data.totalCount);
      if (!data.list.length && (book.page || total > 0)) throw new Error("馆藏数据未返回，请重试");
      book.rows.push(...data.list.filter(Boolean));
      book.groups = groupHoldings(book.rows);
      book.total = Math.max(book.rows.length, Number.isFinite(total) ? total : 0);
      book.page++;
    } catch (e) {
      book.error = e.message || "馆藏数据读取失败";
    } finally {
      book.loading = false;
      if (tab === "libraryDetail" && book === detail) updateHoldings();
    }
  }

  function backFromDetail() {
    const {index, query, scrollY} = detail;
    got("library", false);
    $("lib-q").value = query;
    window.scrollTo(0, scrollY);
    document.querySelector('[data-act="lib-open-' + index + '"]')?.focus({preventScroll: true});
  }

  function coverMarkup(item) {
    return item.image
        ? '<img class="lib-cover" src="' + esc(item.image) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
        : '<span class="lib-cover lib-cover-empty" aria-hidden="true"></span>';
  }

  function resultRow(item, index) {
      const callNo = Array.isArray(item.callNo) ? item.callNo[0] : item.callNo;
      const total = Number(item.physicalCount) || 0;
      const shelf = item.onShelfCountI == null ? null : Number(item.onShelfCountI);
      const cover = coverMarkup(item);
      return '<li><button type="button" class="lib-item" data-act="lib-open-' + index + '">' +
        '<span class="lib-body">' +
        "<strong>" + esc(item.title || "未命名") + "</strong>" +
        '<span class="lib-meta">' + esc([item.author, item.publisher, item.publishYear].filter(Boolean).join(" · ")) + "</span>" +
        (callNo ? '<span class="lib-meta lib-callno">索书号 ' + esc(callNo) + "</span>" : "") +
        '<span class="lib-stock"><span class="lib-stock-pill">馆藏 <b>' + total + '</b> 本</span>' +
        '<span class="lib-stock-pill' + (shelf > 0 ? " lib-stock-available" : "") +
        '">可借 <b>' + (Number.isFinite(shelf) ? shelf : "—") + '</b>' +
        (Number.isFinite(shelf) ? " 本" : "") + "</span></span>" +
        "</span>" + cover + "</button></li>";
  }

  function page() {
    const back = btn("‹ 返回今天", "go-home", "tinybtn academic-back");
    if (!nativeApp) return back + title("图书馆", "此功能仅在安卓应用内可用");
    if (!supported()) return back + title("图书馆", "需要更新应用");
    // 进入页面先显示上次检索缓存，联网检索由「检索」按钮触发。
    restoreSearchCache();
    const rows = state.items.map(resultRow).join("");
    let body;
    if (state.loading && !state.items.length) body = '<div class="card empty">正在检索…</div>';
    else if (state.error) body = '<div class="card empty" role="alert">' + esc(state.error) + "</div>";
    else if (!state.q) body = '<div class="card empty">输入书名、作者或 ISBN，就能查到馆藏册数和摆放位置。</div>';
    else if (!state.items.length) body = '<div class="card empty">没有找到相关图书。</div>';
    else body = '<ul class="lib-results">' + rows + '</ul><p id="lib-more" class="foot" role="status">' + moreText() + "</p>";
    return '<div class="lib-page-actions">' + back + btn("我的图书馆", "go-library-personal") + "</div>" +
      title("图书馆", state.total ? "共 " + state.total + " 条" : "馆藏检索") +
      '<form class="lib-search" data-lib-search>' +
      '<input id="lib-q" type="search" placeholder="书名 / 作者 / ISBN" value="' + esc(state.q) + '" autocomplete="off">' +
      '<button type="submit" class="tinybtn">检索</button></form>' +
      '<div class="filters lib-filters">' +
      '<button aria-pressed="' + !!state.location + '" data-act="lib-location">' +
      (state.location ? esc(state.location.name) : "馆藏地：全部") + "</button>" +
      '<button aria-pressed="' + (state.years > 0) + '" data-act="lib-year">' +
      (state.years ? "近 " + state.years + " 年" : "出版年：全部") + "</button>" +
      '<button aria-pressed="false" data-act="lib-sort">排序：' + esc(sortLabel()) + "</button>" +
      "</div>" + body;
  }

  async function showLocations() {
    if (!locations) {
      openSheet("选择馆藏地", '<p class="foot">正在读取馆藏地…</p>');
      try {
        const reply = await call("dict", {});
        const rows = Array.isArray(reply.locations) ? reply.locations : [];
        locations = rows.map(row => ({code: String(row.code), name: String(row.name)}))
          .filter(row => row.code && row.name);
      } catch (e) {
        openSheet("选择馆藏地", '<p class="foot">' + esc(e.message || "读取失败") + "</p>");
        return;
      }
    }
    const rows = locations.map((row, index) =>
      '<button class="setting-row" data-act="lib-loc-' + index + '">' +
      '<span class="profile-row-text"><strong>' + esc(row.name) + "</strong></span></button>").join("");
    openSheet("选择馆藏地", '<div class="lib-loc-list">' +
      '<button class="setting-row" data-act="lib-loc-none">' +
      '<span class="profile-row-text"><strong>全部馆藏地</strong></span></button>' + rows + "</div>");
  }

  function action(name) {
    if (tab === "libraryDetail") {
      const fold = name.match(/^lib-toggle-(abstract|bibliography|holdings-\d+)$/);
      if (fold) { toggleBookFold(fold[1]); return; }
      if (name === "lib-back-detail") backFromDetail();
      if (name === "lib-load-holdings" && !detail.loading) {
        detail.loading = true;
        detail.error = "";
        updateHoldings();
        void loadHoldings(detail);
      }
      const copy = name.match(/^lib-copy-(\d+)$/);
      if (copy) {
        const callNo = detail.groups[Number(copy[1])]?.callNo;
        if (callNo) window.CampusAccount?.copyLibraryCallNumber?.(callNo);
      }
      return;
    }
    if (name === "lib-retry-more") { moreError = false; updateMore(); queueMore(); return; }
    if (name === "lib-location") { void showLocations(); return; }
    if (name === "lib-loc-none") {
      state.location = null;
      closeSheet();
      render();
      if (state.q) void search();
      return;
    }
    const picked = name.match(/^lib-loc-(\d+)$/);
    if (picked && locations) {
      const row = locations[Number(picked[1])];
      if (!row) return;
      state.location = row;
      closeSheet();
      render();
      if (state.q) void search();
      return;
    }
    if (name === "lib-year") {
      state.years = state.years === 0 ? 5 : state.years === 5 ? 10 : 0;
      if (state.q) void search(); else render();
      return;
    }
    if (name === "lib-sort") {
      const index = sorts.findIndex(([id]) => id === state.sort);
      state.sort = sorts[(index + 1) % sorts.length][0];
      if (state.q) void search(); else render();
      return;
    }
    const match = name.match(/^lib-open-(\d+)$/);
    if (match) void openItems(Number(match[1]));
  }

  function moreText() {
    if (state.done) return "已全部显示";
    if (moreError) return "下一页加载失败 " + btn("重试", "lib-retry-more");
    return fetching && !next ? "正在准备更多结果…" : "上滑看更多";
  }
  function updateMore() {
    const footer = $("lib-more");
    if (footer) footer.innerHTML = moreText();
  }
  function queueMore() {
    if (tab !== "library" || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; maybeLoadMore(); });
  }
  function appendNext(listNode) {
    const page = next, first = state.items.length;
    next = null; warmImages = []; state.page = page.number;
    state.items.push(...page.list); state.done = isEnd(page.list);
    listNode.insertAdjacentHTML("beforeend", page.list.map((item, i) => resultRow(item, first + i)).join(""));
    updateMore(); queueMore();
  }
  async function prefetch() {
    const token = revision, number = state.page + 1, first = state.items.length;
    fetching = true; updateMore();
    try {
      const page = readPage(await call("search", requestBody(number)));
      if (token !== revision) return;
      next = {number, list: page.list};
      void prepareCovers(page.list, first, token);
    } catch {
      if (token === revision) moreError = true;
    } finally {
      if (token === revision) { fetching = false; updateMore(); queueMore(); }
    }
  }
  function maybeLoadMore() {
    if (tab !== "library" || state.loading || state.done || !state.items.length || state.error || moreError) return;
    const list = document.querySelector(".lib-results");
    if (!list) return;
    const distance = list.getBoundingClientRect().bottom - window.innerHeight;
    if (next && distance <= window.innerHeight * .75) appendNext(list);
    else if (!next && !fetching && distance <= window.innerHeight * 2) void prefetch();
  }
  window.addEventListener("scroll", queueMore, {passive:true});
  window.addEventListener("resize", queueMore);

  return {page, detailPage, action, search, queueMore, backFromDetail, clearDetail: () => { detail = null; }};
})();

