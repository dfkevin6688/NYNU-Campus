
(async (ids) => {
  if (location.origin !== "https://mfindnynu.libsp.cn") return {error:"origin"};
  const list = Array.isArray(ids) ? ids.filter(x => typeof x === "string" && x && x.length <= 128).slice(0, 20) : [];
  if (!list.length) return {error:"input"};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const call = async (path, body, group) => {
      const headers = {Accept:"application/json", "Content-Type":"application/json"};
      if (group) headers.groupcode = group;
      const response = await fetch(path, {method:"POST", headers, body:JSON.stringify(body),
        credentials:"same-origin", redirect:"error", cache:"no-store", signal:controller.signal});
      if (response.status === 401 || response.status === 403) throw Error("login");
      if (!response.ok) throw Error("response");
      return response.json();
    };
    const config = await call("/find/homePage/getGroupCode", {mappingPath:""}, "");
    const group = String(config?.data?.groupCode || "");
    if (!/^[0-9]{1,12}$/.test(group)) throw Error("response");
    const params = {page:1, rows:50, searchType:1, searchContent:"", sortType:0, startDate:null, endDate:null};
    // 续借前后各读一次，用"到期日有没有变"判断逐本结果——服务端只说整体成功。
    const dues = reply => {
      const rows = Array.isArray(reply?.data?.searchResult) ? reply.data.searchResult : [];
      const map = new Map();
      for (const row of rows)
        if (row && typeof row.loanId === "string") map.set(row.loanId, typeof row.normReturnDate === "string" ? row.normReturnDate : "");
      return map;
    };
    const before = dues(await call("/find/loanInfo/loanList", params, group));
    const reply = await call("/find/lendbook/reNew", list, group);
    if (reply?.success === false) return {error:"renew", message:String(reply?.message || "")};
    const after = dues(await call("/find/loanInfo/loanList", params, group));
    return {results: list.map(id => {
      const was = before.get(id), now = after.get(id);
      if (now === undefined) return {id, status:"unknown", dueDate:""};
      if (now && now !== was) return {id, status:"confirmed", dueDate:now};
      return {id, status:"failed", dueDate:was || ""};
    })};
  } catch (e) {
    return {error: e?.message === "login" ? "login" : "response"};
  } finally { clearTimeout(timer); }
})
