package cn.nynu.campusdemo;

import android.app.Activity;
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

public class MainActivity extends Activity {
    private volatile WebView screen;
    private volatile AccountBridge mainBridge;
    private FrameLayout root;
    private AccountSync sync;
    private LearningInbox learningInbox;
    private CampusNetwork network;
    private LibraryApi library;
    private LibrarySync librarySync;
    private static final int LIBRARY_SYNC = 141;
    private static final int LIBRARY_RENEW = 142;
    private String libraryRequest = "";
    private String libraryRenewRequest = "";
    private WebView libraryScreen;

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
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
    private LearningVault learningVault, schoolVault;
    LearningVault learningVault() { return learningVault; }
    LearningVault schoolVault() { return schoolVault; }
    private boolean clearingSession;
    private String interruptedSync = "";
    private volatile String powerRequest = "";
    private long lastRendererRecovery = -1;
    private volatile boolean restoringRenderer;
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

    public final class AccountBridge {
        @JavascriptInterface public long homeworkForegroundOpenedAt() { return homeworkForegroundTime(); }
        @JavascriptInterface public boolean claimHomeworkSweepForOpen(long openedAt) {
            return claimHomeworkSweep(openedAt);
        }
        @JavascriptInterface public void checkLearningInbox() {
            runOnUiThread(() -> {
                if (screen == null || !"file:///android_asset/index.html".equals(screen.getUrl()) || isFinishing()) return;
                final WebView origin = screen;
                if (learningInbox == null) learningInbox = new LearningInbox(MainActivity.this, root);
                learningInbox.read(data -> {
                    if (screen == origin && !isDestroyed() && !isFinishing()) {
                        origin.evaluateJavascript("window.learningInboxResult?.(" + data + ")", null);
                    }
                });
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
        @JavascriptInterface public boolean forgetSchoolCredentials() {
            return mainBridge == this && schoolVault != null && schoolVault.forget();
        }
        @JavascriptInterface public void connect(String kind, String account, String password, String homeworkScope,
                                               boolean remember, boolean manualSaved) {
            long loginStarted = SystemClock.elapsedRealtime();
            runOnUiThread(() -> {
                if (!(screen != null && "file:///android_asset/index.html".equals(screen.getUrl())) || sync != null || clearingSession) return;
                if (!"account".equals(kind) && !"chaoxing".equals(kind) && !"grades".equals(kind)
                        && !"school-cookie".equals(kind) && !"learning-cookie".equals(kind)) return;
                try {
                    interruptedSync = "";
                    String user = account, secret = password;
                    if ("account".equals(kind) && manualSaved) {
                        String[] pair = schoolVault.read();
                        if (pair == null || (!account.isEmpty() && !account.equals(pair[0]))) {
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

        @JavascriptInterface public void powerQuery(String id, String mode, String params) {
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
                    sync = new AccountSync(MainActivity.this, root, "power", "", "",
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

        @JavascriptInterface public void logout(String scope) {
            runOnUiThread(() -> {
                if (!(screen != null && "file:///android_asset/index.html".equals(screen.getUrl())) || sync != null || clearingSession) return;
                if (!"all".equals(scope) && !"school".equals(scope)) return;
                clearingSession = true;
                CookieManager cookies = CookieManager.getInstance();
                Runnable complete = () -> {
                    cookies.flush();
                    clearingSession = false;
                    if (screen != null && !isDestroyed() && !isFinishing()) {
                        screen.evaluateJavascript("window.accountResult({cleared:true},'',false)", null);
                    }
                };
                if (!schoolVault.forget()) {
                    clearingSession = false;
                    syncComplete(null, "未能删除本机保存的学校凭据，请重试", false);
                    return;
                }
                if ("all".equals(scope)) {
                    if (!learningVault.forget()) {
                        clearingSession = false;
                        syncComplete(null, "未能删除本机保存的学习通凭据，请重试", false);
                        return;
                    }
                    cookies.removeAllCookies(ignored -> complete.run());
                }
                else AccountSync.clearSchoolSession(complete);
            });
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
                if ("login".equals(code)) message = "图书馆登录已过期，请点「登录图书馆」重新登录";
                else if ("timeout".equals(code)) message = "图书馆响应超时，请稍后重试";
                else if ("network".equals(code)) message = "无法连接图书馆，请检查网络";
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

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        applyBarTheme(getPreferences(MODE_PRIVATE).getBoolean("lightBars", true));
        network = new CampusNetwork(this);
        library = new LibraryApi(this);
        learningVault = new LearningVault(this);
        schoolVault = new LearningVault(this, "school");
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

    private void openMainPage() {
        screen = new WebView(this);
        screen.getSettings().setJavaScriptEnabled(true);
        screen.getSettings().setDomStorageEnabled(true);
        screen.getSettings().setAllowContentAccess(false);
        screen.setWebViewClient(new WebViewClient() {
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
        if (screen == null || intent == null || !CampusWidget.OPEN.equals(intent.getAction())) return;
        String page = intent.getStringExtra("page");
        if (!"home".equals(page) && !"grid".equals(page)) return;
        screen.evaluateJavascript("typeof window.openWidgetPage === 'function' && (window.openWidgetPage("
                + JSONObject.quote(page) + "),true)", result -> {
            if ("true".equals(result)) intent.setAction(Intent.ACTION_MAIN);
        });
    }

    @Override protected void onDestroy() {
        if (learningInbox != null) learningInbox.close();
        mainBridge = null;
        if (sync != null) sync.close();
        if (librarySync != null) librarySync.close();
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
