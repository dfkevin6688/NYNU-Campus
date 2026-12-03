// Read list pages only. The caller navigates to official links and owns the course queue.
(previousPage => {
  const host = location.hostname, path = location.pathname.replace(/\/$/, "");
  const official = value => {
    try {
      const url = new URL(value, location.href);
      return url.protocol === "https:" && url.hostname.endsWith(".chaoxing.com") &&
        !url.username && !url.password && !url.port ? url : null;
    } catch { return null; }
  };
  const frameAt = suffix => [...document.querySelectorAll("iframe")]
    .map(frame => official(frame.src))
    .find(url => url?.pathname.replace(/\/$/, "").endsWith(suffix))?.href;
  if (location.protocol!=="https:" || !host.endsWith(".chaoxing.com")) return {error:"学习通页面地址异常"};
  if (/^passport\d*\.chaoxing\.com$/.test(host) ||
      /^(请先登录|登录超时[，,]请重新登录)[！!。]?$/.test(document.body?.innerText.trim() || "")) return {login:true};
  if (host === "i.chaoxing.com" && path === "/base") {
    const courses = frameAt("/visit/interaction");
    return courses ? {open:courses} : {};
  }
  if(path.endsWith("/visit/interaction")){
    const courses=[...document.querySelectorAll("li.course")].filter(c=>c.getClientRects().length && !c.innerText.includes("课程已结束")).map(c=>{
      const link=c.querySelector('a[href*="stucoursemiddle"]');
      const starts = c.innerText.match(/开课时间[：:]\s*(\d{4}-\d{2}-\d{2})/);
      return {starts:starts?.[1] || "",name:c.querySelector(".course-name")?.textContent.trim(),url:link && official(link.href)?.href};
    });
    if(courses.some(c=>!c.name||!c.url))return {error:"有课程的作业入口无法识别"};
    if(courses.length)return {courses};
    if(/暂无课程|还没有课程/.test(document.body.innerText)) return {courses:[]};
    return {};
  }
  if(path.endsWith("/mycourse/stu")){
    const list = frameAt("/work/list");
    if (list) return {open:list};
    const menu=document.querySelector('li[dataname=zy] a');
    if(menu&&!window.__nynuClickedWork){window.__nynuClickedWork=true;menu.click();}
    return {};
  }
  if(path.endsWith("/work/list")){
    const index=Number(document.querySelector("#page .xl-active")?.textContent.trim()||1);
    if (!Number.isSafeInteger(index) || index < 1) return {error:"学习通作业列表的页码无法识别"};
    if(previousPage && index<=previousPage)return {};
    const rows=[...document.querySelectorAll(".bottomList li[data]")];
    if(!rows.length && !document.body.innerText.includes("暂无作业")) return {};
    const pending=[];
    for(const row of rows){
      const status=row.querySelector(".status")?.textContent.trim(), title=row.querySelector(".right-content .overHidden2")?.textContent.trim();
      if(!status||!title)return {error:"学习通作业列表格式发生变化"};
      if(!["未交","未完成","待提交","待重做","打回重做"].includes(status))continue;
      const id=new URL(row.getAttribute("data"),location.href).searchParams.get("workId");
      const time = row.querySelector(".time");
      const due = time?.textContent.trim() || "";
      const deadline = time?.getAttribute("title")?.trim() || "";
      if(/已截止|已结束/.test(due))continue;
      pending.push({title,status,due,deadline,key:id||title,section:document.querySelector(".top-back h2")?.textContent.trim() || ""});
    }
    const more=document.querySelector("#page .xl-nextPage:not(.xl-disabled)");
    return {pending,index,more:!!more};
  }
  return {};
})
