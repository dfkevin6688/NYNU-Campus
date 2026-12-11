"""Project checks: JS syntax, server syntax, manifest/shortcut wiring, version, error-report contract.

Usage: python tools/verify.py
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
    return subprocess.run(command, cwd=ROOT, capture_output=True, text=True)


def main():
    assets = sorted(name for name in os.listdir(os.path.join(ROOT, "app/src/main/assets"))
                    if name.endswith(".js"))
    for name in assets:
        result = run(["node", "--check", os.path.join("app/src/main/assets", name)])
        check(f"js syntax {name}", result.returncode == 0, result.stderr.strip()[:200])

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
    check("openShortcutPage", "window.openShortcutPage" in app_js)
    check("error report hook", "maybeReportSyncError" in app_js)
    check("sync timings panel", "showSyncTimings" in app_js)
    check("auto sync disabled for water", "water.refreshToday();" not in app_js)

    server = read("server/campus_service.py")
    check("error_reports table", "CREATE TABLE IF NOT EXISTS error_reports" in server)
    check("error-report route", '"/v1/error-report"' in server)
    check("errors admin page", "def errors_page" in server)

    java_sync = read("app/src/main/java/cn/nynu/campusdemo/AccountSync.java")
    check("session reuse", "reusedSession = hasSchoolSession();" in java_sync)
    check("adaptive polling", "elapsed < 2500" in java_sync)
    check("campus probe", "campusReachable" in java_sync)
    check("browser cache mode", "LOAD_CACHE_ELSE_NETWORK" in java_sync)

    print()
    if failures:
        print(f"{len(failures)} check(s) failed")
        return 1
    print(f"all checks passed ({len(assets)} js files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
