
(async () => {
  if (location.origin !== "https://mfindnynu.libsp.cn") return {error:"origin"};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const call = async (path, args, group) => {
      const headers = {Accept:"application/json"};
      if (group) headers.groupcode = group;
      if (args !== undefined) headers["Content-Type"]="application/json";
      const response = await fetch(path, {method:args === undefined ? "GET":"POST", headers,
        body:args === undefined ? undefined : JSON.stringify(args), credentials:"same-origin",
        redirect:"error", cache:"no-store", signal:controller.signal});
      if (response.status === 401 || response.status === 403) throw Error("login");
      if (!response.ok || !/json/i.test(response.headers.get("content-type") || "")) throw Error("response");
      return response.json();
    };
    const config = await call("/find/homePage/getGroupCode", {mappingPath:""});
    const group = String(config?.data?.groupCode || "");
    if (!/^[0-9]{1,12}$/.test(group)) throw Error("response");
    const params = {page:1,rows:20,searchType:1,searchContent:"",sortType:0,startDate:null,endDate:null};
    const [current, history] = await Promise.all([
      call("/find/loanInfo/loanList", params, group),
      call("/find/loanInfo/loanHistoryList", params, group)
    ]);
    if (current?.success !== true || history?.success !== true) throw Error("login");
    if (!Array.isArray(current?.data?.searchResult) || !Array.isArray(history?.data?.searchResult)) throw Error("response");
    const trim = v => typeof v === "string" ? v.trim().slice(0,240) : "";
    const title = row => trim(row.title || row.bookTitle || row.titleName || row.bookName || row.name);
    const pick = (arr, history) => arr.slice(0,20).map(row => {
      if (!row || typeof row !== "object") throw Error("response");
      const name=title(row);
      if (!name) throw Error("response");
      return history ? {title:name,returnedDate:trim(row.returnDate)} :
        {id:trim(row.loanId), renewable:!!trim(row.loanId), title:name, dueDate:trim(row.normReturnDate)};
    });
    return {profile:{name:"",status:"图书馆借阅已同步"},current:pick(current.data.searchResult,false),
      history:pick(history.data.searchResult,true), currentTotal:Number(current.data.numFound)||current.data.searchResult.length,
      historyTotal:Number(history.data.numFound)||history.data.searchResult.length};
  } catch(e) {
    return {error:e?.message==="login" ? "login" : "response"};
  } finally { clearTimeout(timer); }
})()
