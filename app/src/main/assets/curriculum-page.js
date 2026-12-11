// 培养规划页面（学期切换、缓存、失败态），从 app.js 拆出。

const curriculum = (() => {
  let selected = 0, issue = "";
  const key = account => "nynu-curriculum-v1:" + account;
  const cached = () => validSchoolAccount(activeSchoolAccount) ? readAcademicCache(key(activeSchoolAccount)) : null;
  const semesters = ["大一", "大二", "大三", "大四"].flatMap((year, offset) =>
    [{label:year + "上", offset, half:1}, {label:year + "下", offset, half:2}]);
  function accept(result) {
    const {schoolAccount, curriculum: data} = result || {};
    if (schoolAccount !== activeSchoolAccount || !Number.isInteger(data?.year) || !data.major ||
        !Array.isArray(data.courses) || !data.courses.length || !Array.isArray(data.senior)) {
      throw new Error("培养方案未返回完整结果，请重试");
    }
    localStorage.setItem(key(schoolAccount), JSON.stringify(data));
  }
  function card() {
    if (!nativeApp) return "";
    const data = cached();
    const content = data ? '<div class="today-summary"><strong title="' + esc(data.major) + '">' +
      esc(data.major) + '</strong><small>' + data.year + ' 级 · 四年课程</small></div>' :
      '<p class="today-mini-empty">查看大学四年课程</p>';
    return todayUtilityCard("培养规划", "book", content, "go-curriculum", "查看规划", "", "curriculum");
  }
  function semesterCard(data) {
    const {label, offset, half} = semesters[selected];
    const year = data.year + offset;
    const own = data.courses.filter(row => row.term === year + "-" + half);
    const reference = (data.reference?.length ? data.reference : data.senior || [])
      .filter(row => row.term === (data.seniorYear + offset) + "-" + half);
    const courses = new Map((own.length ? own : reference).map(row => [row.code, row]));
    const source = own.length ? year + "–" + (year + 1) + " 学年 · 本人培养方案" :
      reference.length ? data.seniorYear + " 级同专业参考 · 本校教务培养方案" : "";
    const content = courses.size ? '<ul class="lib-personal-list curriculum-courses">' + [...courses.values()].map(row =>
      '<li><strong>' + esc(row.name) + '</strong><small>' +
      [row.credits ? row.credits + " 学分" : "", row.category, row.method].filter(Boolean).map(esc).join(" · ") +
      '</small></li>').join("") + '</ul>' : '<p class="foot">教务暂未返回这个学期的课程</p>';
    return '<section class="card curriculum-semester"><h2>' + label + '</h2>' +
      (source ? '<p class="foot">' + esc(source) + '</p>' : "") + content + '</section>';
  }
  function page() {
    const data = cached();
    const pending = connection === "curriculum";
    const refresh = refreshButton(data ? "刷新培养规划" : "检索培养规划", "curriculum-refresh",
      {loading:pending, text:data ? "" : "检索"});
    const header = btn("‹ 返回今天", "go-home", "tinybtn academic-back") +
      title("培养规划", data ? esc(data.year + " 级 · " + data.major) : "学校教务平台", '<div class="curriculum-refresh">' + refresh + '</div>');
    const status = pending ? "正在检索教务培养方案…" : issue;
    const statusLine = status ? '<p class="foot" role="status">' + esc(status) + '</p>' : "";
    if (!data) return header + statusLine + (status ? "" : '<div class="card"><p>使用校园账号读取本人主修的培养方案。</p></div>');
    const tabs = '<div class="curriculum-tabs" role="group" aria-label="选择培养规划学期" data-option-group="curriculum-semester">' +
      '<span class="option-pill" aria-hidden="true" hidden></span>' +
      semesters.map(({label}, index) => '<button type="button" class="tinybtn" data-act="curriculum-term-' + index +
        '" aria-pressed="' + (index === selected) + '">' + label + '</button>').join("") + '</div>';
    const note = data.practiceIssue ? '<p class="foot">' + esc(data.practiceIssue) + '</p>' : "";
    return header + tabs + statusLine + note + semesterCard(data);
  }
  function refresh() {
    if (connection) { notice("其他数据正在同步，请稍后检索"); return; }
    if (!validSchoolAccount(activeSchoolAccount)) { openSchoolLogin(); return; }
    issue = "";
    void runAccount("curriculum",null,true);
  }
  function pick(index) {
    if (index === selected) return;
    const restoreFocus = document.activeElement?.dataset.act === "curriculum-term-" + index;
    selected = index;
    render();
    if (restoreFocus) document.querySelector('.curriculum-tabs [aria-pressed="true"]')?.focus({preventScroll:true});
  }
  return {card,page,accept,refresh,reset:() => { selected = 0; issue = ""; },
    missing:() => !cached(), pick, fail:message => { issue = message; },
    forget:account => localStorage.removeItem(key(account))};
})();
