(() => {
  if (location.origin !== "https://notice.chaoxing.com" || location.pathname !== "/pc/notice/myNotice") return null;
  const list = document.getElementById("datas");
  if (!list) return null;
  const rows = [...list.querySelectorAll("li.dataBody_item[id^='notice_']")].slice(0, 20);
  if (!rows.length && !/暂无(?:通知|消息|数据)|没有(?:通知|消息|数据)/.test(document.body?.innerText || "")) return null;
  if (rows.some(row => !row.querySelector("a.notice_title"))) return null;
  const publications = [];
  for (const row of rows) {
    const id = row.id.slice(7);
    const title = row.querySelector("a.notice_title").textContent.trim();
    const course = title.match(/^作业\s*[:：]\s*《([^》]{1,170})》/u)?.[1]?.trim();
    if (/^[a-f0-9]{32}$/i.test(id) && course) publications.push({id,course});
  }
  return {publications};
})()