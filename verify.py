"""Project checks: JS syntax, parser unit tests, server syntax, manifest/shortcut wiring, version, error-report contract.

Usage: python verify.py
Exit code 0 means everything passed.
"""
import io
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
failures = []


def check(label, condition, detail=""):
    if condition:
        print(f"PASS  {label}")
    else:
        failures.append(label)
        print(f"FAIL  {label} {detail}")


def read(relative):
    return io.open(os.path.join(ROOT, relative), encoding="utf-8").read()


def run(command):
    # Node 和 Python 都按 UTF-8 输出，Windows 默认用本地代码页解码会把 ℹ/中文变成乱码。
    return subprocess.run(command, cwd=ROOT, capture_output=True, text=True,
                          encoding="utf-8", errors="replace")


def main():
    assets = sorted(name for name in os.listdir(os.path.join(ROOT, "app/src/main/assets"))
                    if name.endswith(".js"))
    for name in assets:
        result = run(["node", "--check", os.path.join("app/src/main/assets", name)])
        check(f"js syntax {name}", result.returncode == 0, result.stderr.strip()[:200])

    # 阶段 4：解析器 / 学期规则单测（合成样本必跑，真实抓包有则跑）
    test_files = sorted(os.path.join("tests", name) for name in os.listdir(os.path.join(ROOT, "tests"))
                        if name.endswith(".test.js"))
    result = run(["node", "--test"] + test_files)
    output = (result.stdout or "") + (result.stderr or "")
    counts = dict(re.findall(r"[ℹ#]\s*(tests|pass|fail|skipped|cancelled)\s+(\d+)", output))
    check("JS tests", result.returncode == 0 and counts.get("fail", "1") == "0",
          re.sub(r"\s+", " ", output.strip().splitlines()[-1] if output.strip() else "")[:200])
    if counts:
        print("      tests={} pass={} fail={} skipped={}".format(
            counts.get("tests", "0"), counts.get("pass", "0"), counts.get("fail", "0"),
            counts.get("skipped", "0")))

    result = run([sys.executable, "-m", "py_compile", os.path.join("server", "campus_service.py")])
    check("server syntax", result.returncode == 0, result.stderr.strip()[:200])

    gradle = read("app/build.gradle")
    code = re.search(r"versionCode\s+(\d+)", gradle)
    name = re.search(r"versionName\s+'([^']+)'", gradle)
    check("version code >= 54", bool(code) and int(code.group(1)) >= 54, code.group(0) if code else "missing")
    check("version name >= 0.6", bool(name) and name.group(1) >= "0.6", name.group(1) if name else "missing")

    manifest = read("app/src/main/AndroidManifest.xml")
    check("shortcut meta-data", 'android.app.shortcuts' in manifest)
    check("shortcut intent-filter", 'cn.nynu.campusdemo.SHORTCUT' in manifest)

    shortcuts = read("app/src/main/res/xml/shortcuts.xml")
    for page in ("water", "library", "ac"):
        check(f"shortcut {page}", f'android:value="{page}"' in shortcuts)

    app_js = read("app/src/main/assets/app.js")
    actions_js = read("app/src/main/assets/actions.js")
    diagnostics_js = read("app/src/main/assets/diagnostics.js")
    check("openShortcutPage", "window.openShortcutPage" in actions_js)
    check("error report hook", "maybeReportSyncError" in diagnostics_js)
    check("sync timings panel", "showSyncTimings" in diagnostics_js)
    check("auto sync disabled for water", "water.refreshToday();" not in app_js)

    server = read("server/campus_service.py")
    check("error_reports table", "CREATE TABLE IF NOT EXISTS error_reports" in server)
    check("error-report route", '"/v1/error-report"' in server)
    check("errors admin page", "def errors_page" in server)

    java_sync = read("app/src/main/java/cn/nynu/campusdemo/AccountSync.java")
    check("session reuse (0.5.7 semantics)", "reusedSession = password.isEmpty() && hasSchoolSession();" in java_sync)
    check("adaptive polling", "elapsed < 2500" in java_sync)
    check("campus probe", "campusReachable" in java_sync)
    check("browser cache mode", "LOAD_CACHE_ELSE_NETWORK" in java_sync)

    # 阶段 4：解析器只留一份，读者脚本必须经由 parsers.js 注入
    parsers = read("app/src/main/assets/parsers.js")
    check("parser module", "var NYNUParsers = (function () {" in parsers)
    check("parsers exported to node", "module.exports = NYNUParsers" in parsers)
    portal_reader = read("app/src/main/assets/portal-reader.js")
    check("portal reader uses parsers", "P.lessonTime(record.time" in portal_reader)
    check("portal reader drops local time parser", "function parseTime(" not in portal_reader)
    academic_reader = read("app/src/main/assets/academic-reader.js")
    check("academic reader uses parsers", "P.gradeReport(result, account)" in academic_reader)
    for stale in ("function parseReport(", "function availableClassrooms(", "function classroomPeriods("):
        check(f"academic reader drops {stale.strip()}", stale not in academic_reader)
    check("AccountSync injects parsers", 'asset("parsers.js")' in java_sync)
    portal_activity = read("app/src/main/java/cn/nynu/campusdemo/PortalActivity.java")
    check("PortalActivity injects parsers", 'readAsset(this, "parsers.js")' in portal_activity)

    # P0：统一网络层（Http）。路由仍归业务类，这里只查「出口是否唯一」。
    http = read("app/src/main/java/cn/nynu/campusdemo/Http.java")
    check("http helper", "final class Http" in http)
    check("http timeouts", "CONNECT_TIMEOUT = 8000" in http and "READ_TIMEOUT = 15000" in http)
    check("http retries GET once", "attempt < 2" in http)
    check("http injects webview cookies", "CookieManager.getInstance().getCookie" in http)
    for name in ("LibraryApi", "TrajectoryApi", "IlifeApi", "UjingApi", "CampusNetwork"):
        source = read(f"app/src/main/java/cn/nynu/campusdemo/{name}.java")
        check(f"{name} uses http helper", "Http.open(" in source or "Http.getText(" in source or "Http.postText(" in source)

    # 改动记录：只在本地存在时校验（这份文件不随仓库发布）
    changelog_path = "CHANGELOG.md"
    if os.path.isfile(changelog_path):
        changelog = open(changelog_path, encoding="utf-8").read()
        entries = [line for line in changelog.splitlines() if line.startswith("## 20")]
        check("CHANGELOG has entries", len(entries) > 0)
        dates = [line[3:13] for line in entries]
        check("CHANGELOG newest first", all(dates[i] >= dates[i + 1] for i in range(len(dates) - 1)))
        check("CHANGELOG entry has verify line", "验证：" in changelog)
    else:
        print("SKIP  CHANGELOG 不在仓库里，跳过改动记录检查")
    # 密码保存：默认开启，只在失效时清密文
    vault = read("app/src/main/java/cn/nynu/campusdemo/LearningVault.java")
    check("vault forgetPassword keeps remember", "synchronized boolean forgetPassword()" in vault)
    check("MainActivity clearSchoolPassword", "boolean clearSchoolPassword()" in read("app/src/main/java/cn/nynu/campusdemo/MainActivity.java"))
    check("AccountSync clears only on rejection", "host.clearSchoolPassword()" in read("app/src/main/java/cn/nynu/campusdemo/AccountSync.java"))
    check("remember defaults on", "rememberDefault(" in read("app/src/main/assets/account-flow.js"))
    # 阶段 4：基类覆盖面（三个同步类 + 收件箱）
    inbox = read("app/src/main/java/cn/nynu/campusdemo/LearningInbox.java")
    check("LearningInbox extends base", "class LearningInbox extends WebViewSyncBase" in inbox)
    check("LearningInbox drops local reader", "private String asset(" not in inbox)
    check("LearningInbox uses base close", "super.close()" in inbox)
    portal = read("app/src/main/java/cn/nynu/campusdemo/PortalActivity.java")
    check("PortalActivity reuses base asset reader", "WebViewSyncBase.readAsset(this," in portal)
    check("PortalActivity drops local reader", "private String readAsset(" not in portal)
    # 阶段 4：同步基类
    base = read("app/src/main/java/cn/nynu/campusdemo/WebViewSyncBase.java")
    check("sync base class", "abstract class WebViewSyncBase" in base)
    check("sync base injects parsers", 'asset("parsers.js")' in base)
    account_sync = read("app/src/main/java/cn/nynu/campusdemo/AccountSync.java")
    check("AccountSync extends base", "final class AccountSync extends WebViewSyncBase" in account_sync)
    # 0.6.1 修复：校园网判据必须保留「VPN 传输下的校园 DNS/地址」，否则校园网 + 代理会误走 VPN 门户。
    check("校园网判据（校园 DNS/地址优先）", "reachable && (networkState.campus || !networkState.vpn)" in account_sync)
    net_helper = read("app/src/main/java/cn/nynu/campusdemo/CampusNet.java")
    check("CampusNet detects vpn", "TRANSPORT_VPN" in net_helper)
    check("CampusNet checks campus dns", "211.84." in net_helper)
    check("AccountSync uses CampusNet", "CampusNet.inspect(host)" in account_sync)
    check("network state permission", "ACCESS_NETWORK_STATE" in read("app/src/main/AndroidManifest.xml"))
    check("校内兜底回退（VPN 门户进不去时走校内入口）", "openSchoolCampusFallback()" in account_sync
          and "campusReachable(true)" in account_sync)
    check("校内入口失败可回退 VPN 门户", "fallbackSchoolPortal()" in account_sync)
    check("CAS 提交后 401 继续读页面", "path.endsWith(\"/authserver/login\")" in account_sync
          and "submitted != 0" in account_sync)
    check("AccountSync drops local asset reader", "private String asset(" not in account_sync)
    check("AccountSync uses base handler", "callbacks." in account_sync and "Handler handler" not in account_sync)
    library_page = read("app/src/main/assets/library-page.js")
    check("图书馆二次检索不被旧缓存覆盖", "searchActive" in library_page and "if (searchActive || state.items.length) return;" in library_page)
    sheets_page = read("app/src/main/assets/sheets-page.js")
    check("弹层关闭有超时兜底", "setTimeout(finish, 350)" in sheets_page)
    timetable_css = read("app/src/main/assets/style.css")
    check("课表大字体排版上限", "--tt-cap:" in timetable_css and "--tt-axis:" in timetable_css)
    for name in ("TrajectorySync", "LibrarySync"):
        source = read(f"app/src/main/java/cn/nynu/campusdemo/{name}.java")
        check(f"{name} extends base", f"final class {name} extends WebViewSyncBase" in source)
        check(f"{name} drops local asset reader", "InputStreamReader" not in source)

    # 阶段 4：app.js 模块化（第一批：学期/课程名/倒计时规则）
    courses = read("app/src/main/assets/courses.js")
    check("course module", "function semesterLabel(" in courses)
    for name in ("semesterLabel", "courseNameKey", "semesterAssignments", "homeworkCountdown"):
        check(f"app.js no longer defines {name}", f"function {name}(" not in app_js)
    check("index.html loads courses.js", '<script src="courses.js"></script>' in read("app/src/main/assets/index.html"))
    check("courses.js before app.js",
          read("app/src/main/assets/index.html").index('<script src="courses.js">')
          < read("app/src/main/assets/index.html").index('<script src="app.js">'))

    # 阶段 4：按页面拆出的模块。每块都要在 index.html 里排在 app.js 之前，
    # 且原来的定义不能再留在 app.js 里（否则两份实现会悄悄分叉）。
    index = read("app/src/main/assets/index.html")
    app_index = index.index('<script src="app.js">')
    page_modules = {
        "power-page.js": ("const dormPower = (() => {", "const dormPower = (() => {"),
        "library-page.js": ("const library = (() => {", "const library = (() => {"),
        "library-personal-page.js": ("const libraryPersonal = (() => {", "const libraryPersonal = (() => {"),
        "trajectory-page.js": ("const trajectory = (() => {", "const trajectory = (() => {"),
        "curriculum-page.js": ("const curriculum = (() => {", "const curriculum = (() => {"),
        "profile-page.js": ("function profileRow(", "function profileRow("),
        "tasks-page.js": ("function taskGroups(", "function taskGroups("),
        "home-page.js": ("function home(", "function home("),
        "schedule-page.js": ("function timetableDate(", "function timetableDate("),
    }
    for filename, (marker, app_pattern) in page_modules.items():
        source = read(f"app/src/main/assets/{filename}")
        check(f"{filename} extracted", marker in source)
        check(f"app.js drops {filename} block", app_pattern not in app_js)
        tag = f'<script src="{filename}"></script>'
        check(f"index.html loads {filename}", tag in index)
        if tag in index:
            check(f"{filename} before app.js", index.index(tag) < app_index)

    print()
    if failures:
        print(f"{len(failures)} check(s) failed")
        return 1
    print(f"all checks passed ({len(assets)} js files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
