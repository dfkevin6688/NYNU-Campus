package cn.nynu.campusdemo;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.res.Configuration;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;
import org.json.JSONObject;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.RenderProcessGoneDetail;
import android.widget.Button;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private volatile WebView screen;
    private volatile AccountBridge mainBridge;
    private final ExecutorService acIrExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService reportExecutor = Executors.newSingleThreadExecutor();
    private FrameLayout root;
    private AccountSync sync;
    private LearningInbox learningInbox;
    private CampusNetwork network;
    private LibraryApi library;
    private LibrarySync librarySync;
    private static final int LIBRARY_SYNC = 141;
    private static final int LIBRARY_RENEW = 142;
    private TrajectorySync trajectorySync;
    private String trajectoryRequest = "";
    private String libraryRequest = "";
    private String libraryRenewRequest = "";
    private WebView libraryScreen;

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_PICKER) {
            android.net.Uri[] picked = null;
            if (resultCode == RESULT_OK) {
                if (data != null && data.getData() != null) {
                    picked = new android.net.Uri[]{ data.getData() };
                } else {
                    java.io.File shot = new java.io.File(getCacheDir(), "shot.jpg");
                    if (shot.isFile() && shot.length() > 0)
                        picked = new android.net.Uri[]{ android.net.Uri.parse("content://" + getPackageName() + ".updates/shot.jpg") };
                }
            }
            if (filePicker != null) { filePicker.onReceiveValue(picked); filePicker = null; }
            return;
        }
        if (requestCode == LIBRARY_RENEW && !libraryRenewRequest.isEmpty()) {
            String renewId = libraryRenewRequest;
            WebView renewOrigin = libraryScreen;
            libraryRenewRequest = "";
            libraryScreen = null;
            if (renewOrigin == null || renewOrigin != screen || isDestroyed() || isFinishing()
                    || !"file:///android_asset/index.html".equals(renewOrigin.getUrl())) return;
            JSONObject renewValue = null;
            if (resultCode == RESULT_OK && data != null) {
                String payload = data.getStringExtra("libraryRenewResult");
                try { if (payload != null && payload.length() <= 40000) renewValue = new JSONObject(payload); }
                catch (org.json.JSONException ignored) { }
            }
            renewOrigin.evaluateJavascript("window.libraryPersonalRenewResult?.(" + JSONObject.quote(renewId) + ","
                    + (renewValue == null ? "null" : renewValue.toString()) + ")", null);
            return;
        }
        if (requestCode != LIBRARY_SYNC || libraryRequest.isEmpty()) return;
        String id = libraryRequest;
        WebView origin = libraryScreen;
        libraryRequest = "";
        libraryScreen = null;
        if (origin == null || origin != screen || isDestroyed() || isFinishing()
                || !"file:///android_asset/index.html".equals(origin.getUrl())) return;
        JSONObject snapshot = null;
        if (resultCode == RESULT_OK && data != null && id.equals(data.getStringExtra("libraryRequest"))) {
            String payload = data.getStringExtra("librarySnapshot");
            try { if (payload != null && payload.length() <= 80000) snapshot = new JSONObject(payload); }
            catch (org.json.JSONException ignored) { }
        }
        String response = snapshot == null ? "null,true" : snapshot.toString() + ",null";
        if (resultCode == RESULT_CANCELED && data != null && id.equals(data.getStringExtra("libraryRequest"))) {
            String issue = data.getStringExtra("libraryIssue");
            response = "null," + JSONObject.quote(issue == null ? "cancelled" : issue);
        }
        origin.evaluateJavascript("window.libraryPersonalResult?.(" + JSONObject.quote(id) + "," + response + ")", null);
    }
    private LearningVault learningVault, schoolVault, ilifeVault, ujingVault;
    private java.util.concurrent.ExecutorService catCachePool;
    private android.webkit.ValueCallback<android.net.Uri[]> filePicker;
    private static final int FILE_PICKER = 77;
    LearningVault learningVault() { return learningVault; }
    LearningVault schoolVault() { return schoolVault; }

    /** 只有确认密码失效时才清掉密文，返回是否真的清掉了（用于判断该不该提示用户重输）。 */
    boolean clearSchoolPassword() {
        return schoolVault != null && schoolVault.forgetPassword();
    }
    LearningVault ilifeVault() { return ilifeVault; }
    LearningVault ujingVault() { return ujingVault; }
    private boolean clearingSession;
    private String interruptedSync = "";
    private volatile String powerRequest = "";
    private long lastRendererRecovery = -1;
    private volatile boolean restoringRenderer;
    /** 同一时间只允许一轮积分任务；跨 WebView 重建仍然有效。 */
    private volatile boolean pointsRunning;

    private static final class PointsError extends Exception {
        PointsError(String message) { super(message); }
    }
    // Opening time is transient; the six-hour baseline lives in the successful sync snapshot.
    private long foregroundOpenedAt;
    private boolean foregroundSweepClaimed;

    private synchronized void markHomeworkForeground(long openedAt) {
        foregroundOpenedAt = openedAt;
        foregroundSweepClaimed = false;
    }

    private synchronized long homeworkForegroundTime() {
        return foregroundSweepClaimed ? 0 : foregroundOpenedAt;
    }

    private synchronized boolean claimHomeworkSweep(long openedAt) {
        if (openedAt <= 0 || openedAt != foregroundOpenedAt || foregroundSweepClaimed) return false;
        foregroundSweepClaimed = true;
        return true;
    }

    private boolean ujingCheckoutEnabled() {
        // 正式包内开放支付跳转：支付宝订单串自带商户身份，不依赖本应用的包名/签名。
        return true;
    }

    @SuppressWarnings("deprecation")
    private boolean bringAlipayTaskToFront() {
        try {
            android.app.ActivityManager manager =
                    (android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE);
            java.util.List<android.app.ActivityManager.RunningTaskInfo> tasks = manager.getRunningTasks(30);
            android.app.ActivityManager.RunningTaskInfo fallback = null;
            for (android.app.ActivityManager.RunningTaskInfo task : tasks) {
                android.content.ComponentName top = task.topActivity != null
                        ? task.topActivity : task.baseActivity;
                if (top == null || !"com.eg.android.AlipayGphone".equals(top.getPackageName())) continue;
                if (top.getClassName().contains("XRiverActivity")) {
                    manager.moveTaskToFront(task.id, 0);
                    return true;
                }
                if (fallback == null) fallback = task;
            }
            if (fallback != null) {
                manager.moveTaskToFront(fallback.id, 0);
                return true;
            }
        } catch (Exception ignored) { }
        return false;
    }

    public final class AccountBridge {
        @JavascriptInterface public long homeworkForegroundOpenedAt() { return homeworkForegroundTime(); }
        @JavascriptInterface public boolean claimHomeworkSweepForOpen(long openedAt) {
            return claimHomeworkSweep(openedAt);
        }
        @JavascriptInterface public void checkLearningInbox(String seenJson) {
            final java.util.Set<String> seen = new java.util.HashSet<>();
            try {
                org.json.JSONArray ids = new org.json.JSONArray(seenJson == null ? "[]" : seenJson);
                for (int i = 0; i < ids.length() && i < 500; i++) {
                    String id = ids.optString(i);
                    if (id.matches("[A-Fa-f0-9]{32}")) seen.add(id);
                }
            } catch (Exception ignored) { }
            runOnUiThread(() -> {
                if (screen == null || !"file:///android_asset/index.html".equals(screen.getUrl()) || isFinishing()) return;
                final WebView origin = screen;
                if (learningInbox == null) learningInbox = new LearningInbox(MainActivity.this, root);
                learningInbox.read(data -> {
                    if (screen == origin && !isDestroyed() && !isFinishing()) {
                        origin.evaluateJavascript("window.learningInboxResult?.(" + data + ")", null);
                    }
                }, seen);
            });
        }
        @JavascriptInterface public boolean restoringAfterRendererExit() { return restoringRenderer; }
        @JavascriptInterface public boolean systemDark() {
            return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                    == Configuration.UI_MODE_NIGHT_YES;
        }
        @JavascriptInterface public void setBarTheme(boolean light) {
            runOnUiThread(() -> {
                if (!(screen != null && "file:///android_asset/index.html".equals(screen.getUrl()))) return;
                applyBarTheme(light);
                getPreferences(MODE_PRIVATE).edit().putBoolean("lightBars", light).apply();
            });
        }

        @JavascriptInterface public String appVersion() { return network.version(); }

        /**
         * Stable per-installation device binding. Android ID is scoped to this app/signing
         * key on modern Android and survives reinstall/clear-data; only its SHA-256 leaves
         * the phone, never the raw Android ID.
         */
        @JavascriptInterface public String bindingToken() {
            try {
                String androidId = android.provider.Settings.Secure.getString(
                        MainActivity.this.getContentResolver(),
                        android.provider.Settings.Secure.ANDROID_ID);
                if (androidId == null || androidId.length() < 4) return "";
                String source = "nynu-cat-bind-v1|" + MainActivity.this.getPackageName() + "|" + androidId;
                java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
                byte[] bytes = digest.digest(source.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                StringBuilder hex = new StringBuilder("bind-");
                for (byte value : bytes) hex.append(String.format(java.util.Locale.ROOT, "%02x", value));
                return hex.toString();
            } catch (Exception error) {
                return "";
            }
        }
        @JavascriptInterface public void syncTrajectory(String id, String account) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}") ||
                    account == null || !account.matches("[A-Za-z0-9-]{4,40}")) return;
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing() || mainBridge != this || screen == null
                        || !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                WebView origin = screen;
                if (trajectorySync != null) {
                    deliverTrajectory(origin, id, null, "正在读取，请稍后重试");
                    return;
                }
                trajectoryRequest = id;
                try {
                    trajectorySync = new TrajectorySync(MainActivity.this, root, account, (rows, error) -> {
                        if (!id.equals(trajectoryRequest)) return;
                        clearTrajectorySync();
                        deliverTrajectory(origin, id, rows, error);
                    });
                    trajectorySync.start();
                } catch (Exception failure) {
                    clearTrajectorySync();
                    deliverTrajectory(origin, id, null, "无法开始读取轨迹，请重试");
                }
            });
        }
        @JavascriptInterface public void cancelTrajectorySync(String id) {
            if (id == null || id.isEmpty()) return;
            runOnUiThread(() -> {
                if (mainBridge == this && id.equals(trajectoryRequest)) clearTrajectorySync();
            });
        }
        @JavascriptInterface public void openProjectRepository() {
            runOnUiThread(() -> {
                if (isDestroyed() || screen == null || !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW,
                            android.net.Uri.parse("https://github.com/dfkevin6688/NYNU-Campus"))
                            .addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (android.content.ActivityNotFoundException error) {
                    android.widget.Toast.makeText(MainActivity.this, "找不到可打开 GitHub 的浏览器",
                            android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }
        @JavascriptInterface public boolean serviceConfigured() { return network.configured(); }

        /**
         * Open a verified Alipay mini-program link.  The WebView blocks custom
         * schemes, so this bridge is the only place that launches Alipay.
         */
        @JavascriptInterface public boolean openAlipay(String link) {
            if (link == null || link.length() > 8192 || !link.startsWith("alipays://")) return false;
            try {
                android.net.Uri uri = android.net.Uri.parse(link);
                String appId = uri.getQueryParameter("appId");
                String page = uri.getQueryParameter("page");
                String h5 = uri.getQueryParameter("url");
                String said = uri.getQueryParameter("saId");
                String qr = uri.getQueryParameter("qrcode");
                boolean miniProgram = "2021006136615166".equals(appId) && "pages/skip/skip".equals(page);
                boolean h5Page = "20000067".equals(appId) && h5 != null;
                if (h5Page) {
                    android.net.Uri target = android.net.Uri.parse(h5);
                    h5Page = "https".equalsIgnoreCase(target.getScheme())
                            && "h5.qiekj.com".equalsIgnoreCase(target.getHost())
                            && "/skip".equals(target.getPath());
                }
                boolean scannedQr = "10000007".equals(said) && qr != null;
                if (scannedQr) {
                    android.net.Uri target = android.net.Uri.parse(qr);
                    scannedQr = "https".equalsIgnoreCase(target.getScheme())
                            && "h5.qiekj.com".equalsIgnoreCase(target.getHost())
                            && "/skip".equals(target.getPath());
                }
                boolean scanner = "10000007".equals(appId) && page == null && qr == null && said == null;
                if (!"alipays".equalsIgnoreCase(uri.getScheme())
                        || !"platformapi".equalsIgnoreCase(uri.getHost())
                        || !"/startapp".equals(uri.getPath())
                        || (!miniProgram && !h5Page && !scannedQr && !scanner)) {
                    return false;
                }
                Intent intent = new Intent(Intent.ACTION_VIEW, uri)
                        .setPackage("com.eg.android.AlipayGphone")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
                return true;
            } catch (android.content.ActivityNotFoundException | SecurityException | IllegalArgumentException e) {
                android.widget.Toast.makeText(MainActivity.this, "未安装支付宝或无法打开", android.widget.Toast.LENGTH_SHORT).show();
                return false;
            }
        }
        @JavascriptInterface public void serviceRequest(String id, String operation, String body) {
            runOnUiThread(() -> {
                if (!isDestroyed() && (screen != null && "file:///android_asset/index.html".equals(screen.getUrl()))) {
                    network.request(id, operation, body);
                }
            });
        }
        @JavascriptInterface public void installUpdate(String id) {
            runOnUiThread(() -> {
                if (!isDestroyed() && (screen != null && "file:///android_asset/index.html".equals(screen.getUrl()))) network.install(id);
            });
        }
        @JavascriptInterface public void cancelStatistics() { runOnUiThread(() -> network.cancelStats()); }

        private AcIr acIr;

        /** True when this phone has a consumer IR emitter and we can drive it. */
        @JavascriptInterface public boolean acIrPreview() {
            return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
                    && android.os.Build.MODEL.contains("sdk_gphone");
        }

        @JavascriptInterface public boolean acIrSupported() {
            if (acIrPreview()) return true;
            if (acIr == null) acIr = new AcIr(MainActivity.this);
            return acIr.available();
        }

        /** Carrier ranges the phone reports, e.g. "38000". Empty when there is no emitter. */
        @JavascriptInterface public String acIrCarriers() {
            if (acIr == null) acIr = new AcIr(MainActivity.this);
            return acIr.carriers();
        }

        @JavascriptInterface public void acIrSendAsync(String id, String payload) {
            if (mainBridge != this || id == null || !id.matches("[0-9]{1,16}")) return;
            boolean preview = acIrPreview();
            if (acIr == null) acIr = new AcIr(MainActivity.this);
            AcIr emitter = acIr;
            acIrExecutor.execute(() -> {
                String reply = preview ? "ok|preview" : emitter.send(payload);
                runOnUiThread(() -> {
                    WebView view = screen;
                    if (view != null && mainBridge == this && !isDestroyed()) {
                        view.evaluateJavascript("window.acIrResult?.(" + JSONObject.quote(id) + ","
                                + JSONObject.quote(reply) + ")", null);
                    }
                });
            });
        }

        /**
         * Save the original JPEG bytes returned by /v1/cats/photo into the system gallery.
         * API 29+ uses MediaStore (no storage permission); older devices use app Pictures
         * plus MediaScanner so the image still shows up in gallery apps.
         */
        @JavascriptInterface public boolean savePhoto(String dataUrl, String filename) {
            if (dataUrl == null || filename == null) return false;
            int comma = dataUrl.indexOf(',');
            if (comma < 0 || !dataUrl.substring(0, comma).startsWith("data:image/jpeg")) return false;
            byte[] bytes;
            try {
                bytes = android.util.Base64.decode(dataUrl.substring(comma + 1), android.util.Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                return false;
            }
            if (bytes.length < 1024 || bytes.length > 12 * 1024 * 1024) return false;
            String safe = filename.replaceAll("[\\\\/:*?\"<>|\\s]+", "_");
            if (safe.length() > 72) safe = safe.substring(0, 72);
            if (!safe.toLowerCase(java.util.Locale.ROOT).endsWith(".jpg")) safe += ".jpg";
            try {
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues values = new android.content.ContentValues();
                    values.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, safe);
                    values.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    values.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH,
                            android.os.Environment.DIRECTORY_PICTURES + "/南师一览");
                    values.put(android.provider.MediaStore.Images.Media.IS_PENDING, 1);
                    android.net.Uri uri = getContentResolver().insert(
                            android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    try (java.io.OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out == null) return false;
                        out.write(bytes);
                    }
                    values.clear();
                    values.put(android.provider.MediaStore.Images.Media.IS_PENDING, 0);
                    getContentResolver().update(uri, values, null, null);
                } else {
                    java.io.File dir = new java.io.File(getExternalFilesDir(android.os.Environment.DIRECTORY_PICTURES), "南师一览");
                    if (!dir.isDirectory() && !dir.mkdirs()) return false;
                    java.io.File target = new java.io.File(dir, safe);
                    try (java.io.FileOutputStream out = new java.io.FileOutputStream(target)) {
                        out.write(bytes);
                    }
                    android.media.MediaScannerConnection.scanFile(MainActivity.this,
                            new String[]{target.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
                }
                runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this,
                        "原图已保存到手机相册", android.widget.Toast.LENGTH_SHORT).show());
                return true;
            } catch (Exception error) {
                android.util.Log.w("NYNU", "savePhoto failed", error);
                return false;
            }
        }

        @JavascriptInterface public void pinScheduleWidget(String kind) {
            runOnUiThread(() -> {
                if (mainBridge != this || isDestroyed() || screen == null ||
                        !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                try {
                    if (CampusWidget.requestPin(MainActivity.this, kind)) return;
                } catch (IllegalStateException | IllegalArgumentException | SecurityException ignored) {}
                android.widget.Toast.makeText(MainActivity.this,
                        "请长按桌面空白处，在小组件列表中选择南师一览", android.widget.Toast.LENGTH_LONG).show();
            });
        }

        @JavascriptInterface public void saveWidgets(String snapshot) {
            runOnUiThread(() -> {
                if ((screen != null && "file:///android_asset/index.html".equals(screen.getUrl()))) CampusWidget.save(MainActivity.this, snapshot);
            });
        }

        @JavascriptInterface public int learningCredentialStatus() {
            return mainBridge == this && learningVault != null ? learningVault.status() : 0;
        }
        @JavascriptInterface public boolean setLearningAuto(boolean enabled) {
            return mainBridge == this && learningVault != null && learningVault.setAuto(enabled);
        }
        @JavascriptInterface public boolean forgetLearningCredentials() {
            return mainBridge == this && learningVault != null && learningVault.forget();
        }
        @JavascriptInterface public String confirmedSchoolAccount() {
            return mainBridge == this ? getPreferences(MODE_PRIVATE).getString("confirmedSchoolAccount", "") : "";
        }

        @JavascriptInterface public int schoolCredentialStatus() {
            return mainBridge == this && schoolVault != null ? schoolVault.status() : 0;
        }
        @JavascriptInterface public boolean resumeSavedLogin(String provider) {
            if (mainBridge != this) return false;
            if ("learning".equals(provider)) return learningVault != null && learningVault.setAuto(true);
            if ("school".equals(provider)) return schoolVault != null && schoolVault.setAuto(true);
            return false;
        }
        @JavascriptInterface public boolean enableCredentialRemember(String provider) {
            if (mainBridge != this) return false;
            if ("learning".equals(provider)) return learningVault != null && learningVault.enableRemember();
            if ("school".equals(provider)) return schoolVault != null && schoolVault.enableRemember();
            return false;
        }
        @JavascriptInterface public boolean forgetSchoolPassword() {
            return mainBridge == this && schoolVault != null && schoolVault.forgetPassword();
        }
        @JavascriptInterface public boolean forgetLearningPassword() {
            return mainBridge == this && learningVault != null && learningVault.forgetPassword();
        }
        @JavascriptInterface public boolean forgetSchoolCredentials() {
            return mainBridge == this && schoolVault != null && schoolVault.forget();
        }
        /**
         * 仅调试包可用：把读者解析过的原始页面落到 files/fixtures/，供 tests/fixtures 抓样本。
         * 正式包（非 debuggable）直接忽略，不落任何文件。
         */
        /** 命中时仅暴露摘要，主 WebView 拦截该地址，无需打开私有文件访问权限。 */
        @JavascriptInterface public String catCachePath(String url) {
            if (mainBridge != this || url == null || url.isEmpty()) return "";
            try {
                java.io.File file = catCacheFile(url);
                if (file != null && file.isFile() && file.length() > 0) {
                    return CAT_CACHE_ORIGIN + file.getName();
                }
            } catch (Exception ignored) { }
            return "";
        }

        /** 后台把还没缓存的封面拉下来，下次进猫咪页就不用再走网络。 */
        @JavascriptInterface public void catCachePrefetch(String urlsJson) {
            if (mainBridge != this || urlsJson == null || urlsJson.isEmpty()) return;
            final java.util.List<String> urls = new java.util.ArrayList<>();
            try {
                org.json.JSONArray array = new org.json.JSONArray(urlsJson);
                for (int i = 0; i < array.length() && i < 400; i++) {
                    String url = array.optString(i, "");
                    if (url.startsWith("http://") || url.startsWith("https://")) urls.add(url);
                }
            } catch (Exception ignored) { return; }
            if (urls.isEmpty()) return;
            final java.util.concurrent.ExecutorService pool = catCacheExecutor();
            pool.execute(() -> {
                for (String url : urls) {
                    try {
                        java.io.File target = catCacheFile(url);
                        if (target == null || (target.isFile() && target.length() > 0)) continue;
                        java.net.HttpURLConnection connection = Http.open("GET", url,
                                8000, 15000, java.util.Map.of("Accept", "image/webp,image/*"));
                        try {
                            if (connection.getResponseCode() != 200) continue;
                            java.io.File dir = target.getParentFile();
                            if (dir != null && !dir.exists()) dir.mkdirs();
                            java.io.File temp = new java.io.File(target.getPath() + ".part");
                            try (java.io.InputStream in = connection.getInputStream();
                                 java.io.OutputStream out = new java.io.FileOutputStream(temp)) {
                                byte[] buffer = new byte[16384];
                                long total = 0;
                                for (int n; (n = in.read(buffer)) != -1; ) {
                                    total += n;
                                    if (total > 4_000_000L) throw new java.io.IOException("too large");
                                    out.write(buffer, 0, n);
                                }
                            }
                            if (!temp.renameTo(target)) temp.delete();
                        } finally {
                            connection.disconnect();
                        }
                    } catch (Exception ignored) { }
                }
            });
        }

        private java.io.File catCacheFile(String url) {
            try {
                java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
                StringBuilder name = new StringBuilder();
                for (byte b : digest.digest(url.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
                    name.append(String.format("%02x", b));
                }
                java.io.File dir = new java.io.File(getFilesDir(), "cat-cache");
                if (!dir.exists() && !dir.mkdirs()) return null;
                return new java.io.File(dir, name + ".webp");
            } catch (Exception error) {
                return null;
            }
        }

        private java.util.concurrent.ExecutorService catCacheExecutor() {
            if (catCachePool == null) {
                synchronized (this) {
                    if (catCachePool == null) {
                        catCachePool = java.util.concurrent.Executors.newFixedThreadPool(3);
                    }
                }
            }
            return catCachePool;
        }

        @JavascriptInterface public void saveFixture(String name, String html) {
            if (mainBridge != this) return;
            if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
            if (name == null || !name.matches("[a-z0-9-]{1,40}")) return;
            if (html == null || html.isEmpty() || html.length() > 4_000_000) return;
            try {
                java.io.File dir = new java.io.File(getFilesDir(), "fixtures");
                if (!dir.exists() && !dir.mkdirs()) return;
                java.io.File target = new java.io.File(dir, name + ".html");
                try (java.io.Writer out = new java.io.OutputStreamWriter(
                        new java.io.FileOutputStream(target), java.nio.charset.StandardCharsets.UTF_8)) {
                    out.write(html);
                }
                android.util.Log.d("NYNU-SYNC", "fixture saved " + name + " " + html.length() + "B");
            } catch (Exception error) {
                android.util.Log.d("NYNU-SYNC", "fixture failed " + name + " " + error.getMessage());
            }
        }

        @JavascriptInterface public void reportError(String payload) {
            if (mainBridge != this) return;
            reportExecutor.execute(() -> {
                try {
                    String origin = getString(R.string.campus_service_origin);
                    if (origin == null || origin.trim().isEmpty()) return;
                    android.content.pm.PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                    long code = android.os.Build.VERSION.SDK_INT >= 28
                            ? info.getLongVersionCode() : info.versionCode;
                    org.json.JSONObject body = new org.json.JSONObject(payload == null ? "{}" : payload);
                    body.put("version", String.valueOf(info.versionName));
                    body.put("version_code", code);
                    body.put("device", android.provider.Settings.Secure.getString(
                            getContentResolver(), android.provider.Settings.Secure.ANDROID_ID));
                    byte[] bytes = body.toString().getBytes("UTF-8");
                    if (bytes.length > 30000) return;
                    java.net.HttpURLConnection connection = Http.open("POST", origin + "/v1/error-report",
                            8000, 12000, java.util.Map.of("X-NYNU-Version", String.valueOf(code)));
                    try {
                        Http.writeJson(connection, body.toString());
                        connection.getResponseCode();
                    } finally {
                        connection.disconnect();
                    }
                } catch (Exception ignored) {
                }
            });
        }
        @JavascriptInterface public void connect(String kind, String account, String password, String homeworkScope,
                                               boolean remember, boolean manualSaved) {
            long loginStarted = SystemClock.elapsedRealtime();
            runOnUiThread(() -> {
                if (screen == null || !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                if (sync != null || clearingSession) {
                    if ("curriculum".equals(kind) || "classroom".equals(kind)) {
                        screen.evaluateJavascript("window.accountResult(null,\"其他校园数据正在同步，请稍后检索\",false)", null);
                    }
                    return;
                }
                if (!"account".equals(kind) && !"chaoxing".equals(kind) && !"grades".equals(kind) && !"curriculum".equals(kind)
                        && !"school-cookie".equals(kind) && !"learning-cookie".equals(kind)
                        && !"classroom".equals(kind)) return;
                if ("classroom".equals(kind) && (homeworkScope == null || homeworkScope.length() > 1024)) {
                    syncComplete(null, "空教室查询条件有误", false);
                    return;
                }
                try {
                    interruptedSync = "";
                    String user = account, secret = password;
                    if ("account".equals(kind) && manualSaved) {
                        String[] pair = schoolVault.read();
                        if (pair == null || (!account.isEmpty() && !account.equalsIgnoreCase(pair[0]))) {
                            if (pair != null) java.util.Arrays.fill(pair, null);
                            syncComplete(null,"当前学校账号没有匹配的已保存凭据，请手动登录",true);
                            return;
                        }
                        user = pair[0];
                        secret = pair[1];
                        java.util.Arrays.fill(pair, null);
                    }
                    sync = new AccountSync(MainActivity.this,root,kind,user,secret,loginStarted,homeworkScope,remember,manualSaved);
                    sync.start();
                } catch(Exception ex) {
                    if (sync != null) sync.close();
                    syncComplete(null,"暂时无法启动同步",false);
                }
            });
        }

        @JavascriptInterface public void powerQuery(String id, String mode, String params, String schoolAccount) {
            runOnUiThread(() -> {
                if (isDestroyed() || screen == null
                        || !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                if (id == null || id.isEmpty() || id.length() > 64) return;
                // The identifier is echoed back verbatim, so a malformed request must be
                // answered instead of dropped: a silent return leaves the page waiting.
                if (!id.matches("[A-Za-z0-9_-]{1,64}") || params == null || params.length() > 4096
                        || (!"areas".equals(mode) && !"rooms".equals(mode) && !"read".equals(mode))) {
                    powerComplete(id, powerIssue("upstream", "查询请求无效"), "查询请求无效");
                    return;
                }
                if (sync != null || clearingSession) {
                    powerComplete(id, powerIssue("busy", "正在同步其他数据，请稍后"), "正在同步其他数据，请稍后");
                    return;
                }
                try {
                    powerRequest = id;
                    String account = schoolAccount != null && schoolAccount.matches("[A-Za-z0-9-]{4,40}") ? schoolAccount : "";
                    sync = new AccountSync(MainActivity.this, root, "power", account, "",
                            SystemClock.elapsedRealtime(), "", false, false, mode, params, id);
                    sync.start();
                } catch (Exception error) {
                    sync = null;
                    powerComplete(id, powerIssue("upstream", "暂时无法查询电费"), "暂时无法查询电费");
                }
            });
        }

        @JavascriptInterface public void libraryPersonalSync(String id) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return;
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing() || screen == null || librarySync != null) return;
                try {
                    librarySync = new LibrarySync(MainActivity.this, root, id, "", false);
                    librarySync.start();
                } catch (Exception error) {
                    librarySync = null;
                    librarySilentResult(id, false, null, "response");
                }
            });
        }

        @JavascriptInterface public void libraryPersonalRenew(String id, String idsJson) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}") || idsJson == null || idsJson.length() > 4096) return;
            org.json.JSONArray parsed;
            try { parsed = new org.json.JSONArray(idsJson); } catch (org.json.JSONException error) { return; }
            int count = parsed.length();
            if (count < 1 || count > 20) return;
            for (int i = 0; i < count; i++) {
                Object value = parsed.opt(i);
                if (!(value instanceof String) || ((String) value).isEmpty() || ((String) value).length() > 128) return;
            }
            final String ids = parsed.toString();
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing() || screen == null || librarySync != null) return;
                try {
                    librarySync = new LibrarySync(MainActivity.this, root, id, ids, true);
                    librarySync.start();
                } catch (Exception error) {
                    librarySync = null;
                    librarySilentResult(id, true, null, "response");
                }
            });
        }

        @JavascriptInterface public void ujingCall(String id, String op, String params) {
            if (mainBridge != this || id == null || !id.matches("[A-Za-z0-9_-]{1,64}")
                    || op == null || params == null || params.length() > 4096) {
                return;
            }
            final JSONObject args;
            try { args = new JSONObject(params); } catch (org.json.JSONException e) { return; }
            new Thread(() -> {
                JSONObject data = new JSONObject();
                String issue = "";
                String alipayUrl = "";
                try {
                    android.content.SharedPreferences prefs = getSharedPreferences("ujing", MODE_PRIVATE);
                    data.put("checkoutEnabled", ujingCheckoutEnabled());
                    String token = "", phone = "";
                    String[] pair = ujingVault == null ? null : ujingVault.read();
                    if (pair != null) { phone = pair[0] == null ? "" : pair[0]; token = pair[1] == null ? "" : pair[1]; }
                    if (pair != null) java.util.Arrays.fill(pair, null);
                    JSONObject result = null;
                    switch (op) {
                        case "session":
                            data.put("loggedIn", !token.isEmpty()).put("phone", phone)
                                    .put("serviceSubjectId", token.isEmpty() ? "" : prefs.getString("serviceSubjectId", ""))
                                    .put("orderId", token.isEmpty() ? "" : prefs.getString("orderId", ""))
                                    .put("deviceId", token.isEmpty() ? "" : prefs.getString("orderDeviceId", ""))
                                    .put("storeId", token.isEmpty() ? "" : prefs.getString("orderStoreId", ""))
                                    .put("deviceTypeId", token.isEmpty() ? 0 : prefs.getInt("orderDeviceTypeId", 0))
                                    .put("moduleType", token.isEmpty() ? -1 : prefs.getInt("orderModuleType", -1))
                                    .put("orderPending", !token.isEmpty() && prefs.getBoolean("orderPending", false));
                            break;
                        case "sendCode": {
                            String target = args.optString("phone");
                            if (!target.matches("1[0-9]{10}")) { issue = "请输入 11 位手机号"; break; }
                            result = UjingApi.sendCaptcha(target);
                            break;
                        }
                        case "login": {
                            String target = args.optString("phone");
                            String captcha = args.optString("code");
                            if (!target.matches("1[0-9]{10}") || !captcha.matches("[0-9]{4,8}")) {
                                issue = "请检查手机号和短信验证码"; break;
                            }
                            result = UjingApi.login(target, captcha);
                            if (!UjingApi.succeeded(result)) break;
                            JSONObject account = result.optJSONObject("data");
                            String newToken = account == null || account.isNull("token") ? "" : account.optString("token");
                            if (newToken.isEmpty()) { issue = "登录没有返回凭证"; break; }
                            if (ujingVault == null || !ujingVault.save(target, newToken)) {
                                issue = "登录凭证未能保存，请重试"; break;
                            }
                            String subjectId = account.isNull("serviceSubjectId") ? "" : account.optString("serviceSubjectId");
                            if (!target.equals(phone) && !phone.isEmpty()) clearUjingOrder(prefs).apply();
                            prefs.edit().putString("serviceSubjectId", subjectId).apply();
                            data.put("loggedIn", true).put("phone", target).put("serviceSubjectId", subjectId)
                                    .put("orderId", prefs.getString("orderId", ""))
                                    .put("deviceId", prefs.getString("orderDeviceId", ""))
                                    .put("orderPending", prefs.getBoolean("orderPending", false));
                            break;
                        }
                        case "logout":
                            if (ujingVault != null && !ujingVault.forget()) { issue = "退出登录失败，请重试"; break; }
                            clearUjingOrder(prefs).remove("serviceSubjectId").apply();
                            data.put("loggedIn", false);
                            break;
                        case "reopenAlipay": {
                            if (!ujingCheckoutEnabled()) { issue = "U净当前为查询模式"; break; }
                            if (token.isEmpty()) { data.put("loggedIn", false); issue = "请先登录 U净"; break; }
                            String orderId = args.optString("orderId");
                            if (!validUjingOrder(orderId)) { issue = "订单编号无效"; break; }
                            String saved = prefs.getString("orderAlipayUrl", "");
                            if (saved.isEmpty() || !orderId.equals(prefs.getString("orderAlipayOrder", ""))) {
                                String subject = prefs.getString("orderServiceSubjectId", prefs.getString("serviceSubjectId", ""));
                                String deviceId = prefs.getString("orderDeviceId", "");
                                if (!subject.isEmpty() && deviceId.matches("[A-Za-z0-9_-]{1,128}")) {
                                    JSONObject again = UjingApi.alipay(token, orderId, subject, deviceId);
                                    if (UjingApi.succeeded(again)) {
                                        JSONObject data2 = again.optJSONObject("data");
                                        JSONObject info = data2 == null ? null : data2.optJSONObject("payInfo");
                                        if (info == null) info = data2;
                                        saved = info == null ? "" : info.optString("url", "");
                                        if (!saved.isEmpty()) {
                                            prefs.edit().putString("orderAlipayUrl", saved)
                                                    .putString("orderAlipayOrder", orderId).apply();
                                        }
                                    }
                                }
                            }
                            if (saved.isEmpty()) {
                                data.put("bringAlipayTask", true);
                                break;
                            }
                            alipayUrl = saved;
                            break;
                        }
                        case "scan":
                        case "washerStatus":
                        case "programs":
                        case "buildingStores":
                        case "eastNearbyStores":
                        case "storeAvailability":
                        case "orderDetail":
                        case "createOrder":
                        case "alipay":
                        case "payStatus": {
                            if (!ujingCheckoutEnabled() && ("createOrder".equals(op) || "alipay".equals(op) || "payStatus".equals(op))) {
                                issue = "U净当前为查询模式";
                                break;
                            }
                            if (token.isEmpty()) { data.put("loggedIn", false); issue = "请先登录 U净"; break; }
                            JSONObject payload;
                            if ("scan".equals(op) || "washerStatus".equals(op)) {
                                String qr = args.optString("qrCode").trim();
                                if (qr.isEmpty() || qr.length() > 2048 || qr.matches("(?s).*[\\p{Cntrl}].*")) {
                                    issue = "请扫描洗衣机上的二维码"; break;
                                }
                                result = UjingApi.scan(token, qr);
                                JSONObject body = result.optJSONObject("data");
                                payload = body == null ? null : body.optJSONObject("result");
                                if (UjingApi.succeeded(result) && payload != null) {
                                    String deviceId = payload.optString("deviceId");
                                    String found = payload.optString("orderId");
                                    if ("washerStatus".equals(op)) {
                                        payload = new JSONObject().put("deviceId", deviceId)
                                                .put("hasOrder", validUjingOrder(found))
                                                .put("createOrderEnabled", payload.opt("createOrderEnabled"))
                                                .put("reason", payload.optString("reason"));
                                    } else if (validUjingOrder(found) && !deviceId.isEmpty()) {
                                        prefs.edit().putString("orderId", found).putString("orderDeviceId", deviceId)
                                                .putString("orderStoreId", payload.optString("storeId", prefs.getString("orderStoreId", "")))
                                                .putInt("orderDeviceTypeId", payload.optInt("deviceTypeId", prefs.getInt("orderDeviceTypeId", 0)))
                                                .putInt("orderModuleType", payload.optInt("moduleType", prefs.getInt("orderModuleType", -1)))
                                                .remove("orderPending").apply();
                                    } else if (prefs.getBoolean("orderPending", false)
                                            && deviceId.equals(prefs.getString("orderDeviceId", ""))
                                            && payload.optBoolean("createOrderEnabled", false)) {
                                        clearUjingOrder(prefs).apply();
                                    }
                                    if ("scan".equals(op)) data.put("orderPending", prefs.getBoolean("orderPending", false));
                                }
                            } else if ("buildingStores".equals(op) || "eastNearbyStores".equals(op)) {
                                if ("eastNearbyStores".equals(op)) {
                                    result = UjingApi.eastNearbyStores(token);
                                } else {
                                    String keyword = args.optString("keyword").trim();
                                    if (!keyword.matches("(?:[东中西]区-?)?[1-9][0-9]{0,2}[A-Z]?")) {
                                        issue = "请先选择具体宿舍楼"; break;
                                    }
                                    result = UjingApi.buildingStores(token, keyword);
                                }
                                payload = result.optJSONObject("data");
                                if (payload != null) {
                                    org.json.JSONArray source = payload.optJSONArray("storeList");
                                    if (source != null) {
                                        org.json.JSONArray stores = new org.json.JSONArray();
                                        for (int i = 0; i < source.length(); i++) {
                                            JSONObject entry = source.optJSONObject(i);
                                            if (entry == null || entry.isNull("id")) continue;
                                            stores.put(new JSONObject().put("id", entry.optString("id"))
                                                    .put("name", entry.optString("name", ""))
                                                    .put("distance", entry.optString("distance", ""))
                                                    .put("storeInfo", entry.optJSONArray("storeInfo")));
                                        }
                                        payload = new JSONObject().put("storeList", stores);
                                    }
                                }
                            } else if ("storeAvailability".equals(op)) {
                                String storeId = args.optString("storeId");
                                if (!storeId.matches("[A-Za-z0-9_-]{1,128}")) { issue = "洗衣房编号无效"; break; }
                                result = UjingApi.storeAvailability(token, storeId, args.optInt("deviceTypeId", 0),
                                        args.optString("name", ""));
                                payload = result.optJSONObject("data");
                                if (payload != null) payload = new JSONObject().put("devices", payload.optJSONArray("devices"));
                            } else if ("programs".equals(op)) {
                                String deviceId = args.optString("deviceId");
                                if (!deviceId.matches("[A-Za-z0-9_-]{1,128}")) { issue = "洗衣机编号无效"; break; }
                                result = UjingApi.programs(token, deviceId);
                                payload = result.optJSONObject("data");
                            } else if ("createOrder".equals(op)) {
                                String deviceId = args.optString("deviceId");
                                String storeId = args.optString("storeId");
                                int deviceType = args.optInt("deviceTypeId", 0);
                                long modelId = args.optLong("washModelId", 0);
                                int temperature = args.optInt("washTemperatureId", 0);
                                String subjectId = args.optString("serviceSubjectId", prefs.getString("serviceSubjectId", ""));
                                int moduleType = args.optInt("moduleType", -1);
                                if (!deviceId.matches("[A-Za-z0-9_-]{1,128}") || !storeId.matches("[A-Za-z0-9_-]{1,128}")
                                        || deviceType <= 0 || modelId <= 0 || temperature < 0 || temperature > 4) {
                                    issue = "设备或档位信息不完整，请重新扫码"; break;
                                }
                                JSONObject body = new JSONObject().put("type", 1).put("deviceId", deviceId)
                                        .put("deviceTypeId", deviceType).put("deviceWashModelId", modelId).put("storeId", storeId);
                                if (temperature != 0) body.put("washTemperatureId", temperature);
                                synchronized (prefs) {
                                    if (prefs.getBoolean("orderPending", false) || validUjingOrder(prefs.getString("orderId", ""))) {
                                        issue = "还有待确认的订单，请先查询订单状态"; break;
                                    }
                                    if (!prefs.edit().putBoolean("orderPending", true).putString("orderDeviceId", deviceId)
                                            .putString("orderStoreId", storeId).putInt("orderDeviceTypeId", deviceType)
                                            .putInt("orderModuleType", moduleType)
                                            .putString("orderServiceSubjectId", subjectId).commit()) {
                                        issue = "无法记录下单状态，请稍后重试"; break;
                                    }
                                }
                                result = UjingApi.createOrder(token, body);
                                payload = result.optJSONObject("data");
                                String created = payload == null ? "" : payload.optString("orderId");
                                if (UjingApi.succeeded(result) && validUjingOrder(created)) {
                                    prefs.edit().putString("orderId", created).putString("orderDeviceId", deviceId)
                                            .putString("orderStoreId", storeId).putInt("orderDeviceTypeId", deviceType)
                                            .putInt("orderModuleType", moduleType)
                                            .putString("orderServiceSubjectId", subjectId).remove("orderPending").apply();
                                } else {
                                    String reason = UjingApi.succeeded(result) ? "" : UjingApi.describe(
                                            result.optInt("code", -999), result.optString("msg"));
                                    issue = (reason.isEmpty() ? "下单结果未确认" : reason) + "，请重新扫码查询已有订单";
                                }
                            } else {
                                String orderId = args.optString("orderId");
                                if (!validUjingOrder(orderId)) { issue = "订单编号无效"; break; }
                                if ("alipay".equals(op)) {
                                    String deviceId = args.optString("deviceId");
                                    String subjectId = args.optString("serviceSubjectId", prefs.getString("serviceSubjectId", ""));
                                    if (!deviceId.matches("[A-Za-z0-9_-]{1,128}") || !subjectId.matches("[A-Za-z0-9_-]{1,128}")) {
                                        issue = "订单缺少支付所需信息，请重新扫码"; break;
                                    }
                                    try { getPackageManager().getPackageInfo("com.eg.android.AlipayGphone", 0); }
                                    catch (android.content.pm.PackageManager.NameNotFoundException error) {
                                        issue = "这台设备未安装支付宝"; break;
                                    }
                                    result = UjingApi.alipay(token, orderId, subjectId, deviceId);
                                } else if ("payStatus".equals(op)) {
                                    result = UjingApi.lastPayStatus(token, orderId);
                                } else {
                                    result = UjingApi.orderDetail(token, orderId);
                                }
                                payload = result.optJSONObject("data");
                                if (UjingApi.succeeded(result) && payload != null && "alipay".equals(op)) {
                                    JSONObject info = payload.optJSONObject("payInfo");
                                    if (info == null) info = payload;
                                    alipayUrl = info.optString("url", "");
                                    if (!alipayUrl.isEmpty()) {
                                        prefs.edit().putString("orderAlipayUrl", alipayUrl)
                                                .putString("orderAlipayOrder", orderId).apply();
                                    }
                                    String orderInfo = info.optString("orderInfo", "");
                                    boolean hasOrderInfo = payload.optBoolean("hasOrderInfo", false) || !orderInfo.isEmpty();
                                    boolean query = payload.optBoolean("skipPay", false)
                                            || payload.optBoolean("jumpToQuery", false);
                                    payload = new JSONObject().put("confirming", query).put("opened", false)
                                            .put("channel", payload.optString("channel", ""))
                                            .put("hasOrderInfo", hasOrderInfo);
                                    if (alipayUrl.isEmpty() && !query) {
                                        issue = hasOrderInfo
                                                ? "U净只返回了支付宝订单串，当前版本无法直接拉起；请用官方 App 完成支付"
                                                : "U净未返回可拉起的支付宝链接，请在 U净官方 App 完成这笔订单";
                                    }
                                }
                                if (UjingApi.succeeded(result) && payload != null && "orderDetail".equals(op)
                                        && orderId.equals(prefs.getString("orderId", ""))
                                        && terminalUjingOrder(payload.optInt("status", -1))) {
                                    clearUjingOrder(prefs).apply();
                                }
                            }
                            if (result.optInt("code", -999) == 401) {
                                String[] current = ujingVault == null ? null : ujingVault.read();
                                if (current != null && token.equals(current[1])) {
                                    ujingVault.forget();
                                    clearUjingOrder(prefs).remove("serviceSubjectId").apply();
                                }
                                if (current != null) java.util.Arrays.fill(current, null);
                                data.put("loggedIn", false);
                            } else if (UjingApi.succeeded(result)) {
                                if (payload == null) issue = "U净返回的数据缺少必要信息";
                                else {
                                    if ("scan".equals(op)) payload.remove("mobile");
                                    if ("programs".equals(op)) payload.remove("storeMobile");
                                    for (String identifier : new String[]{"orderId", "deviceId", "storeId", "serviceSubjectId"}) {
                                        if (!payload.isNull(identifier)) payload.put(identifier, payload.optString(identifier));
                                    }
                                    data.put("result", payload);
                                }
                            }
                            break;
                        }
                        default:
                            issue = "当前操作暂未开放";
                    }
                    if (issue.isEmpty() && result != null && !UjingApi.succeeded(result)) {
                        issue = UjingApi.describe(result.optInt("code", -999), result.optString("msg"));
                    }
                } catch (Exception error) {
                    issue = "网络异常，请稍后重试";
                }
                final String problem = issue == null ? "" : issue;
                final String paymentLink = alipayUrl;
                runOnUiThread(() -> {
                    if (mainBridge != this || screen == null || isDestroyed() || isFinishing()) return;
                    String finalProblem = problem;
                    if (finalProblem.isEmpty() && !paymentLink.isEmpty()) {
                        try {
                            android.net.Uri link = android.net.Uri.parse(paymentLink);
                            String scheme = link.getScheme() == null ? "" : link.getScheme().toLowerCase(java.util.Locale.ROOT);
                            String host = link.getHost() == null ? "" : link.getHost().toLowerCase(java.util.Locale.ROOT);
                            if (paymentLink.length() > 8192) {
                                finalProblem = "U净返回的支付链接过长";
                            } else if ("alipays".equals(scheme)) {
                                startActivity(new Intent(Intent.ACTION_VIEW, link).setPackage("com.eg.android.AlipayGphone"));
                                data.put("opened", true);
                            } else if ("https".equals(scheme) && host.endsWith(".alipay.com")) {
                                startActivity(new Intent(Intent.ACTION_VIEW, link));
                                data.put("opened", true);
                            } else {
                                finalProblem = "U净返回的支付链接不可用";
                            }
                        } catch (android.content.ActivityNotFoundException | SecurityException | IllegalArgumentException
                                 | org.json.JSONException e) {
                            finalProblem = "无法打开支付宝，请查看原订单后重试";
                        }
                    }
                    if (finalProblem.isEmpty() && data.optBoolean("bringAlipayTask", false)) {
                        try {
                            if (!bringAlipayTaskToFront()) {
                                Intent launch = getPackageManager().getLaunchIntentForPackage("com.eg.android.AlipayGphone");
                                if (launch == null) finalProblem = "这台设备未安装支付宝";
                                else { startActivity(launch); data.put("opened", true); }
                            } else {
                                data.put("opened", true);
                            }
                        } catch (Exception e) {
                            finalProblem = "无法切回支付宝";
                        }
                    }
                    screen.evaluateJavascript("window.ujingResult?.(" + org.json.JSONObject.quote(id) + ","
                            + data + "," + org.json.JSONObject.quote(finalProblem) + ")", null);
                });
            }).start();
        }

        private android.content.SharedPreferences.Editor clearUjingOrder(android.content.SharedPreferences prefs) {
            return prefs.edit().remove("orderId").remove("orderDeviceId").remove("orderPending")
                    .remove("orderStoreId").remove("orderDeviceTypeId").remove("orderMacAddress")
                    .remove("orderModuleType").remove("orderServiceSubjectId")
                    .remove("orderAlipayUrl").remove("orderAlipayOrder");
        }

        private boolean validUjingOrder(String id) {
            return id.matches("[0-9]{1,32}") && !id.matches("0+");
        }

        private boolean terminalUjingOrder(int status) {
            return status >= 50 && status <= 54;
        }

        @JavascriptInterface public void ilifeCall(String id, String op, String params) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}") || op == null || params == null) return;
            final org.json.JSONObject args;
            try { args = new org.json.JSONObject(params); } catch (org.json.JSONException e) { return; }
            new Thread(() -> {
                org.json.JSONObject data = new org.json.JSONObject();
                String issue = "";
                try {
                    String token = "";
                    String phone = "";
                    String[] pair = ilifeVault == null ? null : ilifeVault.read();
                    if (pair != null) { phone = pair[0] == null ? "" : pair[0]; token = pair[1] == null ? "" : pair[1]; }
                    if (pair != null) java.util.Arrays.fill(pair, null);
                    switch (op) {
                        case "session": {
                            data.put("loggedIn", !token.isEmpty()).put("phone", phone);
                            break;
                        }
                        case "sendCode": {
                            org.json.JSONObject r = IlifeApi.sendCode(args.optString("phone"), args.optString("captcha"), args.optString("seed"));
                            issue = IlifeApi.describe(r.optInt("code", -999), r.optString("msg"));
                            break;
                        }
                        case "login": {
                            String target = args.optString("phone");
                            org.json.JSONObject r = IlifeApi.login(target, args.optString("sms"));
                            int code = r.optInt("code", -999);
                            if (code == 0) {
                                org.json.JSONObject al = r.optJSONObject("data") == null ? new org.json.JSONObject()
                                        : r.optJSONObject("data").optJSONObject("al");
                                String newToken = al == null ? "" : al.optString("token");
                                String uid = al == null ? "" : al.optString("uid");
                                if (newToken.isEmpty()) { issue = "登录没有返回凭证，请重试"; break; }
                                if (ilifeVault != null) ilifeVault.save(target, newToken);
                                try { IlifeApi.setUseScore(newToken, 1); } catch (Exception ignored) {}
                                if (!uid.isEmpty()) {
                                    getSharedPreferences("ilife", MODE_PRIVATE).edit()
                                            .putString("uid", uid).apply();
                                }
                                data.put("loggedIn", true).put("phone", target).put("uid", uid);
                            } else {
                                issue = IlifeApi.describe(code, r.optString("msg"));
                            }
                            break;
                        }
                        case "logout": {
                            if (ilifeVault != null) ilifeVault.forget();
                            data.put("loggedIn", false);
                            break;
                        }
                        case "status": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            org.json.JSONObject r = IlifeApi.deviceStatus(args.optString("did"), token);
                            int code = r.optInt("code", -999);
                            if (code != 0) { issue = IlifeApi.describe(code, r.optString("msg")); break; }
                            org.json.JSONObject d = r.optJSONObject("data");
                            org.json.JSONObject dev = d == null ? null : d.optJSONObject("device");
                            org.json.JSONObject gene = dev == null ? null : dev.optJSONObject("gene");
                            double reading = gene == null ? Double.NaN : gene.optDouble("out");
                            data.put("online", dev == null ? JSONObject.NULL : dev.opt("status"))
                                .put("running", gene == null ? 0 : gene.optInt("status"))
                                .put("out", Double.isFinite(reading) ? reading : JSONObject.NULL)
                                .put("prepay", d != null && d.optBoolean("prepay"));
                            break;
                        }
                        case "start": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            try { IlifeApi.setUseScore(token, 1); } catch (Exception ignored) {}
                            org.json.JSONObject r = IlifeApi.start(args.optString("did"), token);
                            int code = r.optInt("code", -999);
                            if (code != 0) issue = IlifeApi.describe(code, r.optString("msg"));
                            break;
                        }
                        case "end": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            org.json.JSONObject r = IlifeApi.end(args.optString("did"), token);
                            int code = r.optInt("code", -999);
                            if (code != 0) issue = IlifeApi.describe(code, r.optString("msg"));
                            break;
                        }
                        case "scoreBalance": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            JSONObject r = IlifeApi.scoreBalance(token);
                            int code = r.optInt("code", -999);
                            if (code != 0) { issue = IlifeApi.describe(code, r.optString("msg")); break; }
                            JSONObject contents = r.optJSONObject("data");
                            JSONObject account = contents == null ? null : contents.optJSONObject("accScoreRsp");
                            int score = account == null ? -1 : account.optInt("score", -1);
                            if (score < 0) { issue = "暂时无法读取积分余额"; break; }
                            data.put("score", score);
                            break;
                        }
                        case "openUrl": {
                            String url = args.optString("url", "");
                            if (!url.startsWith("http://") && !url.startsWith("https://")) {
                                issue = "链接无效";
                                break;
                            }
                            final String target = url;
                            runOnUiThread(() -> {
                                try {
                                    Intent view = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(target));
                                    view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                    startActivity(view);
                                } catch (Exception error) {
                                    android.widget.Toast.makeText(MainActivity.this, "没有可打开的浏览器",
                                            android.widget.Toast.LENGTH_SHORT).show();
                                }
                            });
                            break;
                        }
                        case "points": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            try {
                                String action = args.optString("action", "load");
                                if ("signin".equals(action)) {
                                    data = signInPoints(token, args);
                                } else if ("run".equals(action)) {
                                    data = runPoints(token);
                                } else if ("status".equals(action)) {
                                    data = pointsStatus();
                                } else {
                                    data = loadPoints(token);
                                }
                            } catch (PointsError error) {
                                issue = error.getMessage();
                            }
                            break;
                        }
                        case "device": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            org.json.JSONObject home = IlifeApi.deviceHome(args.optString("did"), token);
                            int homeCode = home.optInt("code", -999);
                            if (homeCode != 0) { issue = IlifeApi.describe(homeCode, home.optString("msg")); break; }
                            org.json.JSONObject hd = home.optJSONObject("data");
                            org.json.JSONObject dev = hd == null ? null : hd.optJSONObject("device");
                            org.json.JSONObject wallet = hd == null ? null : hd.optJSONObject("wallet");
                            if (dev != null) {
                                data.put("name", dev.optString("name"));
                                org.json.JSONObject bm = dev.optJSONObject("bm");
                                data.put("unit", bm == null ? "" : bm.optString("unit"));
                                org.json.JSONObject addr = dev.optJSONObject("addr");
                                if (addr != null) {
                                    String where = addr.optString("city") + addr.optString("dist");
                                    String detail = addr.optString("detail");
                                    data.put("address", where + " " + detail);
                                }
                                org.json.JSONObject gene = dev.optJSONObject("gene");
                                if (gene != null) data.put("status", gene.optInt("status", -1));
                            }
                            if (wallet != null) {
                                data.put("cash", wallet.optDouble("olCash", 0))
                                    .put("gift", wallet.optDouble("ofGift", 0));
                            }
                            break;
                        }
                        case "billDetail": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            org.json.JSONObject full = IlifeApi.billFull(args.optString("id"), token);
                            int fullCode = full.optInt("code", -999);
                            if (fullCode != 0) { issue = IlifeApi.describe(fullCode, full.optString("msg")); break; }
                            org.json.JSONObject fd = full.optJSONObject("data");
                            org.json.JSONObject bill = fd == null ? null : fd.optJSONObject("bill");
                            if (bill == null) { issue = "账单明细为空"; break; }
                            data.put("id", bill.optString("id"))
                                .put("payment", bill.optDouble("payment", 0))
                                .put("discount", bill.optDouble("discount", 0))
                                .put("msg", bill.optString("msg"))
                                .put("oid", bill.optString("oid"))
                                .put("ctime", bill.optLong("ctime", 0));
                            org.json.JSONObject bdev = bill.optJSONObject("dev");
                            if (bdev != null) {
                                data.put("deviceName", bdev.optString("name"));
                                org.json.JSONObject bbm = bdev.optJSONObject("bm");
                                data.put("deviceModel", bbm == null ? "" : bbm.optString("model"));
                                data.put("deviceBrand", bbm == null ? "" : bbm.optString("brand"));
                            }
                            break;
                        }
                        case "todaySpend": {
                            data.put("loggedIn", !token.isEmpty());
                            if (token.isEmpty()) break;
                            JSONObject reply = IlifeApi.todaySpend(token);
                            int code = reply.optInt("code", -999);
                            if (code == -21 || code == -99) data.put("loggedIn", false);
                            if (code != 0) issue = IlifeApi.describe(code, reply.optString("msg"));
                            else data.put("date", reply.getString("date")).put("cents", reply.getLong("cents"));
                            break;
                        }
                        case "bills": {
                            if (token.isEmpty()) { issue = "请先登录慧生活"; break; }
                            org.json.JSONObject r = IlifeApi.bills(token);
                            int code = r.optInt("code", -999);
                            if (code != 0) { issue = IlifeApi.describe(code, r.optString("msg")); break; }
                            org.json.JSONArray src = r.optJSONArray("data");
                            org.json.JSONArray out = new org.json.JSONArray();
                            for (int i = 0; src != null && i < src.length() && i < 3; i++) {
                                org.json.JSONObject b = src.optJSONObject(i);
                                if (b == null) continue;
                                double payment = b.optDouble("payment");
                                org.json.JSONArray promotions = new org.json.JSONArray();
                                org.json.JSONArray entries = b.optJSONArray("promo");
                                for (int j = 0; entries != null && j < entries.length(); j++) {
                                    JSONObject promo = entries.optJSONObject(j);
                                    double discount = promo == null ? Double.NaN : promo.optDouble("discount");
                                    if (promo != null && promo.optInt("type") == 4 && Double.isFinite(discount) && discount >= 0) {
                                        promotions.put(discount);
                                    }
                                }
                                out.put(new org.json.JSONObject()
                                    .put("msg", b.optString("msg", b.optString("message")))
                                    .put("did", b.optString("did", b.optString("deviceId")))
                                    .put("payment", Double.isFinite(payment) && payment >= 0 ? payment : JSONObject.NULL)
                                    .put("scoreDiscount", promotions)
                                    .put("time", b.optLong("ctime")));
                            }
                            data.put("bills", out);
                            break;
                        }
                        default:
                            issue = "未知操作";
                    }
                } catch (Exception error) {
                    issue = "网络异常，请稍后重试";
                }
                final String reply = data.toString();
                final String problem = issue == null ? "" : issue;
                runOnUiThread(() -> {
                    if (screen == null || isDestroyed() || isFinishing()) return;
                    screen.evaluateJavascript("window.ilifeResult?.(" + org.json.JSONObject.quote(id) + ","
                            + reply + "," + org.json.JSONObject.quote(problem) + ")", null);
                });
            }).start();
        }

        @JavascriptInterface public void verifyLibraryLogin() {
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing() || screen == null
                        || !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                startActivity(new Intent(MainActivity.this, LibraryLoginActivity.class));
            });
        }

        @JavascriptInterface public void libraryCall(String id, String op, String params) {
            if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return;
            if (!"search".equals(op) && !"items".equals(op) && !"dict".equals(op) && !"covers".equals(op)) return;
            if (params != null && params.length() > 8192) return;
            LibraryApi api = library;
            if (api != null) api.call(id, op, params);
        }

        @JavascriptInterface public void copyLibraryCallNumber(String callNumber) {
            if (callNumber == null || callNumber.trim().isEmpty() || callNumber.length() > 256) return;
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing() || screen == null
                        || !"file:///android_asset/index.html".equals(screen.getUrl())) return;
                ClipboardManager clipboard = getSystemService(ClipboardManager.class);
                if (clipboard == null) return;
                clipboard.setPrimaryClip(ClipData.newPlainText("索书号", callNumber));
                if (android.os.Build.VERSION.SDK_INT < 33) {
                    android.widget.Toast.makeText(MainActivity.this, "已复制索书号",
                            android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface public void logout(String scope) {
            runOnUiThread(() -> {
                if (!(screen != null && "file:///android_asset/index.html".equals(screen.getUrl())) || clearingSession) return;
                if (!"all".equals(scope) && !"school".equals(scope)) return;
                if (sync != null) {
                    // 卡住的同步会一直占着 sync，退出登录原来直接 return，看起来就是「点了没反应」。
                    AccountSync.debug("logout cancels running sync " + sync.kind());
                    sync.close();
                    sync = null;
                }
                clearingSession = true;
                AccountSync.debug("logout start scope=" + scope);
                CookieManager cookies = CookieManager.getInstance();
                Runnable complete = () -> {
                    cookies.flush();
                    getPreferences(MODE_PRIVATE).edit().remove("confirmedSchoolAccount").apply();
                    clearingSession = false;
                    if (screen != null && !isDestroyed() && !isFinishing()) {
                        screen.evaluateJavascript("window.accountResult({cleared:true},'',false)", null);
                    }
                };
                // 清理是一串 CookieManager 回调，任何一步不回话都会把 clearingSession 永久卡住：
                // 调试包 6 秒还没收尾就记一条日志并强制解锁，正式包行为不变。
                final Runnable forceDone = complete;
                new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                    if (!clearingSession) return;
                    AccountSync.debug("logout watchdog: clearing still true after 6s, unlocking");
                    clearingSession = false;
                    forceDone.run();
                }, 6000);
                if (!schoolVault.forget()) {
                    clearingSession = false;
                    syncComplete(null, "未能删除本机保存的学校凭据，请重试", false);
                    return;
                }
                AccountSync.debug("vault forgotten, clearing cookies");
                if ("all".equals(scope)) {
                    AccountSync.debug("logout all: forgetting learning vault");
                    if (!learningVault.forget()) {
                        clearingSession = false;
                        syncComplete(null, "未能删除本机保存的学习通凭据，请重试", false);
                        return;
                    }
                    cookies.removeAllCookies(ignored -> {
                        AccountSync.debug("logout all: cookies removed");
                        complete.run();
                    });
                }
                else AccountSync.clearSchoolSession(() -> AccountSync.clearCampusSession(complete));
            });
        }

        // ---- 慧生活积分 ----

        private String todayKey() {
            return new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
                    .format(new java.util.Date());
        }

        private boolean isDayLocked() {
            return todayKey().equals(getSharedPreferences("ilife", MODE_PRIVATE)
                    .getString("pointsFullDay", ""));
        }

        private long millisUntilTomorrow() {
            java.util.Calendar next = java.util.Calendar.getInstance();
            next.add(java.util.Calendar.DAY_OF_YEAR, 1);
            next.set(java.util.Calendar.HOUR_OF_DAY, 0);
            next.set(java.util.Calendar.MINUTE, 0);
            next.set(java.util.Calendar.SECOND, 0);
            next.set(java.util.Calendar.MILLISECOND, 0);
            return Math.max(0L, next.getTimeInMillis() - System.currentTimeMillis());
        }

        private org.json.JSONObject pointsStatus() throws Exception {
            boolean locked = isDayLocked();
            long wait;
            if (locked) {
                wait = millisUntilTomorrow();
            } else {
                long last = getSharedPreferences("ilife", MODE_PRIVATE).getLong("pointsAt", 0);
                wait = Math.max(0L, 10 * 60 * 1000L - (System.currentTimeMillis() - last));
            }
            return new org.json.JSONObject().put("dayLocked", locked).put("wait", wait);
        }

        private org.json.JSONObject loadPoints(String token) throws Exception {
            org.json.JSONObject mission = IlifeApi.missions(token);
            if (mission.optInt("code", -999) != 0)
                throw new PointsError(IlifeApi.describe(mission.optInt("code", -999), mission.optString("msg")));
            org.json.JSONObject md = mission.optJSONObject("data");
            org.json.JSONObject missionScore = md == null ? null : md.optJSONObject("accScoreRsp");

            org.json.JSONObject acc = null;
            try {
                org.json.JSONObject response = IlifeApi.accScore(token);
                if (response.optInt("code", -999) == 0) acc = response.optJSONObject("data");
            } catch (Exception ignored) { }
            org.json.JSONObject limitsData = acc != null ? acc : missionScore;
            org.json.JSONObject dailyData = limitsData;
            if (dailyData != null && dailyData.optJSONObject("daily") == null && missionScore != null) {
                dailyData = missionScore;
            }

            int weekday = weekdayMon1();
            int mask = weekMask(dailyData);
            boolean signed = (mask & (1 << (weekday - 1))) != 0;
            long ltime = dailyLong(dailyData, "ltime");
            if (ltime > 0 && sameLocalDay(ltime, System.currentTimeMillis())) signed = true;

            org.json.JSONArray tasks = new org.json.JSONArray();
            org.json.JSONObject counts = new org.json.JSONObject();
            org.json.JSONArray missions = md == null ? null : md.optJSONArray("missions");
            for (int i = 0; missions != null && i < missions.length(); i++) {
                org.json.JSONObject m = missions.optJSONObject(i);
                if (m == null) continue;
                String name = m.optString("name", "任务");
                String refId = m.optString("refId", "");
                int score = m.optInt("score", 0);
                int limit = m.optInt("limit", 0);
                if (refId.isEmpty() || score <= 0 || score > 100 || limit <= 0) continue;
                if (!m.optString("url", "").isEmpty()) continue;
                if (name.contains("权益") || name.contains("借贷") || name.contains("贷款")) continue;
                int done = Math.min(limit, doneCount(limitsData, refId));
                tasks.put(new org.json.JSONObject().put("name", name).put("refId", refId)
                        .put("score", score).put("limit", limit).put("done", done)
                        .put("url", m.optString("url", "")));
                counts.put(refId, done);
            }

            long last = getSharedPreferences("ilife", MODE_PRIVATE).getLong("pointsAt", 0);
            boolean dayLocked = isDayLocked();
            long wait = dayLocked ? millisUntilTomorrow()
                    : Math.max(0L, 10 * 60 * 1000L - (System.currentTimeMillis() - last));
            org.json.JSONObject daily = md == null ? null : md.optJSONObject("dailyRSP");
            int total = totalValue(missionScore);
            if (acc != null && acc.has("totalScore")) total = totalValue(acc);
            return new org.json.JSONObject()
                    .put("score", scoreValue(missionScore != null ? missionScore : limitsData))
                    .put("total", total)
                    .put("signed", signed)
                    .put("signAdId", daily == null ? "DAILY_CHECK_IN" : daily.optString("adId", "DAILY_CHECK_IN"))
                    .put("signScore", daily == null ? 5 : daily.optInt("score", 5))
                    .put("weekday", weekday)
                    .put("wait", wait)
                    .put("dayLocked", dayLocked)
                    .put("tasks", tasks)
                    .put("counts", counts);
        }

        private org.json.JSONObject signInPoints(String token, org.json.JSONObject args) throws Exception {
            if (isDayLocked()) throw new PointsError("今天已经跑满，明天再来");
            if (pointsRunning) throw new PointsError("上一轮还在跑，请稍候");
            pointsRunning = true;
            try {
                String uid = IlifeApi.uidOf(token);
                if (uid.isEmpty()) uid = getSharedPreferences("ilife", MODE_PRIVATE).getString("uid", "");
                if (uid.isEmpty()) throw new PointsError("取不到账号标识，请重新登录");
                getSharedPreferences("ilife", MODE_PRIVATE).edit().putString("uid", uid).apply();

                int weekday = args.optInt("weekday", weekdayMon1());
                String adId = args.optString("adId", "DAILY_CHECK_IN");
                int score = args.optInt("score", 5);
                int winner = getSharedPreferences("ilife", MODE_PRIVATE).getInt("pointsProtocol", 0);
                org.json.JSONObject last = null;
                int code = -999;
                boolean signatureBlocked = true;
                for (int candidate : candidateOrder(winner)) {
                    last = IlifeApi.scoreSend(token, uid, adId, true, weekday, score, candidate);
                    code = last.optInt("code", -999);
                    if (code == 0 || code == 200) {
                        if (candidate != winner) {
                            getSharedPreferences("ilife", MODE_PRIVATE).edit()
                                    .putInt("pointsProtocol", candidate).apply();
                        }
                        return new org.json.JSONObject().put("signed", true);
                    }
                    if (!IlifeApi.isSignatureFailure(last)) { signatureBlocked = false; break; }
                }
                if (signatureBlocked) throw new PointsError("签名校验未通过，接口可能已改版");
                throw new PointsError(IlifeApi.describe(code, last == null ? "" : last.optString("msg")));
            } finally {
                pointsRunning = false;
            }
        }

        private org.json.JSONObject runPoints(String token) throws Exception {
            if (isDayLocked()) throw new PointsError("今天已经跑满，明天再来");
            long last = getSharedPreferences("ilife", MODE_PRIVATE).getLong("pointsAt", 0);
            long wait = 10 * 60 * 1000L - (System.currentTimeMillis() - last);
            if (wait > 0) throw new PointsError("刚领过，还要等 " + ((wait + 59999) / 60000) + " 分钟");
            if (pointsRunning) throw new PointsError("上一轮还在跑，请稍候");
            pointsRunning = true;
            try {
                return runPointsLocked(token);
            } finally {
                pointsRunning = false;
            }
        }

        private org.json.JSONObject runPointsLocked(String token) throws Exception {
            // uid 以 /acc/view-info 的 id 为准；登录响应里的 uid 只作为兜底。
            String uid = IlifeApi.uidOf(token);
            if (uid.isEmpty()) uid = getSharedPreferences("ilife", MODE_PRIVATE).getString("uid", "");
            if (uid.isEmpty()) throw new PointsError("登录信息不完整，请重新登录");
            getSharedPreferences("ilife", MODE_PRIVATE).edit().putString("uid", uid).apply();

            org.json.JSONObject mission = IlifeApi.missions(token);
            if (mission.optInt("code", -999) != 0)
                throw new PointsError(IlifeApi.describe(mission.optInt("code", -999), mission.optString("msg")));
            org.json.JSONObject md = mission.optJSONObject("data");
            org.json.JSONObject missionScore = md == null ? null : md.optJSONObject("accScoreRsp");

            org.json.JSONObject acc = null;
            try {
                org.json.JSONObject response = IlifeApi.accScore(token);
                if (response.optInt("code", -999) == 0) acc = response.optJSONObject("data");
            } catch (Exception ignored) { }
            org.json.JSONObject limitsData = acc != null ? acc : missionScore;
            org.json.JSONObject dailyData = limitsData;
            if (dailyData != null && dailyData.optJSONObject("daily") == null && missionScore != null) {
                dailyData = missionScore;
            }

            int startScore = scoreValue(missionScore != null ? missionScore : limitsData);
            int startTotal = totalValue(missionScore);
            if (acc != null && acc.has("totalScore")) startTotal = totalValue(acc);
            int weekday = weekdayMon1();
            int mask = weekMask(dailyData);
            boolean signed = (mask & (1 << (weekday - 1))) != 0;
            long ltime = dailyLong(dailyData, "ltime");
            if (ltime > 0 && sameLocalDay(ltime, System.currentTimeMillis())) signed = true;

            java.util.Map<String, Integer> counts = new java.util.HashMap<>();
            readLimits(limitsData, counts);
            java.util.Map<String, Integer> ledger = readLedgerCounts(token);
            for (java.util.Map.Entry<String, Integer> entry : ledger.entrySet()) {
                if (!counts.containsKey(entry.getKey())) counts.put(entry.getKey(), entry.getValue());
            }

            org.json.JSONObject daily = md == null ? null : md.optJSONObject("dailyRSP");
            String signAd = daily == null ? "" : daily.optString("adId", "");
            int signScore = daily == null ? 0 : daily.optInt("score", 0);
            if (!signAd.isEmpty()) {
                Integer signDone = counts.get(signAd);
                if (signDone != null && signDone > 0) signed = true;
            }

            org.json.JSONArray items = new org.json.JSONArray();
            java.util.List<org.json.JSONObject> attempts = new java.util.ArrayList<>();
            if (signed) {
                emit(items, pointsItem("每日签到", 0, "skipped", "今日已签到"));
            } else if (!signAd.isEmpty() && signScore > 0) {
                attempts.add(new org.json.JSONObject().put("name", "每日签到").put("adId", signAd)
                        .put("score", signScore).put("signIn", true).put("weekday", weekday));
            }

            org.json.JSONArray missions = md == null ? null : md.optJSONArray("missions");
            boolean truncated = false;
            for (int i = 0; missions != null && i < missions.length(); i++) {
                if (attempts.size() >= 30) { truncated = true; break; }
                org.json.JSONObject m = missions.optJSONObject(i);
                if (m == null) continue;
                String name = m.optString("name", "任务");
                String refId = m.optString("refId", "");
                int score = m.optInt("score", 0);
                int limit = m.optInt("limit", 0);
                if (refId.isEmpty() || score <= 0 || score > 100 || limit <= 0) continue;
                if (!m.optString("url", "").isEmpty()) continue;
                if (name.contains("权益") || name.contains("借贷") || name.contains("贷款")) continue;
                int done = counts.containsKey(refId) ? counts.get(refId) : 0;
                int runs = done == Integer.MAX_VALUE ? 0 : Math.max(0, limit - done);
                if (runs == 0) {
                    emit(items, pointsItem(name, 0, "skipped", "今日已达上限"));
                    continue;
                }
                int allowed = Math.min(runs, 30 - attempts.size());
                if (allowed < runs) truncated = true;
                for (int r = 0; r < allowed; r++) {
                    attempts.add(new org.json.JSONObject().put("name", name).put("adId", refId)
                            .put("score", score).put("signIn", false).put("weekday", weekday));
                }
            }

            int winner = getSharedPreferences("ilife", MODE_PRIVATE).getInt("pointsProtocol", 0);
            int gainedSum = 0;
            boolean anyFailure = false;
            String stopped = "";
            String message = "";
            for (int i = 0; i < attempts.size() && stopped.isEmpty(); i++) {
                org.json.JSONObject task = attempts.get(i);
                String adId = task.optString("adId");
                String name = task.optString("name");
                int score = task.optInt("score", 0);
                boolean signIn = task.optBoolean("signIn");
                int taskWeekday = task.optInt("weekday", weekday);
                int used = winner;
                int code = -999;
                org.json.JSONObject response = null;
                boolean signatureBlocked = true;
                try {
                    for (int candidate : candidateOrder(winner)) {
                        response = IlifeApi.scoreSend(token, uid, adId, signIn, taskWeekday, score, candidate);
                        code = response.optInt("code", -999);
                        if (code == 0 || code == 200) { used = candidate; signatureBlocked = false; break; }
                        if (!IlifeApi.isSignatureFailure(response)) { signatureBlocked = false; break; }
                    }
                } catch (Exception error) {
                    emit(items, pointsItem(name, 0, "failed", "网络异常"));
                    stopped = "network";
                    message = "网络异常，已停止";
                    break;
                }

                if (code == 0 || code == 200) {
                    if (used != winner) {
                        winner = used;
                        getSharedPreferences("ilife", MODE_PRIVATE).edit()
                                .putInt("pointsProtocol", winner).apply();
                    }
                    gainedSum += score;
                    if (signIn) signed = true;
                    emit(items, pointsItem(name, score, "ok", null));
                } else if (signatureBlocked) {
                    emit(items, pointsItem(name, 0, "failed", "签名校验未通过"));
                    stopped = "signature";
                    message = "签名校验未通过，接口可能已改版";
                    break;
                } else if (code == -98) {
                    emit(items, pointsItem(name, 0, "failed", "操作太频繁"));
                    stopped = "-98";
                    message = "操作太频繁，今天先到这";
                    break;
                } else if (code == -99) {
                    emit(items, pointsItem(name, 0, "failed", "登录已过期"));
                    stopped = "-99";
                    message = "登录已过期，请重新登录";
                    break;
                } else {
                    anyFailure = true;
                    emit(items, pointsItem(name, 0, "failed",
                            IlifeApi.describe(code, response == null ? "" : response.optString("msg"))));
                    // 同一任务的剩余次数不再尝试，继续下一个任务。
                    int next = i + 1;
                    while (next < attempts.size() && adId.equals(attempts.get(next).optString("adId"))) next++;
                    i = next - 1;
                }

                if (i + 1 < attempts.size() && !sleepPoints(30000L)) {
                    stopped = "interrupted";
                    message = "已停止";
                }
            }

            // 到账核验：acc-score 读累计分，mission-lst 读可用分，两个来源合并。
            int endScore = startScore;
            int endTotal = startTotal;
            boolean verified = false;
            try {
                org.json.JSONObject after = IlifeApi.accScore(token);
                org.json.JSONObject afterData = after.optInt("code", -999) == 0
                        ? after.optJSONObject("data") : null;
                if (afterData != null) {
                    if (afterData.has("totalScore")) {
                        endTotal = totalValue(afterData);
                        verified = true;
                    }
                    if (afterData.has("validScore")) endScore = scoreValue(afterData);
                }
            } catch (Exception ignored) { }
            try {
                org.json.JSONObject after = IlifeApi.missions(token);
                org.json.JSONObject afterData = after.optInt("code", -999) == 0
                        ? after.optJSONObject("data") : null;
                org.json.JSONObject afterScore = afterData == null ? null : afterData.optJSONObject("accScoreRsp");
                if (afterScore != null) {
                    endScore = scoreValue(afterScore);
                    if (afterScore.has("totalScore")) {
                        endTotal = totalValue(afterScore);
                        verified = true;
                    }
                }
            } catch (Exception ignored) { }
            int gained = verified ? Math.max(0, endTotal - startTotal) : gainedSum;

            boolean signRequired = !signAd.isEmpty() && signScore > 0;
            boolean full = !anyFailure && stopped.isEmpty() && !truncated
                    && (!signRequired || signed);
            if (full) {
                getSharedPreferences("ilife", MODE_PRIVATE).edit()
                        .putString("pointsFullDay", todayKey()).apply();
            }

            if (!attempts.isEmpty() && stopped.isEmpty()) {
                getSharedPreferences("ilife", MODE_PRIVATE).edit()
                        .putLong("pointsAt", System.currentTimeMillis()).apply();
            }
            long waitAfter;
            if (full) waitAfter = millisUntilTomorrow();
            else if (!attempts.isEmpty() && stopped.isEmpty()) waitAfter = 10 * 60 * 1000L;
            else if ("-98".equals(stopped)) waitAfter = 10 * 60 * 1000L;
            else waitAfter = 0;
            if (message.isEmpty()) {
                if (full) message = "今天已经跑满，明天再来";
                else if (attempts.isEmpty()) message = "今天能领的都领过了";
                else if (gained == 0 && verified) message = "请求已发送，但未核验到积分增加";
            }

            org.json.JSONObject result = new org.json.JSONObject()
                    .put("score", endScore).put("total", endTotal)
                    .put("gained", gained).put("items", items).put("verified", verified)
                    .put("wait", waitAfter).put("dayLocked", full);
            if (!stopped.isEmpty()) result.put("stopped", stopped);
            if (!message.isEmpty()) result.put("message", message);
            return result;
        }

        private int scoreValue(org.json.JSONObject data) {
            if (data == null) return 0;
            int value = data.optInt("validScore", Integer.MIN_VALUE);
            if (value != Integer.MIN_VALUE) return Math.max(0, value);
            return Math.max(0, data.optInt("score", 0));
        }

        private int totalValue(org.json.JSONObject data) {
            if (data == null) return 0;
            return Math.max(0, data.optInt("totalScore", scoreValue(data)));
        }

        private int weekMask(org.json.JSONObject data) {
            org.json.JSONObject daily = data == null ? null : data.optJSONObject("daily");
            return daily == null ? 0 : daily.optInt("week", 0);
        }

        private long dailyLong(org.json.JSONObject data, String key) {
            org.json.JSONObject daily = data == null ? null : data.optJSONObject("daily");
            return daily == null ? 0 : daily.optLong(key, 0);
        }

        private int weekdayMon1() {
            int day = java.util.Calendar.getInstance().get(java.util.Calendar.DAY_OF_WEEK);
            return day == java.util.Calendar.SUNDAY ? 7 : day - 1;
        }

        private boolean sameLocalDay(long a, long b) {
            java.util.Calendar first = java.util.Calendar.getInstance();
            java.util.Calendar second = java.util.Calendar.getInstance();
            first.setTimeInMillis(a);
            second.setTimeInMillis(b);
            return first.get(java.util.Calendar.YEAR) == second.get(java.util.Calendar.YEAR)
                    && first.get(java.util.Calendar.DAY_OF_YEAR) == second.get(java.util.Calendar.DAY_OF_YEAR);
        }

        private long todayZeroMillis() {
            java.util.Calendar zero = java.util.Calendar.getInstance();
            zero.set(java.util.Calendar.HOUR_OF_DAY, 0);
            zero.set(java.util.Calendar.MINUTE, 0);
            zero.set(java.util.Calendar.SECOND, 0);
            zero.set(java.util.Calendar.MILLISECOND, 0);
            return zero.getTimeInMillis();
        }

        private void readLimits(org.json.JSONObject data, java.util.Map<String, Integer> out) {
            org.json.JSONArray limits = data == null ? null : data.optJSONArray("limits");
            for (int i = 0; limits != null && i < limits.length(); i++) {
                org.json.JSONObject row = limits.optJSONObject(i);
                if (row == null) continue;
                String refId = row.optString("refId", "");
                if (refId.isEmpty()) continue;
                int value = row.optInt("limit", 0);
                out.put(refId, value < 0 ? Integer.MAX_VALUE : value);
            }
        }

        private int doneCount(org.json.JSONObject data, String refId) {
            org.json.JSONArray limits = data == null ? null : data.optJSONArray("limits");
            for (int i = 0; limits != null && i < limits.length(); i++) {
                org.json.JSONObject row = limits.optJSONObject(i);
                if (row == null || !refId.equals(row.optString("refId", ""))) continue;
                int value = row.optInt("limit", 0);
                return value < 0 ? Integer.MAX_VALUE : value;
            }
            return 0;
        }

        private java.util.Map<String, Integer> readLedgerCounts(String token) {
            java.util.Map<String, Integer> counts = new java.util.HashMap<>();
            try {
                org.json.JSONObject ledger = IlifeApi.scoreLedger(token);
                if (ledger.optInt("code", -999) != 0) return counts;
                Object raw = ledger.opt("data");
                org.json.JSONArray rows = null;
                if (raw instanceof org.json.JSONArray) {
                    rows = (org.json.JSONArray) raw;
                } else if (raw instanceof org.json.JSONObject) {
                    org.json.JSONObject data = (org.json.JSONObject) raw;
                    rows = data.optJSONArray("list");
                    if (rows == null) rows = data.optJSONArray("records");
                    if (rows == null) rows = data.optJSONArray("searchResult");
                }
                long zero = todayZeroMillis();
                for (int i = 0; rows != null && i < rows.length(); i++) {
                    org.json.JSONObject row = rows.optJSONObject(i);
                    if (row == null || row.optLong("ctime", 0) < zero) continue;
                    org.json.JSONObject data = row.optJSONObject("data");
                    String ad = data == null ? "" : data.optString("adId", "");
                    if (ad.isEmpty()) ad = row.optString("adId", "");
                    if (ad.isEmpty()) ad = row.optString("refId", "");
                    if (ad.isEmpty()) continue;
                    Integer old = counts.get(ad);
                    counts.put(ad, old == null ? 1 : old + 1);
                }
            } catch (Exception ignored) { }
            return counts;
        }

        private org.json.JSONObject pointsItem(String name, int score, String status, String reason)
                throws org.json.JSONException {
            org.json.JSONObject item = new org.json.JSONObject()
                    .put("name", name).put("score", score).put("status", status);
            if (reason != null && !reason.isEmpty()) item.put("reason", reason);
            return item;
        }

        private void emit(org.json.JSONArray items, org.json.JSONObject item) {
            try { items.put(item); } catch (Exception ignored) { }
            pushPoints(item);
        }

        private void pushPoints(final org.json.JSONObject item) {
            try {
                final String json = item.toString();
                final String js = "(function(i){window.waterPointsProgress&&window.waterPointsProgress(i);"
                        + "window.pointsProgress&&window.pointsProgress(i)})(JSON.parse("
                        + org.json.JSONObject.quote(json) + "))";
                runOnUiThread(() -> {
                    if (screen == null || isDestroyed() || isFinishing()) return;
                    screen.evaluateJavascript(js, null);
                });
            } catch (Exception ignored) { }
        }

        private int[] candidateOrder(int start) {
            int first = start >= 0 && start < IlifeApi.SCORE_CANDIDATES ? start : 0;
            int[] order = new int[IlifeApi.SCORE_CANDIDATES];
            for (int i = 0; i < order.length; i++) {
                order[i] = (first + i) % IlifeApi.SCORE_CANDIDATES;
            }
            return order;
        }

        private boolean sleepPoints(long millis) {
            try {
                Thread.sleep(millis);
                return true;
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
    }
    void networkResult(String id, JSONObject data, String error) {
        runOnUiThread(() -> {
            if (!isDestroyed() && (screen != null && "file:///android_asset/index.html".equals(screen.getUrl()))) {
                screen.evaluateJavascript("window.serviceResult(" + JSONObject.quote(id) + ","
                        + (data == null ? "null" : data.toString()) + "," + JSONObject.quote(error) + ")", null);
            }
        });
    }
    private void clearTrajectorySync() {
        trajectoryRequest = "";
        if (trajectorySync != null) trajectorySync.close();
        trajectorySync = null;
    }

    private void deliverTrajectory(WebView origin, String id, String rows, String error) {
        if (origin != screen || isDestroyed() || isFinishing()
                || !"file:///android_asset/index.html".equals(origin.getUrl())) return;
        origin.evaluateJavascript("window.trajectoryResult?.(" + JSONObject.quote(id) + ","
                + (rows == null ? "null" : JSONObject.quote(rows)) + ","
                + (error == null ? "null" : JSONObject.quote(error)) + ")", null);
    }

    void librarySilentResult(String id, boolean renew, JSONObject data, String issue) {
        if (librarySync != null) librarySync.close();
        librarySync = null;
        runOnUiThread(() -> {
            if (screen == null || isDestroyed() || isFinishing()) return;
            if (renew) {
                screen.evaluateJavascript("window.libraryPersonalRenewResult?.(" + JSONObject.quote(id) + ","
                        + (data == null ? "null" : data.toString()) + ")", null);
                return;
            }
            String message = "";
            if (data == null) {
                String code = issue == null ? "" : issue;
                if ("login".equals(code)) message = "图书馆自动登录失败，请确认「我的」里保存的校园账号密码";
                else if ("captcha".equals(code)) message = "学校登录需要验证码，请手动完成一次";
                else if ("timeout".equals(code)) message = "图书馆响应超时，请稍后重试";
                else if ("network".equals(code)) message = "无法连接图书馆，请检查网络";
                else if ("blocked".equals(code)) message = "登录跳转被安全策略拦下，请稍后重试";
                else message = "未能读取馆藏数据，请稍后重试";
            }
            // 成功时第三个参数必须是 null：前端用 typeof error === "string" 判断失败，
            // 传空字符串会被当成出错。
            screen.evaluateJavascript("window.libraryPersonalResult?.(" + JSONObject.quote(id) + ","
                    + (data == null ? "null" : data.toString()) + ","
                    + (data == null ? JSONObject.quote(message) : "null") + ")", null);
        });
    }

    void libraryResult(String id, JSONObject data, String issue) {        runOnUiThread(() -> {
            if (id == null || id.isEmpty()) return;
            if (screen == null || isDestroyed() || isFinishing()) return;
            screen.evaluateJavascript("window.libraryResult && window.libraryResult(" + JSONObject.quote(id) + ","
                    + (data == null ? "null" : data.toString()) + ","
                    + JSONObject.quote(issue == null ? "" : issue) + ")", null);
        });
    }

    private static JSONObject powerIssue(String code, String message) {
        try { return new JSONObject().put("code", code).put("error", message); }
        catch (Exception ignored) { return new JSONObject(); }
    }

    void powerComplete(String id, JSONObject data, String issue) {
        runOnUiThread(() -> {
            if (id == null || id.isEmpty()) return;
            // Only the request that actually started a sync may release it; a "busy"
            // reply belongs to someone else's sync and must not clear that reference.
            if (id.equals(powerRequest)) {
                powerRequest = "";
                sync = null;
            }
            if (screen == null || isDestroyed() || isFinishing()) return;
            screen.evaluateJavascript("window.powerResult(" + JSONObject.quote(id) + ","
                    + (data == null ? "null" : data.toString()) + ","
                    + JSONObject.quote(issue == null ? "" : issue) + ")", null);
        });
    }

    void syncComplete(JSONObject data, String issue, boolean auth) {
        sync = null;
        if (screen == null || isDestroyed() || isFinishing()) return;
        screen.evaluateJavascript("window.accountResult(" + (data==null ? "null" : data.toString()) + "," + JSONObject.quote(issue) + "," + auth + ")",null);
    }
    void syncStage(String stage) {
        if (screen == null) return;
        screen.evaluateJavascript("window.accountStage(" + JSONObject.quote(stage) + ")", null);
    }
    void syncStep(String detail) {
        if (screen == null) return;
        screen.evaluateJavascript("window.accountStep(" + JSONObject.quote(detail) + ")", null);
    }
    void syncAuthenticated(JSONObject identity) {
        if (identity != null) {
            String account = identity.optString("schoolAccount");
            if (account.matches("[A-Za-z0-9-]{4,40}")) {
                getPreferences(MODE_PRIVATE).edit().putString("confirmedSchoolAccount", account).apply();
            }
        }
        if (screen == null) return;
        screen.evaluateJavascript("window.accountProgress && window.accountProgress("
                + (identity == null ? "null" : identity.toString()) + ")", null);
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        refreshSystemTheme();
    }

    @Override protected void onStart() {
        super.onStart();
        markHomeworkForeground(System.currentTimeMillis());
    }

    @Override protected void onStop() {
        markHomeworkForeground(0);
        super.onStop();
    }

    @Override protected void onResume() {
        super.onResume();
        refreshSystemTheme();
        if (screen != null) screen.evaluateJavascript("window.refreshVisibleData && window.refreshVisibleData()", null);
    }

    private void refreshSystemTheme() {
        if (screen != null) {
            screen.evaluateJavascript("window.refreshSystemTheme && window.refreshSystemTheme()", null);
        }
    }

    void showLearningVerification(boolean visible) {
        if (screen == null) return;
        screen.setVisibility(visible ? View.INVISIBLE : View.VISIBLE);
        screen.setImportantForAccessibility(visible
                ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        if (!visible) screen.bringToFront();
    }

    private void applyBarTheme(boolean light) {
        int color = light ? 0xffe7edf7 : 0xff2b3036;
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        getWindow().getDecorView().setSystemUiVisibility(light
                ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
    }

    private void tempReportProbe() {
        AccountSync.warmCampusProbe();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        tempReportProbe();
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
            AccountSync.debugLogging = true;
            android.util.Log.d("NYNU-SYNC", "debug logging on (debuggable build)");
        }
        applyBarTheme(getPreferences(MODE_PRIVATE).getBoolean("lightBars", true));
        network = new CampusNetwork(this);
        library = new LibraryApi(this);
        learningVault = new LearningVault(this);
        schoolVault = new LearningVault(this, "school");
        ilifeVault = new LearningVault(this, "ilife");
        ujingVault = new LearningVault(this, "ujing");
        root = new FrameLayout(this);
        setContentView(root);
        openMainPage();
    }

    void syncRendererGone(AccountSync sender, String kind, String message) {
        if (sync != sender) return;
        interruptedSync = kind;
        if ("power".equals(kind)) {
            String id = powerRequest;
            sync = null;
            powerComplete(id, powerIssue("upstream", message), message);
            return;
        }
        syncComplete(null, message, false);
        // The main view's callback might follow this one for a shared renderer.
        root.postDelayed(() -> {
            if (!restoringRenderer && sync == null && kind.equals(interruptedSync)) interruptedSync = "";
        }, 600);
    }

    private void restoreMainPage(WebView view, boolean crashed) {
        if (screen != view) return;
        restoringRenderer = true;
        mainBridge = null;
        screen = null;
        if (sync != null) interruptedSync = sync.kind();
        root.removeView(view);
        view.destroy();
        android.util.Log.w("NYNU", crashed ? "Main WebView renderer crashed" : "Main WebView renderer exited");
        root.post(() -> {
            if (isFinishing() || isDestroyed() || screen != null) return;
            // Allow separate onRenderProcessGone callbacks to handle their own views first.
            clearTrajectorySync();
            if (sync != null) {
                AccountSync active = sync;
                sync = null;
                active.releaseForRecovery();
            }
            long now = SystemClock.elapsedRealtime();
            if (lastRendererRecovery >= 0 && now - lastRendererRecovery < 10000) {
                Button reload = new Button(this);
                reload.setText("页面已中断 · 点此重新打开");
                reload.setOnClickListener(v -> {
                    root.removeView(reload);
                    lastRendererRecovery = SystemClock.elapsedRealtime();
                    openMainPage();
                });
                root.addView(reload, new FrameLayout.LayoutParams(-1, -2, android.view.Gravity.CENTER));
            } else {
                lastRendererRecovery = now;
                openMainPage();
            }
        });
    }

    private static final String CAT_CACHE_ORIGIN = "https://cat-cache.invalid/";

    private void openMainPage() {
        screen = new WebView(this);
        screen.getSettings().setJavaScriptEnabled(true);
        screen.getSettings().setDomStorageEnabled(true);
        // 主界面是本地页面，缓存模式只影响远程图片/资源。
        screen.getSettings().setCacheMode(android.webkit.WebSettings.LOAD_CACHE_ELSE_NETWORK);
        screen.getSettings().setAllowContentAccess(false);
        screen.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view,
                    android.webkit.ValueCallback<android.net.Uri[]> callback,
                    android.webkit.WebChromeClient.FileChooserParams params) {
                if (filePicker != null) { filePicker.onReceiveValue(null); filePicker = null; }
                filePicker = callback;
                try {
                    Intent pick = params.createIntent();
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    if (params.isCaptureEnabled()) {
                        android.net.Uri target = android.net.Uri.parse("content://" + getPackageName() + ".updates/shot.jpg");
                        Intent shot = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                        shot.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, target);
                        shot.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(pick, "扫一扫");
                        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{ shot });
                        startActivityForResult(chooser, FILE_PICKER);
                    } else {
                        startActivityForResult(pick, FILE_PICKER);
                    }
                    return true;
                } catch (Exception error) {
                    filePicker = null;
                    return false;
                }
            }
        });
        screen.setWebViewClient(new WebViewClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (!url.startsWith(CAT_CACHE_ORIGIN)) return null;
                String name = url.substring(CAT_CACHE_ORIGIN.length());
                if (view == screen && !request.isForMainFrame() && "GET".equals(request.getMethod())
                        && name.matches("[0-9a-f]{64}\\.webp")) {
                    java.io.File file = new java.io.File(new java.io.File(getFilesDir(), "cat-cache"), name);
                    try {
                        return new android.webkit.WebResourceResponse("image/webp", null,
                                new java.io.FileInputStream(file));
                    } catch (java.io.IOException missing) {
                        // 缓存可能刚被清理，页面会用原始 URL 重试。
                    }
                }
                return new android.webkit.WebResourceResponse("image/webp", null, 404, "Not Found",
                        java.util.Collections.emptyMap(), null);
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (view != screen || !"file:///android_asset/index.html".equals(url)) return;
                if (restoringRenderer) {
                    restoringRenderer = false;
                    String kind = interruptedSync;
                    interruptedSync = "";
                    view.evaluateJavascript("window.accountRendererRecovered && window.accountRendererRecovered("
                            + JSONObject.quote(kind) + ")", null);
                } else openWidgetIntent(getIntent());
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                restoreMainPage(view, detail.didCrash());
                return true;
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
        });
        root.addView(screen,new FrameLayout.LayoutParams(-1,-1));
        mainBridge = new AccountBridge();
        screen.addJavascriptInterface(mainBridge,"CampusAccount");
        screen.loadUrl("file:///android_asset/index.html");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openWidgetIntent(intent);
    }

    private void openWidgetIntent(Intent intent) {
        if (screen == null || intent == null) return;
        boolean widget = CampusWidget.OPEN.equals(intent.getAction());
        boolean shortcut = "cn.nynu.campusdemo.SHORTCUT".equals(intent.getAction());
        if (!widget && !shortcut) return;
        String page = intent.getStringExtra("page");
        if (page == null) return;
        if (widget) {
            if (!"home".equals(page) && !"grid".equals(page)) return;
        } else if (!page.matches("[a-z-]{2,16}")) {
            return;
        }
        String function = widget ? "openWidgetPage" : "openShortcutPage";
        screen.evaluateJavascript("typeof window." + function + " === 'function' && (window." + function + "("
                + JSONObject.quote(page) + "),true)", result -> {
            if ("true".equals(result)) intent.setAction(Intent.ACTION_MAIN);
        });
    }

    @Override protected void onDestroy() {
        if (learningInbox != null) learningInbox.close();
        mainBridge = null;
        acIrExecutor.shutdownNow();
        reportExecutor.shutdownNow();
        if (sync != null) sync.close();
        if (librarySync != null) librarySync.close();
        clearTrajectorySync();
        network.close();
        if (library != null) library.close();
        if (screen != null) {
            WebView old = screen;
            screen = null;
            old.removeJavascriptInterface("CampusAccount");
            root.removeView(old);
            old.destroy();
        }
        super.onDestroy();
    }
    @Override public void onBackPressed() {
        if (sync != null && sync.cancelVerification()) return;
        if (screen == null) { super.onBackPressed(); return; }
        screen.evaluateJavascript("window.dismissOrHome && window.dismissOrHome()", result -> {
            if (!"true".equals(result)) super.onBackPressed();
        });
    }
}
