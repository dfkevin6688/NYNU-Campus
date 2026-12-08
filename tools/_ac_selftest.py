"""Compile the Gree IR encoder against android.jar stubs and assert known-good output."""
import os
import shutil
import subprocess
import sys
import tempfile

sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"C:\Users\mkw\Desktop\NYNU-Campus"
SRC = os.path.join(ROOT, r"app\src\main\java\cn\nynu\campusdemo\AcIr.java")
SDK_JAR = (r"C:/Users/mkw/Documents/Codex/2026-11-30/"
           r"https-github-com-star-10086-buct/work/android/sdk/platforms/android-35/android.jar")

RUNNER = """package cn.nynu.campusdemo;
public final class Runner {
  static int failures = 0;
  static String hex(byte[] s) {
    StringBuilder b = new StringBuilder();
    for (byte v : s) { if (b.length() > 0) b.append(' '); b.append(String.format("%02X", v & 0xFF)); }
    return b.toString();
  }
  static void check(String name, boolean ok, String detail) {
    if (ok) { System.out.println("PASS " + name); }
    else { failures++; System.out.println("FAIL " + name + " -> " + detail); }
  }
  public static void main(String[] args) {
    byte[] g = AcIr.greeState(1, 0, 26, true, 1, 0, 0, true, AcIr.GREE_LIGHT, 0);
    int[] gp = AcIr.greePattern(g);
    check("gree 26C cool state", hex(g).equals("49 0A 60 50 01 20 00 D0"), hex(g));
    check("gree power off state", hex(AcIr.greeState(0, 0, 25, false, 1, 0, 0, true, AcIr.GREE_LIGHT, 0))
        .equals("40 09 60 50 01 20 00 30"), "off");
    check("gree pattern length", gp.length == 142, "" + gp.length);
    check("gree header 9000/4500", gp[0] == 9000 && gp[1] == 4500, gp[0] + "/" + gp[1]);
    byte[] gb = AcIr.greeState(1, 0, 26, true, 1, 0, 1, true, AcIr.GREE_LIGHT, 0);
    int sumB = 10 + (gb[0] & 0xF) + (gb[1] & 0xF) + (gb[2] & 0xF) + (gb[3] & 0xF)
        + ((gb[4] >> 4) & 0xF) + ((gb[5] >> 4) & 0xF) + ((gb[6] >> 4) & 0xF);
    check("gree checksum B covers byte4-6 high nibbles",
        (gb[7] & 0xF0) == ((sumB & 0xF) << 4) && (gb[7] & 0xF0) == 0xF0, hex(gb));
    check("gree variant A differs from B",
        !hex(AcIr.greeState(1, 0, 26, true, 1, 0, 0, true, AcIr.GREE_LIGHT, 0))
        .equals(hex(AcIr.greeState(1, 0, 26, true, 1, 0, 1, true, AcIr.GREE_LIGHT, 0))), "same");
    check("gree YAA clears ModelA bit",
        (AcIr.greeState(1, 0, 26, true, 1, 0, 0, false, AcIr.GREE_LIGHT, 0)[2] & 0x40) == 0, "bit6 set");
    check("gree turbo sets byte2 bit4",
        (AcIr.greeState(1, 0, 26, true, 1, 0, 0, true, AcIr.GREE_LIGHT | AcIr.GREE_TURBO, 0)[2] & 0x10) != 0, "no turbo");
    check("gree display inside",
        (AcIr.greeState(1, 0, 26, true, 1, 0, 0, true, AcIr.GREE_LIGHT, AcIr.GREE_DISPLAY_INSIDE)[5] & 0x03) == 2, "bits");
    check("gree swing down fixed", (AcIr.greeState(1, 0, 26, true, 6, 0, 0, true, AcIr.GREE_LIGHT, 0)[4] & 0x0F) == 6, "vane");
    check("gree swing up range sets auto bit",
        (AcIr.greeState(1, 0, 26, true, 11, 0, 0, true, AcIr.GREE_LIGHT, 0)[0] & 0x40) != 0, "no auto bit");
    check("gree swing H max right", (AcIr.greeState(1, 0, 26, true, 1, 6, 0, true, AcIr.GREE_LIGHT, 0)[4] >> 4) == 6, "h");
    check("gree undefined swing 8 falls back to auto",
        (AcIr.greeState(1, 0, 26, true, 8, 0, 0, true, AcIr.GREE_LIGHT, 0)[4] & 0x0F) == 1, "fallback");
    check("gree sleep sets byte0 bit7",
        (AcIr.greeState(1, 0, 26, true, 1, 0, 0, true, AcIr.GREE_LIGHT | AcIr.GREE_SLEEP, 0)[0] & 0x80) != 0, "no sleep");
    System.out.println(failures == 0 ? "ALL PASS" : failures + " FAILED");
    if (failures > 0) System.exit(1);
  }
}
"""


def main() -> int:
    work = tempfile.mkdtemp(prefix="acir-")
    pkg = os.path.join(work, "cn", "nynu", "campusdemo")
    os.makedirs(pkg)
    with open(os.path.join(pkg, "AcIr.java"), "w", encoding="utf-8", newline="") as fh:
        fh.write(open(SRC, encoding="utf-8").read())
    with open(os.path.join(pkg, "Runner.java"), "w", encoding="utf-8", newline="") as fh:
        fh.write(RUNNER)
    out = os.path.join(work, "out")
    result = subprocess.run(
        ["javac", "-encoding", "UTF-8", "-cp", SDK_JAR, "-d", out,
         os.path.join(pkg, "AcIr.java"), os.path.join(pkg, "Runner.java")],
        capture_output=True, text=True)
    if result.returncode != 0:
        print(result.stdout, result.stderr)
        return 1
    run = subprocess.run(["java", "-cp", out + os.pathsep + SDK_JAR, "cn.nynu.campusdemo.Runner"],
                         capture_output=True, text=True)
    print(run.stdout or run.stderr)
    shutil.rmtree(work, ignore_errors=True)
    return run.returncode


if __name__ == "__main__":
    raise SystemExit(main())
