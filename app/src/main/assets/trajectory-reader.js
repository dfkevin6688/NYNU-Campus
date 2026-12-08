((account) => {
  if (location.origin !== "https://ehall.nynu.edu.cn" || location.pathname !== "/dz2/index.html") return null;
  const frame = document.getElementById("template-container");
  let page;
  try { page = frame?.contentDocument; } catch { return null; }
  if (!page || page.location.pathname !== "/CUS_TEMPLATE_NYNU/pc/index.html") return null;
  const portalAccount = /学号\s*[：:]\s*([a-z0-9-]{4,40})/i.exec(page.body?.innerText || "")?.[1];
  if (!portalAccount) return null;
  if (portalAccount.toLowerCase() !== account.toLowerCase()) return {accountMismatch: true};
  const panel = page.querySelector(".xwgj-step");
  if (panel?.querySelector("h3")?.textContent.trim() !== "轨迹明细") return {accountVerified: true};
  const records = [];
  for (const row of panel.querySelectorAll(".we-step__main")) {
    const time = row.querySelector(".we-step__title")?.textContent.trim() || "";
    const place = row.querySelector(".we-step__description")?.textContent.replace(/[\uE000-\uF8FF]/g, "").trim() || "";
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(time) || !place || place.length > 120) continue;
    records.push({time, place});
    if (records.length === 200) break;
  }
  return records.length ? records : {accountVerified: true};
})
