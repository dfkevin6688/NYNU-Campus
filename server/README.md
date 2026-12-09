# 空服务器部署指南

这是「南师一览」的自托管服务端模板，适用于一台全新的 Ubuntu 服务器。  
部署完成后，任何人都可以自己构建 APK，并把服务地址指向自己的服务器。

## 目录

```text
server/
├── campus_service.py           API、相册、公审、纠错、后台、OTA
├── wsgi.py                     Gunicorn/WSGI 适配层
├── gunicorn.conf.py            Gunicorn 多进程配置
├── migrate.py                  数据库初始化和结构检查
├── export_photos.py             按 V2 相册归属导出照片
├── promote_device.py           设备提权 CLI
├── warm_caches.py              从原图预生成 360px/1080px WebP
├── requirements.txt            Python 依赖（Pillow、Gunicorn）
├── deploy.sh                   一键初始化脚本
├── nginx.conf                  Nginx 反向代理模板
├── nynu-campus.service         systemd 服务
├── nynu-campus.conf.example    环境变量示例
└── update.json.example         OTA 清单示例
```

## 服务器要求

- Ubuntu 22.04 / 24.04（其他使用 systemd + Nginx 的 Linux 也可）
- Python 3.10+，推荐 3.13
- 1 核 1 GB 内存起步，照片多时建议 2 GB
- 一个已解析到服务器 IP 的域名
- 开放 80/443，Gunicorn 端口只监听 127.0.0.1
- 需要 HTTPS；App 只接受 HTTPS 服务地址

## 一键部署

把仓库上传到服务器后：

```bash
cd NYNU-Campus/server
sudo DOMAIN=cat.example.com bash deploy.sh
```

想指定管理员密码：

```bash
sudo DOMAIN=cat.example.com \
  NYNU_ADMIN_PASSWORD='至少16位随机字符' \
  bash deploy.sh
```

脚本会：

1. 安装 Python 3.13、Nginx、Pillow、Gunicorn 等依赖
2. 创建系统用户 `nynu`
3. 创建 `/opt/nynu-campus` 和 `/var/lib/nynu-campus`
4. 创建 `venv313` 虚拟环境
5. 安装 Gunicorn systemd 服务
6. 生成 `/etc/nynu-campus.conf`
7. 写入 Nginx 配置并重载
8. 移除 Ubuntu 默认站点，避免 IPv6/未知 Host 落到默认 404
9. 启动 `nynu-campus`

首次运行如果没传密码，会在终端打印一次随机管理员密码，请立刻保存。

## 配置 HTTPS

先确保域名 DNS 已指向服务器，然后：

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d cat.example.com
```

证书完成后，确认：

```text
NYNU_ORIGIN=https://cat.example.com/nynu
```

如果域名或协议变了，编辑：

```bash
sudo nano /etc/nynu-campus.conf
sudo systemctl restart nynu-campus
```

## 配置 App

构建时把服务地址指向自己的域名：

```bash
./gradlew assembleRelease \
  -PnynuServiceOrigin=https://cat.example.com/nynu
```

Debug 用：

```bash
./gradlew assembleDebug \
  -PnynuServiceOrigin=https://cat.example.com/nynu
```

Debug 包名是 `cn.nynu.campusdemo.test`，正式包是 `cn.nynu.campusdemo`，两者设备码相互独立。

## 第一次设置管理员

1. 安装 App，进入「咪咪」或「我的」，复制设备码（如 `ABC-234`）
2. 在服务器执行：

```bash
sudo -u nynu /opt/nynu-campus/venv313/bin/python \
  /opt/nynu-campus/promote_device.py promote ABC-234 --role admin
```

设备管理后台：

```text
https://cat.example.com/nynu/admin/devices
```

使用 `NYNU_ADMIN_PASSWORD` 登录。App 端没有自助提权入口。

后台还有：

```text
/nynu/admin/reviews   公审历史
/nynu/admin/appeals   纠错记录（待公审的纠错可撤销）
/nynu/admin/changes   猫档案变更记录
```

## 空服务的初始状态

新服务器先运行 `migrate.py` 创建数据表，再启动服务。

- 用户可以在 App 里上传照片，进入公审
- 管理员可在后台提权、查看公审历史、纠错记录和变更记录
- **猫咪名单以服务器 `cats` 表为准**：App 内置的 `cats-data.js` 只是首屏快照，联网后按目录裁剪，服务器上删掉的猫在 App 里也会消失（冷启动不会复活）
- 改完名单要同步内置快照：`python tools/_sync_seed.py` 会用生产目录重写 `cats-data.js`，再重新打包；否则新装用户会先看到旧名单
- 新增猫用 `/v1/admin/cat`（`action=create`）或后台。移除旧分类前，先备份并核对 `cat_photos.cat_id` 和 `cat_photo_tags.cat_id` 是否仍引用它。仅换归属时不要删除照片主记录或媒体文件；多猫照片可能仍属于其他相册。
- 如果要批量导入，使用受 Basic Auth 保护的 `/v1/admin/import` 和 `/v1/admin/preview`

## 纠错与自动修改

照片、介绍修改和信息纠错都会生成公审任务。信息纠错可以附带：

```text
suggest_name    正确猫名
suggest_status  正确状态
```

公审通过后自动应用这些字段；照片类纠错会移除被反馈照片，并在它是封面时自动切换到下一张可用照片。每次自动修改都会写入 `cat_change_log`，管理员在后台「变更记录」查看：

```text
cat_id / field / old_value / new_value / source / actor / created_at
```

后台「纠错记录」可以撤销 pending 纠错；撤销会删除对应公审任务和投票，但保留纠错历史状态。

## 数据目录

```text
/var/lib/nynu-campus/
├── service.sqlite3
├── update.json
└── cats/
    ├── original/     原图，唯一长期保留的母版
    ├── thumb/        300×300 方形缩略图
    ├── browse/       1080 WebP 浏览图
    ├── view/         360 WebP 首帧/网格图
    ├── covers/       猫咪封面（WebP 派生）
    └── pending/      待审照片的私有 view/browse，公审通过后硬链接到公开目录
        ├── view/
        └── browse/
```

`pending/` 只在审核期存在：普通投稿的派生图先生成到这里，`/v1/review/*` 通过私有的读取接口取用，Nginx 不暴露该目录。审核通过时用硬链接发布到 `view/`、`browse/`，不重复编码。

这些目录必须归 `nynu` 用户所有，并允许 Nginx 读取派生图：

```bash
sudo chown -R nynu:nynu /var/lib/nynu-campus
sudo chmod 755 /var/lib/nynu-campus /var/lib/nynu-campus/cats
sudo chmod 755 /var/lib/nynu-campus/cats/view \
  /var/lib/nynu-campus/cats/browse /var/lib/nynu-campus/cats/covers
```

如果 systemd 使用 `DynamicUser=yes`，数据目录 UID 会动态分配，不能写死 `nynu`。执行迁移、预热或手工 SQL 时，按 `/etc/nynu-campus.conf` 以服务实际身份运行，避免生成 root 所有的 SQLite/WAL 文件。

## 图片规则

- 原图：JPEG，不转 WebP，不覆盖
- `view/`：360px 长边 WebP q78，从原图生成
- `browse/`：1080px 长边 WebP q80，从原图生成
- `covers/`：160px WebP
- 不再生成或依赖 1600px preview
- **上传时就生成** `view/` 和 `browse/`：普通投稿写进 `pending/`，管理员直发直接写公开目录
- 审核通过时把 `pending/` 里的文件硬链接到 `view/`、`browse/`；更早的待审图如果缺派生图，会在通过那一刻补生成
- 仅解除一个相册关联时保留原图与各档派生图。删除整张照片按 `photo_id` 清理 `original/`、`thumb/`、`preview/`、`grid/`、`view/`、`browse/`、`pending/` 下的所有版本；同一只猫的其他照片和单独设置的封面不动
- 请求阶段只读文件，不在请求里编码

## OTA 发布

把签名 APK 放到：

```text
/var/www/nynu-campus-beta/nynu-campus-0.5.6-50.apk
```

先上传签名 APK，再从公网下载一次并核对 SHA-256。确认文件可下载后，在同目录写完新版清单，再用重命名原子替换 `/var/lib/nynu-campus/update.json`。以下 SHA-256 对应项目的 0.5.6 发行包，自建包请填写实际摘要。

```json
{
  "versionCode": 50,
  "minVersionCode": 44,
  "versionName": "0.5.6",
  "notes": "新增空教室查询和本学期教室目录，选好条件再联网查询。新增行为轨迹，优化教务数据读取。修复今日卡片刷新跳回顶部和电费充值漏记。",
  "apk": "/releases/nynu-campus-0.5.6-50.apk",
  "sha256": "29791a7b736b54fa808019bf4d7121447a3e033f0a976fca3628a7b8bf5f1302"
}
```

确保 Nginx 能读取 APK，Gunicorn 能读取清单（默认可用 `0644`）。`/v1/update` 每次请求读取当前清单，仅替换 APK 与清单时无需重启服务。0.5.6 的最低版本仍为 44，`minVersionCode` 独立于当前发布版本配置。

验证：

```bash
curl -fsS https://cat.example.com/nynu/v1/update
curl -fsSLo /tmp/nynu-campus-0.5.6-50.apk \
  https://cat.example.com/nynu/releases/nynu-campus-0.5.6-50.apk
sha256sum /tmp/nynu-campus-0.5.6-50.apk
```

客户端在配置的服务地址后拼接 `/v1/update` 或清单中的 APK 路径。服务地址若以 `/nynu` 结尾，清单的 `apk` 字段仍写 `/releases/...`。

## 预热图片缓存

上传会生成派生图。迁移旧图库或补齐缺失图片时，可在服务器预生成：

```bash
sudo -u nynu /opt/nynu-campus/venv313/bin/python   /opt/nynu-campus/warm_caches.py
```

同时生成 1080px 浏览图：

```bash
sudo -u nynu /opt/nynu-campus/venv313/bin/python   /opt/nynu-campus/warm_caches.py --browse
```

缓存目录：

```text
/var/lib/nynu-campus/cats/view/
/var/lib/nynu-campus/cats/browse/
```

## 数据库

全新部署由 `migrate.py` 和当前 `SCHEMA` 创建表并迁移到数据库版本 2，包括纠错建议字段和 `cat_change_log`，不需要手工执行 SQL。

初始化或检查结构：

```bash
sudo -u nynu /opt/nynu-campus/venv313/bin/python \
  /opt/nynu-campus/migrate.py
```

## 更新服务端

先备份 SQLite 和媒体目录。升级到 0.5.3 时，停止服务，安装配套源码并执行数据库迁移，再启动服务。

```bash
sudo systemctl stop nynu-campus
sudo install -m 644 server/campus_service.py server/migrate.py server/wsgi.py server/export_photos.py /opt/nynu-campus/
sudo -u nynu env NYNU_DB=/var/lib/nynu-campus/service.sqlite3 \
  /opt/nynu-campus/venv313/bin/python /opt/nynu-campus/migrate.py
sudo systemctl start nynu-campus
sudo systemctl is-active nynu-campus
```

数据库版本 2 新增 `cat_photo_tags` 关联表和相册视图，已有单猫照片保留原归属。新后端兼容旧客户端的公审请求。部署自定义实例时，迁移命令应使用服务实际配置的 `NYNU_DB`。

V2 相册归属以 `cat_gallery_members` 为准：

- 单猫照片在 `cat_photos` 中直接关联该猫（`group_photo=0`），同一归属不要再重复写入已通过的照片标签。
- 多猫照片在 `cat_photos` 保留一条主记录（`group_photo=1`）；`cat_photos.cat_id` 指向一个实际已关联的猫，展示归属由 `cat_photo_tags` 中的已通过标签决定。每张原图只保存一份。
- `_多猫`（`cat-multi`）是旧导入占位分类，新部署无需创建。清理历史库时，先按已核实的标签迁移主记录，保留多猫标签；确保旧分类不再被引用后，才能移除该分类。不要按旧分类批量删除照片。

## 备份与恢复

在同一个文件系统快照中保存 SQLite 和媒体。没有快照时，暂停服务和批量导入，等待正在执行的写入结束，再复制数据库目录（含 WAL）、`cats/`、`update.json` 和清单引用的 APK。确认归档完成后恢复服务。另存部署配置并加密保管，至少保留一份异机副本。

在隔离目录恢复一次，执行 `PRAGMA quick_check`，抽查单猫和多猫相册对应的原图及 WebP，核对恢复出的 APK 与清单的 SHA-256。

## 安全说明

- 只通过 Nginx 暴露 80/443，Python 只监听 `127.0.0.1:8781`
- 管理员密码至少 16 位，不要写进仓库
- HTTPS 必须开启，否则 App 不接受服务地址
- `/admin` 使用 Basic Auth，生产环境建议再加一层访问控制或 VPN
- 定期备份 SQLite 和 `cats/` 媒体目录

## 接口文档

完整接口、数据表、文件目录和公审/点赞/绑定逻辑见：

[猫咪功能实现文档](../docs/猫咪功能实现文档.md)

## 排查

```bash
sudo systemctl status nynu-campus
sudo journalctl -u nynu-campus -n 100 --no-pager
sudo nginx -t
curl -sS https://cat.example.com/nynu/v1/update
```

常见问题：

- `502 Bad Gateway`：Python 服务没起，先看 `systemctl status`
- `413`：Nginx `client_max_body_size` 太小
- App 提示未配置服务：构建时漏了 `-PnynuServiceOrigin=...`
- 后台 401：Basic 密码错误或 `/etc/nynu-campus.conf` 未生效


## 运行观察

相册和目录检查的请求耗时、426、429、503 记录在服务日志。版本化图片的 404 可从 Nginx 对应日志统计。

## 导出猫咪照片

在服务器上对已发布的照片生成 ZIP。命令需要读取 SQLite 和原图目录，并向目标位置写入新的 ZIP。

```bash
/opt/nynu-campus/venv313/bin/python /opt/nynu-campus/export_photos.py /tmp/nynu-cats.zip \
  --db /var/lib/nynu-campus/service.sqlite3 --media-root /var/lib/nynu-campus/cats
```

ZIP 包含 `单猫/`、`多猫/`、`待确认/`、`照片清单.csv` 和 `多猫关系.csv`。同一张照片只储存一次。关系表每行对应一个已确认的猫咪，`unknown_cats=1` 表示还有猫咪待确认。运行期间如果有照片被删除，导出会报错并保留原有文件。

## 咪咪图鉴读取缓存

目录按数据库内容版本复用公共查询结果；相册按内容版本和分页条件复用公共数据，缓存最多 128 页（每个服务进程独立）。点赞总数和当前设备是否点赞仍实时查询，不共享用户状态。内容修改后，下一次请求按新版本重新读取。接口响应及数据库结构保持不变；此优化只需更新服务端，无需重打 APK 或修改 OTA。
