# 交接说明（未发布改动）

日期：2026-12-06  
当前正式版：**0.4.2 / versionCode 42**  
当前状态：**未发版、未提交 Git**，改动只在调试包和已部署的服务端生效。

## 1. 这次改了什么

### 咪咪排行榜

- 只统计 **在校猫**（`status=campus`），目前 39 只。
- 每个设备每天 **5 票**，次日按北京时间重置。
- 同一只猫每天只能投 1 票，5 票必须投给不同猫。
- 投票后前端立即更新，不等排行榜接口：
  - 票数 +1
  - 按钮变「取消」
  - 今日剩余 -1
  - 榜单立即重排
- 点击后先播放约 180ms 缩放动画，再切换成「取消」，避免直接闪变。
- 失败会回滚前端状态。

### 取消投票

- 排行榜和猫咪详情页都已投的猫显示「取消」。
- 取消会删除当天该设备的投票，并返还票数配额。
- 服务端仍会拒绝：重复投同一只、第 6 票、非在校猫。

### 猫咪详情投票

- 详情页照片数量旁边新增投票按钮。
- 显示当前票数，例如「投 1 票 · 3 票」。
- 已投时显示「取消投票」。
- 进入详情时加载排行榜数据，和排行榜共用同一份 5 票状态。

### 排行榜缓存与弹层

- 客户端缓存排行榜 10 分钟，仅限当天。
- 进入「咪咪」页时预取排行榜。
- 点「排行」优先用缓存立即铺满，后台再刷新。
- 弹层内容区固定高度（`54vh`，最大 520px），避免加载时先小后大。
- 打开排行后每 8 秒刷新一次。

### 咪咪纠错取消

- 提交纠错成功后显示纠错编号和「取消本次纠错」。
- 服务端只允许取消：
  - 当前设备提交的
  - 状态仍为 `pending` 的纠错
- 管理员已处理或非本人设备的纠错不能取消。
- 目前没有历史纠错列表，只能在提交成功页立即取消。

### 进度反馈取消（顺带）

- 「我的 → 进度反馈」发送成功后可点「取消本次反馈」。
- 服务端按 feedback id 删除，没有做设备归属校验。

### 上传保护与压缩

- 客户端上传前拦截：
  - 文件 `>20MB`
  - 图片长边 `>8000px`
- 正常图片在客户端 Canvas 压缩：
  - 长边最大 1707px
  - JPEG 起始质量 0.85
  - 硬上限 500 KiB
  - 超限先降质量、再缩尺寸
- 上传时带 `raw:true`，服务端直接保存客户端压好的 JPEG，不再二次转码。
- 服务端仍会生成 300×300 显示缩略图。

## 2. 服务端改动

### 新表

`cat_votes`：

```sql
CREATE TABLE IF NOT EXISTS cat_votes (
    day TEXT NOT NULL,
    device_hash TEXT NOT NULL,
    cat_id TEXT NOT NULL,
    votes INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY(day, device_hash, cat_id)
);
```

### 新接口

```text
POST /v1/cats/ranking
POST /v1/cats/vote          # cancel=true 表示取消
POST /v1/appeals/cancel     # 取消咪咪纠错
POST /v1/suggestions/cancel # 取消进度反馈
```

`/v1/cats/ranking` 返回：

```json
{
  "day": "2026-12-06",
  "remaining": 4,
  "voted": ["cat-039"],
  "cats": [{"id": "cat-039", "name": "丧彪", "votes": 1}]
}
```

### WSGI 初始化

`server/wsgi.py` 现在在 worker 导入时执行 `SCHEMA`，保证 Gunicorn 部署也会自动创建 `cat_votes`。  
线上已部署并验证，当前 `cat_votes` 为 0 条。

## 3. 改动文件

```text
app/src/main/assets/cats.js
app/src/main/assets/style.css
app/src/main/assets/app.js
app/src/main/assets/services.js
app/src/main/java/cn/nynu/campusdemo/CampusNetwork.java
server/campus_service.py
server/wsgi.py
README.md
```

## 4. 已验证

- 5 只不同在校猫可投成功，重复投同一只和第 6 票被拒绝。
- 非在校猫投票返回 400。
- 取消投票后剩余票数恢复，榜单票数回退。
- 排行榜只返回 39 只在校猫。
- 排行榜打开、投票、取消、详情页投票 UI 均已在模拟器验证。
- 咪咪纠错提交和取消接口已验证，重复取消被拒绝。
- 12.18MB 测试图在旧 450KB 参数下压到 454,953 字节 / 1280×1707；改成 500KB、质量 0.85 后未重新跑大图测试。
- 测试票已清理，服务端 `cat_votes` 当前为 0。

## 5. 已知限制

- 排行榜缓存是客户端缓存，最长可能显示 10 分钟旧数据；打开后每 8 秒刷新。
- 取消纠错只在提交成功页提供，关闭后没有历史列表。
- 进度反馈按 id 取消，没有设备归属校验。
- 上传尺寸保护在图片解码后检查；超大文件先由 20MB 限制拦截。
- 0.4.2 正式包不包含这些改动。

## 6. 发布前要做

1. 版本升到 `versionCode 43` / `0.4.3`。
2. 更新 README 的功能说明和当前版本号。
3. 用正式签名构建 release，覆盖安装到手机验证。
4. 提交并推送 Git，打 `v0.4.3` tag。
5. 上传 APK 到服务器 releases，更新 `update.json`（版本、notes、hash）。
6. 建 GitHub Release，上传同一 APK。
7. 验证 `/v1/update`、APK 下载和 SHA-256。
8. 不要覆盖 0.4.2 的 Release 和 OTA。

## 7. 部署命令参考

```bash
systemctl restart nynu-campus
systemctl is-active nynu-campus
sqlite3 /var/lib/nynu-campus/service.sqlite3 ".schema cat_votes"
```

服务端当前已是最新代码；发布 App 时不需要再改服务端。
