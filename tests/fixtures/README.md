# 解析器测试样本（fixtures）

阶段 4 的「解析器抽离 + 单测」需要**真实返回体**做断言。样本放在本目录，文件名固定，测试直接按名读取。

## 命名与格式

| 文件 | 来源 | 说明 |
|---|---|---|
| `portal-home.html` | `https://ehall.nynu.edu.cn/dz2/index.html#/` 门户首页 | 只保留含 `.weeklesson` 课表的那一段 HTML |
| `academic-timetable.html` | `/student/xkjg.ckdgxsxdkchj_data.jsp`（或 `wsxk.xskcb10319.jsp`） | 课表表格，2–3 门课即可 |
| `academic-grades.html` | `/student/xscj.stuckcj_data.jsp` | 成绩报表 HTML 片段 |
| `academic-pyfa.html` | `/taglib/DataTable.jsp?tableId=2508` | 培养方案表格片段 |
| `classroom-free-time.html` | `/kbbp/dykb.fzcjcckkxjsi_data.jsp` | 按时间查空教室结果 |
| `classroom-free-room.html` | `/kbbp/dykb.fjsickkxzcjc_data.jsp` | 按教室看空闲结果 |
| `trajectory-api.json` | 门户个人轨迹接口（`TrajectoryApi`） | 原样 JSON |
| `library-search.json` | `mfindnynu.libsp.cn` 检索接口 | 一页 2–3 条 |
| `library-loan.json` | 借阅 / 借阅历史接口 | 含 1 条在借、1 条历史 |
| `power-balance.json` | `dk.nynu.edu.cn` 余额与用量 | 含 `code`/`data` 外层 |

## 脱敏规则

- 姓名 → `张同学`；学号 / 账号 → `20260001`；身份证、手机号整段删除。
- 宿舍 → `X区N号楼101`；教室编号可以保留真实值（解析依赖格式）。
- Cookie、`Authorization`、`token` 字段整条删除，不要留空字符串占位。
- 成绩分数可以改成别的数字，但**保留**「优秀/良好/中等/及格/不及格」等级样例和重修标记。
- 时间日期保留原格式（`2026-12-11 08:00:00` 这类），只换日期数字。

## 编码

教务（KINGOSOFT）页面是 **GBK**，请**按原始字节保存**成 `.html`，不要转成 UTF-8——编码转换本身就是要测的一环，测试里会按 GBK 解码。
其余（门户、图书馆、电费）返回 UTF-8 JSON 或 UTF-8 HTML，直接保存即可。

如果某个页面拿不到原始字节，只在文件旁加一个同名 `.encoding` 文件写明实际编码（例如 `utf-8`），测试会读它。

## 只给片段也行

完整页面太大没必要。只要能覆盖「表头 + 1~3 行数据 + 分页/合计」这几处，解析器改版时就能立刻定位。
抓取方式见 [教务接口-逆向记录.md](../../docs/教务接口-逆向记录.md) 第 5 节（CDP + `Runtime.evaluate`）。

## 当前状态（2026-12-11 20:58）

已入库的真实样本（由调试包自动落盘 + 脱敏）：

| 文件 | 来源 | 断言 |
|---|---|---|
| `academic-grades.html` | 成绩报表 frame（`xscj.stuckcj_data.jsp`） | 32 门课，学号/姓名已脱敏 |
| `academic-timetable.html` | 教务课表数据页（`showLessonScheduleInfosV14.action`） | `.weeklesson` 单元格与上课时间可解析 |
| `academic-pyfa.html` | 培养方案结果页（`table#keywords`） | 课程行可解析 |

三份都是 **UTF-8 文本**（原始教务页是 GBK，抓取时已在 WebView 里转码），因此旁边各有一个 `.encoding` 文件写着 `utf-8`；测试会优先读它，没有标记的 `academic-*` / `classroom-*` 才按 GBK 解码。

还缺：`classroom-free-time.html`、`classroom-free-room.html`（需要带真实查询参数的空教室数据页）。
