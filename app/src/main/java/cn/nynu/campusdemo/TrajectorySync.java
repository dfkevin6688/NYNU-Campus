package cn.nynu.campusdemo;

import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.util.Arrays;
import java.util.function.BiConsumer;

/**
 * 门户行为轨迹的静默读取：先问个人轨迹接口，拿不到再走门户页面 DOM。
 *
 * WebView 的建立、脚本注入和销毁都在 {@link WebViewSyncBase}，这里只剩
 * 「什么时候该登录」「什么算读到」。
 */
final class TrajectorySync extends WebViewSyncBase {
    private static final String PORTAL = "https://ehall.nynu.edu.cn/dz2/index.html#/";
    private static final String AUTH_ORIGIN = "https://authserver.nynu.edu.cn";

    private final String account, reader, submit;
    private final BiConsumer<String, String> completion;
    private int loginGeneration = -1;
    private boolean loginSubmitted, submitting;
    private int apiGeneration = -1;

    TrajectorySync(MainActivity host, FrameLayout root, String account, BiConsumer<String, String> completion)
            throws IOException {
        super(host, root);
        this.account = account;
        this.completion = completion;
        reader = script("trajectory-reader.js") + "(" + JSONObject.quote(account) + ")";
        submit = asset("account-submit.js");
    }

    void start() {
        callbacks.postDelayed(() -> finish(null, "读取轨迹超时，请重试"), 42000);
        TrajectoryApi.fetch(account, (rows, mismatch) -> {
            if (isClosed()) return;
            if (mismatch) finish(null, "门户登录的账号与当前校园账号不一致");
            else if (rows != null && !"[]".equals(rows)) finish(rows, null);
            else openPortal();
        });
    }

    private void openPortal() {
        web = createWebView(DESKTOP_UA);
        // The portal serves its populated timeline list on the desktop template.
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                generation++;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!url.equals(view.getUrl())) return;
                if (isCampusLogin(Uri.parse(url))) signIn(generation, 12);
                else if (isPortal()) {
                    int ready = generation;
                    callbacks.postDelayed(() -> { if (ready == generation) readViaApi(reader, ready); }, 1200);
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
        attach(web);
        web.loadUrl(PORTAL);
    }

    private static boolean isCampusLogin(Uri url) {
        if (!allowed(url) || !"authserver.nynu.edu.cn".equals(url.getHost())
                || !"/authserver/login".equals(url.getPath())) return false;
        String service = url.getQueryParameter("service");
        if (service == null) return false;
        Uri target = Uri.parse(service);
        return allowed(target) && "ehall.nynu.edu.cn".equals(target.getHost());
    }

    private void signIn(int currentGeneration, int remaining) {
        if (web == null || currentGeneration != generation || web.getUrl() == null ||
                !isCampusLogin(Uri.parse(web.getUrl())) || submitting) return;
        if (loginSubmitted) {
            if (currentGeneration != loginGeneration) finish(null, "统一认证未完成，请在「我的」检查校园登录");
            return;
        }
        loginGeneration = currentGeneration;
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
            web.evaluateJavascript("(() => location.origin === " + JSONObject.quote(AUTH_ORIGIN)
                    + " && (" + submit + ")(" + args + "))()", submitted -> {
                submitting = false;
                if ("true".equals(submitted)) {
                    loginSubmitted = true;
                    if (web != null && generation != currentGeneration && web.getUrl() != null
                            && isCampusLogin(Uri.parse(web.getUrl()))) signIn(generation, remaining);
                    return;
                }
                if (web == null || currentGeneration != generation) return;
                if (remaining > 0) callbacks.postDelayed(() -> signIn(currentGeneration, remaining - 1), 350);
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
        String url = web == null ? null : web.getUrl();
        if (url == null) return false;
        Uri page = Uri.parse(url);
        return allowed(page) && "ehall.nynu.edu.cn".equals(page.getHost()) && "/dz2/index.html".equals(page.getPath());
    }

    private void readViaApi(String reader, int currentGeneration) {
        if (currentGeneration != generation || currentGeneration == apiGeneration || !isPortal()) return;
        apiGeneration = currentGeneration;
        TrajectoryApi.fetch(account, (rows, mismatch) -> {
            if (currentGeneration != generation || !isPortal()) return;
            if (mismatch) {
                finish(null, "门户登录的账号与当前校园账号不一致");
            } else if (rows != null && !"[]".equals(rows)) {
                finish(rows, null);
            } else {
                readDomTimeline(reader, currentGeneration, 30, "[]".equals(rows));
            }
        });
    }

    private void readDomTimeline(String reader, int currentGeneration, int retries, boolean apiEmpty) {
        if (currentGeneration != generation || !isPortal()) return;
        web.evaluateJavascript(reader, value -> {
            if (currentGeneration != generation || !isPortal()) return;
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
            if (retries > 0) callbacks.postDelayed(
                    () -> readDomTimeline(reader, currentGeneration, retries - 1, apiEmpty), 600);
            else finish(null, "学校门户暂未返回轨迹记录，请稍后重试");
        });
    }

    private void finish(String rows, String error) {
        if (isClosed()) return;
        if (rows != null) CookieManager.getInstance().flush();
        close();
        completion.accept(rows, error);
    }

    @Override public void close() {
        super.close();
    }
}
