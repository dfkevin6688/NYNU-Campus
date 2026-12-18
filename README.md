# 南师一览

> [!WARNING]
> **本仓库已停止维护（Deprecated / Archived）。** 旧 Java/WebView 0.6.x 线不再更新，也不再接收问题反馈，仅保留作历史存档。
>
> **新项目（0.7.0 Kotlin + Jetpack Compose 原生版）已迁移到新仓库：[dfkevin6688/NYNU-Campus-Kotlin](https://github.com/dfkevin6688/NYNU-Campus-Kotlin)**
> 请前往新仓库查看最新说明、源码、构建方式与问题反馈。

南师一览是一款面向南阳师范学院学生的轻量 Android 校园工具。打开「今天」就能看到下一节课、近期作业、宿舍剩余电量和图书馆入口，不用在教务系统、学习通和几个校园站点之间来回切换。

这是一个用 Vibe Coding 方式做出来的个人项目，开发中使用 ChatGPT 6.2Astra,sol , DeepSeek V4.1(1017) 辅助实现、调试和迭代。本项目不是学校、学习通或图书馆的官方应用。课表、考试、成绩、作业要求、宿舍余额和图书到期日以官方平台为准。

本人才疏学浅，计算机基础很薄弱，本项目依靠 AI 构建。0.5 版本已基本覆盖大多数场景，使用 ChatGPT 6.2Astra / 6.2sol、DeepSeek v4.1flash(1017) 辅助；0.6 重构了底层并拆分了主文件逻辑。服务端目前是阿里云双核 1g 轻量应用型服务器，曾在 600 人同时各看 6 张图片的场景中完成测试，P95 约 2.4 秒；持续访问时的容量还要结合实际负载评估。

## 主要功能

- **今天**：下一节课、开课倒计时、学习待办，以及喝水、洗衣、宿舍电量和图书馆入口。
- **课表**：左右滑动换周，支持回到本周，课表字号和课程卡片圆角可单独调整。
- **喝水**：接入慧生活扫码接水，查看今日消费、积分和签到记录。
- **U净洗衣**：收藏洗衣机并查看空闲/占用；支付时拉起支付宝小程序，已支付订单可返回支付宝启动，首页显示洗衣剩余时间。
- **吹风机**：打开支付宝扫一扫识别吹风机二维码，设备和费用由支付宝侧完成。
- **学习通待办**：同步作业，可手动选择要同步的课程。课程名不一致可以手选补充，也可以手动全量查找。
- **教务查询**：查看考试安排、成绩、按学期划分的培养规划，并在「我的」里按需手动同步课表。
- **空教室**：按时间找空教室，或按校区、楼栋、教室查看某一周的空闲节次。本学期的教务筛选项已内置，点「查询」后读取学校最新结果。
- **行为轨迹**：从学校门户同步个人记录，按日期折叠查看。
- **宿舍电量**：按校区、楼栋、房间选择自己的宿舍，显示剩余电量（度）和变化趋势，并根据读数增加推算充值记录。
- **格力空调遥控**：支持温度、模式、风速、扫风和屏显设置。发送遥控指令需要手机支持红外发射。
- **图书馆**：默认是馆藏检索，可以查某本书有没有、有几本、在哪些馆藏地；「我的图书馆」单独进入、手动同步，查看在借、到期日和借阅历史。
- **咪咪档案**：校园猫公开档案，支持搜索、详情、照片墙、点赞、关注、上传公审、信息纠错和排行榜，不登录也能浏览。
- **进度反馈**：「我的 → 进度反馈」提交新增功能、改进建议或问题，最多 500 字。

维护文档包括 [开发规范](开发规范.md)、[JS ↔ 原生接口契约](docs/JS-原生接口契约.md)、[接口总览](docs/接口总览.md) 和 [青果教务接入记录](docs/教务接口-逆向记录.md)。

## 项目结构

前端是 Android WebView 里的 HTML/CSS/JS，解析规则与页面逻辑全部在 `app/src/main/assets/`；原生只负责系统能力和同步内核。

```text
app/src/main/assets/          前端（49 个 JS，约 1.5 万行，第三方 jsqr 另计）
  parsers.js                  教务/门户解析规则，纯函数
  courses.js                  学期、课程名、作业倒计时规则
  app.js                      全局状态与启动引导（模块中枢，约 830 行）
  *-page.js                   各页面：今天/课表/待办/我的/电费/图书馆/轨迹/培养方案/登录…
  cats.js / classroom.js      猫咪档案、空教室
  ujing.js / water.js         洗衣、喝水
  actions.js                  全局事件与 data-act 分派
  diagnostics.js              同步耗时面板、错误上报
  style.css                   全部样式（约 3,100 行）
app/src/main/java/…/          原生（25 个 Java，约 7,000 行）
  MainActivity.java           JS 桥（CampusAccount，47 个方法）
  AccountSync.java            校园/学习通同步状态机
  WebViewSyncBase.java        同步基类：建/挂/注入/关闭 WebView
  Http.java                   统一网络出口（超时、重试、Cookie）
  CampusNet.java              校园网判定（非 VPN + 校内域名可达）
  LearningVault.java          凭据加密存储（AndroidKeyStore）
  *Api.java                   图书馆 / 轨迹 / 洗衣 / 喝水 / 自建服务客户端
server/                       自建服务端（Python + SQLite + Nginx）
tests/ + verify.py            解析器、课程规则、页面启动与导航测试，工程自检
```

约定：新页面按 `*-page.js` 切分并在 `index.html` 里排在 `app.js` 之前；原生网络请求一律走 `Http`，不要在业务类里直接 `openConnection`。


## 咪咪档案

「咪咪」是独立的校园猫档案页，不需要登录校园账号。

- 收录校园猫档案，按在校、已领养、失踪、待确认分类。
- 支持搜索猫名或别名，查看简介、照片数、上传照片和纠错。
- 照片墙首屏 6 张，滚动继续加载；网格使用 360px WebP，点开后加载 1080px WebP。
- 在校猫排行榜每台设备每天 5 票，可取消；同一只猫每天只能投一次，票必须投给不同猫。
- 公审按照片认猫、介绍修改和信息纠错分组。左右滑动浏览同类待审，滑过表示暂不表态。照片参考照首批最多 6 张，滚动到末尾自动加载。
- 信息纠错同样进入公审；通过后可自动应用正确名字、状态，错误照片会被移除并自动换下一张封面，变更写入后台记录。
- 管理员可在详情页右上角「管理」新增猫、修改状态和介绍；后台可查看公审、纠错和变更记录。
- 大图左右滑动，按滑动方向预取下一张；查看原图和保存原图分开。
- 照片可点赞。相册按审核时间从新到旧排列，支持稳定分页。
- 新增照片会在卡片上显示「新增 N 张」，详情里跨页标「新」。
- 猫名旁的星标可关注，列表有「关注」筛选；关注和已读记录保存在本机。
- 投稿可选择单只或多只猫。合照可以标记还有猫咪待确认，每只猫的关联分别公审。管理员可以直接编辑已有照片的猫咪关联。
- 设备码由本机 Android ID 和安装包派生；正式版覆盖更新保持一致，卸载重装、清除数据、换签名或系统 Android ID 变化时可能重新生成。

## 自建服务端

不想使用公共服务器时，可以按 [server/README.md](server/README.md) 在空 Ubuntu 服务器上部署自己的服务：

```bash
cd server
sudo DOMAIN=cat.example.com bash deploy.sh
```

包含服务端源码、systemd、Nginx、环境变量示例和 OTA 清单说明。部署后构建时指定自己的地址：

```bash
./gradlew assembleRelease -PnynuServiceOrigin=https://cat.example.com/nynu
```

## 首次登录

首次打开会进入校园账号登录页，也可以从底栏「我的」进入，选择学校账号或学习通。填写账号和密码时可直接勾选「记住密码」。宿舍电量在进入首页后从「宿舍电量」卡片选择；学习通在「我的」里单独连接；馆藏检索不需要登录，「我的图书馆」按需手动同步。

## 界面截图

以下为 0.5.6 统计修订版的界面截图。课程、待办和猫咪档案均为演示数据。

<p>
  <img src="docs/images/today-demo.png" alt="今天：课程、待办和校园服务" width="235">
  <img src="docs/images/timetable-demo.png" alt="课表：按周查看课程" width="235">
  <img src="docs/images/tasks-demo.png" alt="待办：查看同步到的作业" width="235">
</p>

<p>
  <img src="docs/images/cats-list-demo.png" alt="咪咪：校园猫档案列表" width="235">
  <img src="docs/images/cats-detail-demo.png" alt="咪咪：猫咪详情、照片墙和关注" width="235">
  <img src="docs/images/cats-viewer-demo.png" alt="咪咪：大图浏览、点赞和查看原图" width="235">
</p>

## 版本与兼容性

当前版本为 **[0.6.2](https://github.com/dfkevin6688/NYNU-Campus/releases/tag/v0.6.2)**（`versionCode 56`），最低支持 Android 8.0（API 26）。可在「我的 → 检查更新」升级，也可[下载签名 APK](https://github.com/dfkevin6688/NYNU-Campus/releases/download/v0.6.2/nynu-campus-0.6.2-56.apk) 覆盖安装。

修复校园网 + 代理下的教务登录：0.6 重构引入的「非 VPN 才走校内入口」判据会让校园网里的登录误走 VPN 门户并收到 HTTP 401，现改为阻塞探测、优先认校园 DNS/地址，并在 VPN 门户与校内入口之间双向回退；统一认证提交后返回的 401 不再被当成页面加载失败。修复图书馆第二次检索被旧缓存覆盖、错误提示弹层点「暂不」后关不掉。课表在系统大字体 + 多天有课时重新排版：顶栏标题与按钮有字号临界值、按钮与标题块垂直居中、日期头与课程列对齐、周六周日都有课时 7 列不重叠。`cats.js` 由 3,263 行拆成 9 个模块（`cats.js` 641 行）。

0.6 是一次以工程结构为主的版本：`app.js` 从 4,052 行拆成 16 个页面模块（现在 833 行）、解析规则独立成带单测的 `parsers.js`、原生新增统一网络层 `Http` 与同步基类 `WebViewSyncBase`。行为上修掉了「会话过期被误判成学号缺失」「图书馆同步卡死」「登录后立刻掉线」三处老问题，并把校内直连的判定改成「非 VPN 且校内教务域名可达」。凭据保存改为默认勾选，只有密码真的失效才要求重新输入。

统计修订版在用户主动开启使用统计后，记录空教室和空调遥控的模块打开次数。

正式版沿用包名 `cn.nynu.campusdemo` 和原签名，从旧版覆盖安装可保留本机数据。

## 隐私与数据

- 「记住密码」默认勾选，可以随时在「我的 → 登录设置」关掉（关掉会删除本机密文）。使用密码登录成功后，凭据用 Android Keystore 管理的密钥加密保存在本机；密码在学校侧被改掉时，App 只清除密文并要求重新输入，不会静默失败也不会清空账号。
- 使用统计默认关闭，可在「我的」里自愿开启。统计按设备码识别，不按学号统计学生人数；统计上报不包含账号密码、登录凭据、课表、成绩、作业内容、宿舍电量或借阅记录。
- 校园账号、学习通和图书馆的请求直接与对应官方站点通信，项目自建服务不是它们的登录代理。
- 进度反馈是你主动发送的文本，与统计开关无关，只有构建时配置了相应服务才能送达。请勿在反馈中填写个人信息。
- 本仓库的默认构建不连接统计、反馈和更新服务器。需要这些能力的构建可通过 `-PnynuServiceOrigin=https://your-domain.example` 配置兼容的 HTTPS 服务。服务端位于 `server/`。

## 从源码构建

本项目使用 Java 和 Android WebView（HTML、CSS、JavaScript）。需要 JDK 17、Android SDK Platform 35，以及相应的 Build Tools。

Windows：

```powershell
.\gradlew.bat assembleDebug
```

Linux / macOS：

```bash
./gradlew assembleDebug
```

调试 APK 输出到 `app/build/outputs/apk/debug/app-debug.apk`。首次构建需下载 Gradle 和依赖。调试 APK 仅供本地测试，不作为正式更新包。

加上 `-PnynuDebuggable=true` 可以构建**保留 WebView 调试的正式包**（同签名，可覆盖安装），用于真机抓 `chrome://inspect` 与 `logcat` 里的 `NYNU-SYNC` 日志。

## 自检

本地验证使用 Python 3 和 Node.js 24。首次检出时，如果没有安装 jsdom，在项目根目录运行 `npm install --prefix tests --no-save --package-lock=false jsdom@29.1.1`。

改动后运行工程自检。它会检查 JS 语法、清单与版本、读者注入链路、基类覆盖、网络层出口和凭据语义，并执行 `tests/*.test.js`。

```bash
python verify.py
```

当前基线包括 35 条解析与课程规则测试、9 条页面和认证测试以及 49 个 JS 文件的语法检查。`tests/startup.test.js` 在 jsdom 中检查冷启动、底栏导航、身份恢复、认证提示判断、猫咪封面回退和图书馆返回路径。Android WebView 的进程恢复、图片解码和真实登录仍需真机验证。

`tests/fixtures/` 里有 4 份真实教务样本（成绩/课表/培养方案/空教室），每份都带 `.encoding` 标记。


## 逆向接入说明

本项目不是学校、慧生活、U净、超星或运营商的官方应用。以下功能依赖对官方客户端/网页接口的逆向分析，仅用于个人学习和校园便利；接口随时可能变更，账号密码和校园数据只在本机与官方站点之间通信。

- **慧生活（接水、积分）**：参考 [nocookies111/life-798](https://github.com/nocookies111/life-798)、[tunecc/drink_798](https://github.com/tunecc/drink_798)、[esn-idiotzzz/WaterLite](https://github.com/esn-idiotzzz/WaterLite)、[ISUNCY/ilife798_score_get](https://github.com/ISUNCY/ilife798_score_get) 等公开实现，确认登录、扫码扣款和积分任务的结构。
- **U净洗衣**：参考 [baijuqi/ujing-mini](https://github.com/baijuqi/ujing-mini)（MIT）、[Alansmaolt/SchedR](https://github.com/Alansmaolt/SchedR)（MIT）、[jalenzz/liteU](https://github.com/jalenzz/liteU)、[funcfang/U-Clean-Reserve](https://github.com/funcfang/U-Clean-Reserve)、[Huoyuuu/ujing-laundry](https://github.com/Huoyuuu/ujing-laundry)，确认扫码、下单、支付宝拉起和订单状态。
- **随行校园电费**：参考 [WankkoRee/SchoolPowerCrawlerAndDisplayor](https://github.com/WankkoRee/SchoolPowerCrawlerAndDisplayor)（“电宝”），确认站点、学校编号和三个查询接口；本项目为独立实现，并在本校网络下重新实测。
- **超星图书馆、学校统一认证、学习通、教务**：按官方网页的实际请求实现，没有复制第三方客户端源码。
以上项目与本项目没有隶属或合作关系；如原项目有独立许可，以原项目为准。感谢这些作者把只能靠试出来的接口经验公开出来。

## 致谢与许可

部分界面布局和交互设计参考 [教务助手](https://github.com/znjhahaha/zhengfang-apk)。图标是 AI 辅助制作的「月季书页」原创设计，背景纹理由程序生成。

本项目采用 [GNU GPL v3.0](LICENSE)。
