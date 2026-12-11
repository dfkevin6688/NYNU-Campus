// 首页卡片编排（顺序、今日课程卡、home 渲染入口），从 app.js 拆出。

function homeCardOrder() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(HOME_CARD_ORDER_KEY) || "[]"); } catch {}
  const order = Array.isArray(saved) ? saved.filter(id => typeof id === "string") : [];
  return [...new Set([...order, ...HOME_CARD_DEFAULT])];
}

function orderHomeCards(cards) {
  const available = new Map(cards.filter(card => card.html).map(card => [card.id, card]));
  const ordered = homeCardOrder().map(id => available.get(id)).filter(Boolean);
  const seen = new Set(ordered.map(card => card.id));
  return ordered.concat(cards.filter(card => card.html && !seen.has(card.id)));
}

function saveHomeCardOrder(list) {
  try {
    localStorage.setItem(HOME_CARD_ORDER_KEY, JSON.stringify(
      [...list.querySelectorAll("[data-card]")].map(card => card.dataset.card)));
  } catch {}
}

function home() {
  const today = zhDate();
  const w = usePersonal ? activePersonalWeek() : 0;
  const minutes = clockMinutes();
  const plan = todayLessonPlan(today,w,minutes);
  const tasks = activeTasks();
  const due = tasks.filter(t => t.hot).length;
  const hours = Math.floor(minutes / 60);
  const greeting = hours < 11 ? "早上好" : hours < 14 ? "中午好" : hours < 18 ? "下午好" : "晚上好";
  const stats = [
    [plan.available ? plan.rows.length : "—", "今日课程", "go-grid"],
    [homework ? tasks.length : "—", "待做作业", "go-tasks"],
    [homework ? due : "—", "今天截止", "due-today"],
  ];
  return title(greeting + "，南师同学") +
    (nativeApp && !validSchoolAccount(activeSchoolAccount) ? btn("登录校园账号", "school-login", "tinybtn academic-back") : "") +
    '<div class="metrics">' +
    stats.map(([n,label,action]) => '<button data-act="' + action +
      '"><b>' + n + '</b><span>' + label + '</span></button>').join("") + '</div>' +
    todayCoursesCard(plan,w) +
    '<div class="today-sidecards">' + orderHomeCards([
      {id: "power", html: dormPower.card()},
      {id: "homework", html: todayHomeworkCard(tasks)},
      {id: "water", html: waterEntry()},
      {id: "ujing", html: ujingEntry()},
      {id: "dryer", html: dryerEntry()},
      {id: "ac", html: window.acCard ? window.acCard() : ""},
      {id: "library", html: libraryEntry()},
      {id: "grades", html: todayUtilityCard("成绩查询", "chart", '<p class="today-mini-empty">本学期和历史成绩</p>',
        "grades", "查看成绩", "", "grades")},
      {id: "trajectory", html: trajectory.card()},
      {id: "curriculum", html: curriculum.card()},
      {id: "classroom", html: classrooms.card()},
    ]).map(card => card.html).join("") + '</div>';
}
