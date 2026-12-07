# 交接说明（v0.5.2）

日期：2026-12-07  
当前版本：**0.5.2 / versionCode 46**，已发布（OTA + GitHub Release 均指向它）  
发布包：`releases/nynu-campus-0.5.2-46.apk`，1661410 B，SHA256 `5fbc675246882219d8003cba17a19e5946c5b031f6d1c97a0b073110f990d9bc`  
源码：`main` = `7916e7e`；tag `v0.5.2` 指向 `d7d0a1c`（App 侧最后一次提交）  
**工作区还有未提交的 App 改动**：`build.gradle` 47/0.5.3、`style.css` + `cats.js` 的封面编辑器重写（等修完一批 bug 再一起提交）

## 这一版改了什么

- 猫咪名单改为**服务器单一真相**：全量目录到手后裁剪内置快照，`removed` 直接删除，冷启动按缓存再裁一次（`cats.js` 的 `pruneSeedToServer` / `refreshCatalog`）
- 内置 `cats-data.js` 由 `tools/_sync_seed.py` 从生产目录生成，当前 57 条
- 管理员新建的猫 2 分钟内不被误裁；正在看的猫被删会自动退回列表
- 电费楼层支持 A/B 座；咪咪页标题改为「共 57 只 · 在校 38」；短分类不再能滑到空白
- 服务端 `7916e7e`：上传时就生成 `view/`(360) 和 `browse/`(1080)，普通投稿先落 `cats/pending/`、过审后硬链接公开；删除照片按 `photo_id` 清掉全部尺寸与历史版本
- 线上数据：57 只猫、约 1146 张展示照片、56 条介绍（只剩「贵妃」空着）

## 先读什么

1. [接口总览](接口总览.md)：HTTP 路由、鉴权、Java ↔ WebView、存储、外部接口边界；**3.2 节有目录同步约定**
2. [猫咪功能实现文档](猫咪功能实现文档.md)：猫咪接口、公审、纠错、排行榜、表结构
3. [server/README.md](server/README.md)：全新服务器部署、Nginx、systemd、OTA、后台

## 当前功能

- 今天、课表、待办、成绩、考试、宿舍电量、图书馆
- 慧生活接水/积分、U净洗衣、吹风机支付宝扫码
- 咪咪档案、相册、点赞、关注、上传、公审、纠错、排行榜
- 管理员：详情页「管理」新增猫/改状态/改介绍；后台设备、公审、纠错、变更记录
- 信息纠错通过后自动改名/改状态、移除错误照片、切换封面，并写入变更记录

## 当前部署

```text
Nginx + Gunicorn 2 workers × 4 threads
SQLite WAL
Python 3.13 / venv313
服务端：/opt/nynu-campus/campus_service.py
数据：/var/lib/nynu-campus/
```

生产更新流程：

```text
campus_service.py 部署
→ systemctl restart nynu-campus
→ curl /v1/update
```

OTA/APK 发布以 `server/README.md` 为准。

## 当前限制

- SQLite 单写入口，不适合多实例水平扩展
- 图片仍由单机 Nginx 出源，未接 CDN
- 600 人同时各看 6 张图可跑通，但 p95 约 2.4 秒，不建议作为稳定容量
- 公审页固定一屏，超长纠错说明/介绍修改可能被裁切
- 「我的投稿」里的纠错撤销依赖本机记录；换设备后仍可在公审任务里撤销
- 限流是进程内计数，多实例部署后不统一
- 自动改名/改状态只在纠错填写 `suggest_name` / `suggest_status` 时执行
- 没有删除猫的 admin 接口，删猫只能改库（同时清照片、票数、公审任务和媒体文件）

## 发布前检查

1. 确认 `versionCode` / `versionName` / `minVersionCode`
2. 用正式签名构建 APK，记录 SHA-256
3. 同步 APK 到 OTA releases 目录
4. 更新 `update.json` 的版本、`notes`、`sha256`
5. 验证 `/v1/update` 和 APK 下载
6. 更新 GitHub Release 资产和说明
7. 确认 `server/README.md`、[接口总览](接口总览.md)、[猫咪功能实现文档](猫咪功能实现文档.md) 与实现一致

## 不要做的事

- 不要把生产域名、管理员密码、签名材料写进仓库
- 不要把旧版部署 SQL 当成当前 0.5.2 的部署步骤
- 不要直接用 `scp` 覆盖生产源码而不备份
- 不要在未验证的情况下修改 Nginx 静态图片路径

