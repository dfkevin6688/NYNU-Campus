# JS ↔ 原生接口契约

Android 侧全部入口都在 `MainActivity` 的 `@JavascriptInterface` 上，对象名固定为 **`CampusAccount`**；WebView 页面（`file:///android_asset/index.html`）通过它调用系统能力。

这份文档的目的：以后**换 Kotlin、换 WebView 内核、移植 iOS** 时，只需要重新实现这一层，`app/src/main/assets/` 下的 JS 一行都不用改。

约定：

- 所有方法在 WebView 的 JavaBridge 线程上调用，**不是 UI 线程**；实现里碰 View 必须自己 post 回主线程。
- 带 `id` 的异步方法，完成后回调 JS 全局函数（见每节说明），id 原样带回，用于丢弃过期结果。
- 大对象一律用 **JSON 字符串**传，避免桥接层类型不稳定。
- 失败优先用返回值表达（`false` / 空串 / `code` 字段），异常只在实现内部兜住。

---

## 1. 同步（校园/学习通）

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `connect` | `kind, account, password, scope, remember` | 无 | 启动一次同步。`kind` = `account`/`grades`/`curriculum`/`classroom`/`chaoxing`/`hours`/`water`/`ujing`…；`password` 为空表示用 Vault 里的凭据；`remember` 为真且密码非空时，登录成功后写入 Vault |
| `powerQuery` | `id, mode, params, schoolAccount` | 无 | 宿舍电量查询，走 `dk.nynu.edu.cn` |
| `logout` | `scope`（`school`/`learning`） | 无 | 清会话 Cookie；不动 Vault，除非显式 `forget*` |
| `restoringAfterRendererExit` | — | bool | 渲染进程是否刚从崩溃中恢复，用于首页抑制自动同步 |
| `checkLearningInbox` | `seenJson` | 无 | 拉学习通收件箱，已读 id 由 JS 传入 |
| `syncTrajectory` | `id, account` | 无 | 同步行为轨迹（学校门户），完成后回调 `window.trajectoryResult(id, data, error)` |
| `cancelTrajectorySync` | `id` | 无 | 取消在途轨迹同步，id 与 `syncTrajectory` 对应 |

回调：`window.accountResult(data)`、`window.accountStage(stageId)`、`window.accountStep(text)`、`window.acceptAssignments(...)`、`window.learningInboxResult(data)`。

## 2. 凭据（Vault）

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `schoolCredentialStatus` / `learningCredentialStatus` | — | int | 位掩码：`1`=已存密文，`2`=自动登录开，`4`=记住密码开 |
| `resumeSavedLogin` | `provider` | bool | 重新打开自动登录（等价 `setAuto(true)`） |
| `setLearningAuto` | `enabled` | bool | 学习通自动登录开关（只作用于学习通凭据） |
| `enableCredentialRemember` | `provider` | bool | 建「记住密码」标记；已有密文时同时打开自动登录 |
| `forgetSchoolPassword` / `forgetLearningPassword` | — | bool | **只清密文**，保留「记住密码」意图（状态从 7 → 4），用于密码变更后要求重输 |
| `forgetSchoolCredentials` / `forgetLearningCredentials` | — | bool | 彻底清除：密文 + 自动登录 + 记住密码 + 删除密钥别名 |
| `confirmedSchoolAccount` | — | String | 最近一次登录成功确认的学号 |
| `bindingToken` | — | String | 设备码（Android ID + 签名派生），服务端用它识别设备 |

存储位置：`noBackupFilesDir/<type>-credentials.v1`（AES-GCM，密钥在 AndroidKeyStore，别名 `nynu.<type>.credentials.v1`）。iOS 对应 Keychain + `kSecAttrAccessibleAfterFirstUnlock`。

## 3. 自建服务

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `serviceConfigured` | — | bool | 当前构建是否配置了 `-PnynuServiceOrigin` |
| `serviceRequest` | `id, operation, body` | 无 | 统一服务调用；`operation` 含 `update`/`stats`/`catCatalog`/`catGallery`/`feedback`… |
| `cancelStatistics` | — | 无 | 关闭统计后取消在途上报 |
| `installUpdate` | `id` | 无 | 下载 OTA APK 并拉起系统安装器 |
| `reportError` | `payload` | 无 | 错误上报（不含账号密码） |
| `appVersion` | — | String | 版本名，同时作为 `X-NYNU-Version` 版本协商依据 |

回调：`window.serviceResult(id, data, error)`。

## 4. 图书馆

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `libraryCall` | `id, op, params` | 无 | 馆藏检索类接口（`search`/`covers`…） |
| `libraryPersonalSync` | `id` | 无 | 我的图书馆（借阅/历史），WebView 内完成登录态 |
| `libraryPersonalRenew` | `id, idsJson` | 无 | 续借 |
| `verifyLibraryLogin` | — | 无 | 走 CAS 回跳页确认图书馆登录 |
| `copyLibraryCallNumber` | `callNumber` | 无 | 复制索书号 |

回调：`window.libraryResult(id, data, error)`、`window.libraryPersonalResult(id, data, error)`。

## 5. 洗衣（U净）与喝水（慧生活）

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `ujingCall` | `id, op, params` | 无 | 洗衣机目录/状态/下单/支付链接 |
| `ilifeCall` | `id, op, params` | 无 | 接水设备/扫码扣款/积分签到 |

回调：`window.ujingResult(id, data, error)`、`window.ilifeResult(id, data, error)`。

## 6. 猫咪档案

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `catCachePath` | `url` | String | 命中返回 `https://cat-cache.invalid/<sha256>.webp`，由主 WebView 在本地拦截。未命中返回空串 |
| `catCachePrefetch` | `urlsJson` | 无 | 后台线程池把缺的图下载到 `files/cat-cache/<sha256>.webp`，单张上限 4 MB |
| `savePhoto` | `dataUrl, filename` | bool | 保存照片到相册 |

## 7. 系统与外观

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `systemDark` | — | bool | 系统是否深色 |
| `setBarTheme` | `light` | 无 | 状态栏图标明暗 |
| `openProjectRepository` | — | 无 | 打开项目主页 |
| `openAlipay` | `link` | bool | 拉起支付宝（洗衣支付/吹风机扫码） |
| `acIrPreview` / `acIrSupported` / `acIrCarriers` | — | bool / String | 红外能力探测 |
| `acIrSendAsync` | `id, payload` | 无 | 发红外遥控码 |
| `pinScheduleWidget` / `saveWidgets` | `kind` / `snapshot` | 无 | 桌面小组件固定与快照 |
| `homeworkForegroundOpenedAt` / `claimHomeworkSweepForOpen` | `openedAt` | long / bool | 前台打开时间与「本次打开是否已扫描」的原子认领 |

## 8. 调试专用（仅 debuggable 构建生效）

| 方法 | 参数 | 返回 | 语义 |
|---|---|---|---|
| `saveFixture` | `name, html` | 无 | 把读者解析过的原始页面写到 `files/fixtures/`，供 `tests/fixtures` 抓样本；正式包直接忽略 |

---

## 移植检查清单

实现新平台这一层时，按顺序验收即可覆盖主要路径：

1. `schoolCredentialStatus` 返回 7（凭据/自动登录/记住三项齐备）
2. `connect('account', 学号, 密码, '', true)` 能完成登录并让状态回到 7
3. `connect('grades', 学号, '', '')` 在会话有效时走复用、失效时用 Vault 自动重登
4. `serviceRequest('x','update','')` 能拿到 OTA 清单
5. 首次联网加载封面，再次启动时验证 `catCachePath` 返回的本地图片可用。删除或损坏缓存时检查网络回退。
6. 明确拒绝已保存凭据时只清对应密文并提示重输。超时、验证码或手动输错时保留原有凭据。
