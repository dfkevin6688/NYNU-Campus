package cn.nynu.campusdemo;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.widget.FrameLayout;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.BiConsumer;

final class TrajectorySync {
    private static final String PORTAL = "https://ehall.nynu.edu.cn/dz2/index.html#/";
    private static final String AUTH_ORIGIN = "https://authserver.nynu.edu.cn";
    private static final String DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private WebView portal;
    private final MainActivity host;
    private final FrameLayout root;
    private final String account, reader, submit;
    private final BiConsumer<String, String> completion;
    private final Handler callbacks = new Handler(Looper.getMainLooper());
    private int loginGeneration = -1;
    private boolean loginSubmitted, submitting;
    private int pageGeneration;
    private int apiGeneration = -1;

    TrajectorySync(MainActivity host, FrameLayout root, String account, BiConsumer<String, String> completion)
            throws java.io.IOException {
        this.host = host;
        this.root = root;
        this.account = account;
        this.completion = completion;
        reader = asset("trajectory-reader.js") + "(" + JSONObject.quote(account) + ")";
        submit = asset("account-submit.js");
    }

    void start() {
        callbacks.postDelayed(() -> finish(null, "读取轨迹超时，请重试"), 42000);
        TrajectoryApi.fetch(account, (rows, mismatch) -> {
            if (isClosed) return;
            if (mismatch) finish(null, "门户登录的账号与当前校园账号不一致");
            else if (rows != null && !"[]".equals(rows)) finish(rows, null);
            else openPortal();
        });
    }

    private boolean isClosed;

    private void openPortal() {
        portal = new WebView(host);
        portal.setAlpha(0f);
        portal.setFocusable(false);
        portal.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        portal.getSettings().setJavaScriptEnabled(true);
        portal.getSettings().setDomStorageEnabled(true);
        portal.getSettings().setCacheMode(android.webkit.WebSettings.LOAD_CACHE_ELSE_NETWORK);
        portal.getSettings().setAllowFileAccess(false);
        portal.getSettings().setAllowContentAccess(false);
        portal.getSettings().setUseWideViewPort(true);
        portal.getSettings().setLoadWithOverviewMode(true);
        // The portal serves its populated timeline list on the desktop template.
        portal.getSettings().setUserAgentString(DESKTOP_UA);
        portal.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                pageGeneration++;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!url.equals(view.getUrl())) return;
                if (isCampusLogin(Uri.parse(url))) signIn(pageGeneration, 12);
                else if (isPortal()) {
                    int ready = pageGeneration;
                    callbacks.postDelayed(() -> { if (ready == pageGeneration) readViaApi(reader, ready); }, 1200);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || allowed(request.getUrl())) return false;
                callbacks.post(() -> finish(null, "学校门户跳转异常，请重试"));
                return true;
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) callbacks.post(() -> finish(null, "暂时无法连接学校门户，请重试"));
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (request.isForMainFrame()) callbacks.post(() ->
                        finish(null, "学校门户暂时无法访问（HTTP " + error.getStatusCode() + "）"));
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                finish(null, "读取中断，请重试");
                return true;
            }
        });
        root.addView(portal, 0, new FrameLayout.LayoutParams(-1, -1));
        portal.loadUrl(PORTAL);
    }

    private String asset(String name) throws java.io.IOException {
        try (BufferedReader source = new BufferedReader(new InputStreamReader(
                host.getAssets().open(name), StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            String line;
            while ((line = source.readLine()) != null) text.append(line).append('\n');
            return text.toString();
        }
    }

    private static boolean isCampusLogin(Uri url) {
        if (!allowed(url) || !"authserver.nynu.edu.cn".equals(url.getHost())
                || !"/authserver/login".equals(url.getPath())) return false;
        String service = url.getQueryParameter("service");
        if (service == null) return false;
        Uri target = Uri.parse(service);
        return allowed(target) && "ehall.nynu.edu.cn".equals(target.getHost());
    }

    private void signIn(int generation, int remaining) {
        if (portal == null || generation != pageGeneration || portal.getUrl() == null ||
                !isCampusLogin(Uri.parse(portal.getUrl())) || submitting) return;
        if (loginSubmitted) {
            if (generation != loginGeneration) finish(null, "统一认证未完成，请在「我的」检查校园登录");
            return;
        }
        loginGeneration = generation;
        LearningVault vault = host.schoolVault();
        String[] saved = vault != null && (vault.status() & 2) != 0 ? vault.read() : null;
        if (saved == null) {
            finish(null, "请在「我的」保存校园密码并开启自动续登");
            return;
        }
        try {
            if (!account.equalsIgnoreCase(saved[0]) || saved[1] == null || saved[1].isEmpty()) {
                finish(null, "请在「我的」更新当前校园账号的登录信息");
                return;
            }
            JSONObject args = new JSONObject().put("kind", "account").put("account", account)
                    .put("password", saved[1]).put("fromVault", true);
            submitting = true;
            portal.evaluateJavascript("(() => location.origin === " + JSONObject.quote(AUTH_ORIGIN)
                    + " && (" + submit + ")(" + args + "))()", submitted -> {
                submitting = false;
                if ("true".equals(submitted)) {
                    loginSubmitted = true;
                    if (portal != null && pageGeneration != generation && portal.getUrl() != null
                            && isCampusLogin(Uri.parse(portal.getUrl()))) signIn(pageGeneration, remaining);
                    return;
                }
                if (portal == null || generation != pageGeneration) return;
                if (remaining > 0) callbacks.postDelayed(() -> signIn(generation, remaining - 1), 350);
                else finish(null, "需要重新登录或完成学校验证，请在「我的」检查校园登录");
            });
        } catch (JSONException error) {
            finish(null, "未能准备学校登录，请重试");
        } finally {
            Arrays.fill(saved, null);
        }
    }

    private static boolean allowed(Uri url) {
        if (!"https".equals(url.getScheme()) || url.getUserInfo() != null ||
                (url.getPort() != -1 && url.getPort() != 443)) return false;
        String host = url.getHost();
        return "ehall.nynu.edu.cn".equals(host) || "authserver.nynu.edu.cn".equals(host);
    }

    private boolean isPortal() {
        String url = portal == null ? null : portal.getUrl();
        if (url == null) return false;
        Uri page = Uri.parse(url);
        return allowed(page) && "ehall.nynu.edu.cn".equals(page.getHost()) && "/dz2/index.html".equals(page.getPath());
    }

    private void readViaApi(String reader, int generation) {
        if (generation != pageGeneration || generation == apiGeneration || !isPortal()) return;
        apiGeneration = generation;
        TrajectoryApi.fetch(account, (rows, mismatch) -> {
            if (generation != pageGeneration || !isPortal()) return;
            if (mismatch) {
                finish(null, "门户登录的账号与当前校园账号不一致");
            } else if (rows != null && !"[]".equals(rows)) {
                finish(rows, null);
            } else {
                readDomTimeline(reader, generation, 30, "[]".equals(rows));
            }
        });
    }

    private void readDomTimeline(String reader, int generation, int retries, boolean apiEmpty) {
        if (generation != pageGeneration || !isPortal()) return;
        portal.evaluateJavascript(reader, value -> {
            if (generation != pageGeneration || !isPortal()) return;
            if ("{\"accountMismatch\":true}".equals(value)) {
                finish(null, "门户登录的账号与当前校园账号不一致");
                return;
            }
            if (apiEmpty && "{\"accountVerified\":true}".equals(value)) {
                finish("[]", null);
                return;
            }
            try {
                if (value != null && value.length() <= 40000 && new JSONArray(value).length() > 0) {
                    finish(value, null);
                    return;
                }
            } catch (JSONException ignored) { }
            if (retries > 0) callbacks.postDelayed(() -> readDomTimeline(reader, generation, retries - 1, apiEmpty), 600);
            else finish(null, "学校门户暂未返回轨迹记录，请稍后重试");
        });
    }

    private void finish(String rows, String error) {
        if (isClosed) return;
        if (rows != null) android.webkit.CookieManager.getInstance().flush();
        close();
        completion.accept(rows, error);
    }

    void close() {
        isClosed = true;
        pageGeneration++;
        callbacks.removeCallbacksAndMessages(null);
        if (portal == null) return;
        WebView old = portal;
        portal = null;
        root.removeView(old);
        old.destroy();
    }
}
