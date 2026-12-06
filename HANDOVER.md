# 交接说明（v0.5）

日期：2026-12-06  
当前版本：**0.5 / versionCode 44**  
发布状态：GitHub Release、OTA、正式签名 APK 均已发布  
源码状态：已提交并推送，`main` 与 `v0.5` tag 指向当前源码

## 先读什么

1. [接口总览](接口总览.md)：HTTP 路由、鉴权、Java ↔ WebView、存储、外部接口边界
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
- 不要把旧版部署 SQL 当成当前 0.5 的部署步骤
- 不要直接用 `scp` 覆盖生产源码而不备份
- 不要在未验证的情况下修改 Nginx 静态图片路径
