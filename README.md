# 南师一览

南师一览是一款面向南阳师范学院学生的轻量 Android 校园工具。打开「今天」就能看到下一节课和近期作业，不用在教务系统和学习通之间来回切换。

这是一个用 Vibe Coding 方式做出来的个人项目，开发中使用 ChatGPT 和 Codex 辅助实现、调试和迭代。本项目不是学校或学习通的官方应用。课表、考试、成绩及作业要求以官方平台为准。

## 主要功能

- **今天**：下一节课、开课倒计时和学习待办。当天课程结束后提示「今天没课了」。
- **课表**：左右滑动换周，支持回到本周，课表字号和课程卡片圆角可单独调整。
- **学习通待办**：同步作业，可手动选择要同步的课程。课程名不一致或有独立网课时，可以手选补充，也可以手动全量查找。
- **教务查询**：查看考试安排、成绩，并在「我的」里按需手动同步课表。

## 首次登录

打开底栏「我的」，在顶部「登录账号」选择学校账号或学习通。填写账号和密码时可直接勾选「记住密码」。

## 界面截图

以下截图使用演示数据。

<p>
  <img src="docs/images/today.png" alt="今天：下一节课与学习待办" width="235">
  <img src="docs/images/timetable.png" alt="课表：按周查看课程" width="235">
  <img src="docs/images/tasks.png" alt="待办：查看同步到的作业" width="235">
</p>

## 版本与兼容性

首发版本：**0.1**（Android 版本号 `versionCode 27`）。最低支持 Android 8.0（API 26）。正式签名 APK 发布后，在仓库的 Releases 页面下载。

## 隐私与数据

- 「记住密码」由你自己开启。使用密码登录成功后，凭据会用 Android Keystore 管理的密钥加密保存在本机。
- 使用统计默认关闭，可在「我的」里自愿开启。仅按安装实例统计使用情况，不按学号统计学生人数；统计上报不包含账号密码、登录凭据、课表、成绩或作业内容。
- 本仓库的默认构建不连接统计和更新服务器。需要这些能力的构建可通过 `-PnynuServiceOrigin=https://your-domain.example` 配置兼容的 HTTPS 服务；服务端不包含在这个 Android 工程里。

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

## 致谢与许可

项目作者：kevin。部分界面布局和交互设计参考 BUCT One。图标是 AI 辅助制作的「月季书页」原创设计，背景纹理由程序生成。

本项目采用 [GNU GPL v3.0](LICENSE)。
