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
    private CampusNetwork network;
    private LearningVault learningVault, schoolVault;
    LearningVault learningVault() { return learningVault; }
    LearningVault schoolVault() { return schoolVault; }
    private boolean clearingSession;
    private String interruptedSync = "";
    private long lastRendererRecovery = -1;
    private volatile boolean restoringRenderer;
    public final class AccountBridge {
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
        applyBarTheme(getPreferences(MODE_PRIVATE).getBoolean("lightBars", true));
        network = new CampusNetwork(this);
        learningVault = new LearningVault(this);
        schoolVault = new LearningVault(this, "school");
        root = new FrameLayout(this);
        setContentView(root);
        openMainPage();
    }

    void syncRendererGone(AccountSync sender, String kind, String message) {
        if (sync != sender) return;
        interruptedSync = kind;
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
        if (screen == null || intent == null || !"cn.nynu.campusdemo.OPEN_WIDGET".equals(intent.getAction())) return;
        String page = intent.getStringExtra("page");
        if (!"tasks".equals(page) && !"grid".equals(page)) return;
        screen.evaluateJavascript("typeof window.openWidgetPage === 'function' && (window.openWidgetPage("
                + JSONObject.quote(page) + "),true)", result -> {
            if ("true".equals(result)) intent.setAction(Intent.ACTION_MAIN);
        });
    }

    @Override protected void onDestroy() {
        mainBridge = null;
        if (sync != null) sync.close();
        network.close();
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
