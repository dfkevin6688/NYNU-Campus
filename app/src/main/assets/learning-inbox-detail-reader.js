(() => {
  if (!location.hostname.endsWith(".chaoxing.com") || location.protocol !== "https:") return null;
  const text = document.body?.innerText || "";
  const course = (text + "\n" + (document.title || "")).match(/《([^》]{1,170})》/)?.[1]?.trim() || "";
  const urls = [location.href];
  for (const link of [...document.querySelectorAll("a[href]")].slice(0, 80)) {
    try { urls.push(new URL(link.getAttribute("href"), location.href).href); } catch {}
  }
  let courseId = "", classId = "", workId = "";
  for (const value of urls) {
    let url;
    try { url = new URL(value); } catch { continue; }
    for (const [key, entry] of url.searchParams) {
      const name = key.toLowerCase();
      if (!courseId && (name === "courseid" || name === "course_id")) courseId = entry;
      if (!classId && (name === "classid" || name === "clazzid" || name === "class_id")) classId = entry;
      if (!workId && (name === "workid" || name === "work_id")) workId = entry;
    }
  }
  return {course, courseId, classId, workId, title: document.title, text: text.slice(0, 1000)};
})()
