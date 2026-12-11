// 待办页面（分组、列表、空状态），从 app.js 拆出。

function taskGroups(all) {
  return [
    ["all", "全部", all],
    ["today", "今天截止", all.filter((t) => t.hot)],
    ["later", homework ? "其余待办" : "稍后截止", all.filter((t) => !t.hot)],
  ];
}
function tasks() {
  const fullSearch = nativeApp && learningConnected && !connection;
  const fullButton = fullSearch ? '<button class="tinybtn task-full-search" ' +
    'data-act="sync-homework-full" title="逐门检查学习通未结束课程，课表漏课或名称不同时使用。">全量查找</button>' : "";
  const heading = title("待办", "学习通 · 本学期", fullButton);
  if (!homework || !learningConnected) return heading + syncEmpty("chaoxing");
  const all = activeTasks();
  const groups = taskGroups(all);
  return (
    heading + '<div class="assignment-tools">' +
    swipeFilters(groups.map(([id, label, items]) => [id, label + " " + items.length]), taskFilter, "filter-") +
    refreshButton("刷新作业", "sync", {loading:homeworkBusy, disabled:!!connection, style:"theme-switch"}) +
    "</div>" +
    swipeViewport(taskContent(taskFilter, all, groups), true)
  );
}
function taskContent(filter, all = activeTasks(), groups = taskGroups(all)) {
  const visible = groups.find((g) => g[0] === filter)[2];
  return (
    visible
      .map(
        (
          t,
        ) => `<button class="card row assignment" data-act="task-${t.id}"><span class="assignment-top"><b>${esc(t.course)}</b><span class="tag ${t.hot ? "red" : ""}">${esc(t.tag)}</span></span>
    <strong>${esc(t.title)}</strong><span class="assignment-bottom"><small>${esc(t.due)}</small><span>查看详情 ›</span></span></button>`,
      )
      .join("") +
    (visible.length
      ? ""
      : '<div class="card empty">' +
        (liveWork && !homework
          ? "登录后查看待做作业"
          : homework && (!personal || personal.startOfTerm !== termStart(zhDate())) && !all.length
            ? "暂无已确认属于本学期的待办"
            : "这个时间段没有待做作业") +
        "</div>")
  );
}
