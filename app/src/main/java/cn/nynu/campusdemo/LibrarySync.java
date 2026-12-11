package cn.nynu.campusdemo;

import android.net.Uri;
import android.os.SystemClock;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.util.Arrays;
import org.json.JSONObject;

/**
 * 图书馆借阅的静默同步。
 *
 * 点「手动同步」后整个过程都在页面内完成：命中未登录时，自动用本机保存的校园账号
 * 过一遍统一认证，再回到图书馆读借阅或提交续借，不弹任何登录页面。
 * 只有自动登录失败时才会向界面回一个错误，由用户重试。
 *
 * WebView 的建立、脚本注入和销毁都在 {@link WebViewSyncBase}。
 */
final class LibrarySync extends WebViewSyncBase {
    private static final String ORIGIN = "https://mfindnynu.libsp.cn";
    private static final String ENTRY = ORIGIN + "/#/Home";
    private static final String CAS = "authserver.nynu.edu.cn";
    private static final String CAS_RETURN = "lsp-s.chaoxing.com";
    private static final String CAS_PATH = "/login_auth/cas/nysfxy/index";
    /** 馆方只登记了这个 http 形式的 service，见 network_security_config.xml 的说明。 */
    private static final String SERVICE = "http://" + CAS_RETURN + CAS_PATH;
    private static final String CAS_LOGIN = "https://" + CAS
            + "/authserver/login?service=" + encode(SERVICE);
    private static String encode(String value) {
        try { return java.net.URLEncoder.encode(value, "UTF-8"); }
        catch (Exception ignored) { return value; }
    }
    private static final long LIMIT = 60_000;
    private static final int MAX_RESULT = 40_000;
    private final String requestId;
    private final String ids;
    private final boolean renew;
    private final String reader;
    private final String librarySubmit;
    private boolean injected;
    private boolean loginAttempted;
    private boolean submitting;
    private boolean submitted;
    private boolean completingSso;
    private int submitTries;
    private int ssoTries;
    private long deadline;
    private long loginDeadline;
    private String pendingAccount, pendingPassword;

    LibrarySync(MainActivity host, FrameLayout root, String requestId, String ids, boolean renew) throws Exception {
        super(host, root);
        this.requestId = requestId;
        this.ids = ids == null ? "" : ids;
        this.renew = renew;
        this.reader = script(renew ? "library-renew-reader.js" : "library-loan-reader.js");
        this.librarySubmit = asset("library-submit.js");
    }

    void start() {
        AccountSync.debug("library start renew=" + renew);
        web = createWebView(MOBILE_UA);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                String site = request.getUrl().getHost();
                if ("https".equalsIgnoreCase(scheme)
                        && (ORIGIN.endsWith(site == null ? "" : site) || CAS.equalsIgnoreCase(site)
                            || CAS_RETURN.equalsIgnoreCase(site)))
                    return false;
                if ("http".equalsIgnoreCase(scheme) && CAS_RETURN.equalsIgnoreCase(site)
                        && CAS_PATH.equals(request.getUrl().getEncodedPath()))
                    return false;
                if (request.isForMainFrame()) callbacks.post(() -> finish("blocked"));
                return true;
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (web != view || url == null) return;
                String site = Uri.parse(url).getHost();
                AccountSync.debug("library page " + url);
                if ("mfindnynu.libsp.cn".equalsIgnoreCase(site)) {
                    injected = false;
                    schedule(250);
                } else if (CAS.equalsIgnoreCase(site)) {
                    if (!submitted) submitCredentials();
                } else if (CAS_RETURN.equalsIgnoreCase(site)) {
                    if (CAS_PATH.equals(Uri.parse(url).getEncodedPath())) completeSso();
                    else schedule(600);
                } else {
                    schedule(600);
                }
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) callbacks.post(() -> finish("network"));
            }
        });
        attach(web);
        deadline = SystemClock.elapsedRealtime() + LIMIT;
        web.loadUrl(ENTRY);
        callbacks.postDelayed(watchdog, 1000);
    }

    private final Runnable watchdog = new Runnable() {
        public void run() {
            if (web == null) return;
            if (SystemClock.elapsedRealtime() > deadline) { finish("timeout"); return; }
            callbacks.postDelayed(this, 800);
        }
    };

    private void schedule(long delay) {
        callbacks.removeCallbacks(poll);
        callbacks.postDelayed(poll, delay);
    }

    private final Runnable poll = this::read;

    private void read() {
        if (web == null) return;
        String url = web.getUrl();
        if (url == null) { schedule(300); return; }
        String site = Uri.parse(url).getHost();
        if (!"mfindnynu.libsp.cn".equalsIgnoreCase(site)) {
            if (loginAttempted && SystemClock.elapsedRealtime() > loginDeadline) { finish("login"); return; }
            schedule(400); return;
        }
        if (!injected) {
            injected = true;
            AccountSync.debug("library inject reader (len=" + reader.length() + ")");
            String call = renew ? "(" + reader.trim() + ")(" + ids + ")" : reader.trim();
            web.evaluateJavascript("window.__nynuLib=null;" + call
                    + ".then(v=>{window.__nynuLib=v})"
                    + ".catch(()=>{window.__nynuLib={error:'response'}});void 0",
                    ignored -> schedule(300));
            return;
        }
        web.evaluateJavascript("window.__nynuLib || null", value -> {
            if (web == null) return;
            if ("null".equals(value)) {
                final WebView probe = web;
                probe.evaluateJavascript("String(window.__nynuLibStage || 'none')",
                        stage -> AccountSync.debug("library stage " + stage));
                schedule(300);
                return;
            }
            if (value == null || value.length() > MAX_RESULT) { finish("response"); return; }
            try {
                JSONObject data = new JSONObject(value);
                AccountSync.debug("library result " + value.substring(0, Math.min(120, value.length())));
                if (data.has("error")) {
                    if ("login".equals(data.optString("error"))) startLogin();
                    else finish(data.optString("error"));
                } else {
                    finish(data);
                }
            } catch (org.json.JSONException error) {
                finish("response");
            }
        });
    }

    /** 未登录时用本机保存的校园账号走一遍统一认证，全程在后台完成。 */
    private void startLogin() {
        if (web == null) return;
        if (loginAttempted) { finish("login"); return; }
        loginAttempted = true;
        LearningVault vault = host.schoolVault();
        if (vault == null || (vault.status() & 2) == 0) { finish("login"); return; }
        String[] pair = vault.read();
        if (pair == null || pair[0] == null || pair[1] == null) {
            if (pair != null) Arrays.fill(pair, null);
            finish("login");
            return;
        }
        final String account = pair[0], password = pair[1];
        Arrays.fill(pair, null);
        web.getSettings().setUserAgentString(DESKTOP_UA);
        loginDeadline = SystemClock.elapsedRealtime() + 45_000;
        web.loadUrl(CAS_LOGIN);        // submitCredentials 在 CAS 页面加载完成后读取这两个值
        pendingAccount = account;
        pendingPassword = password;
    }

    /** evaluateJavascript can return a JSON object or a quoted JSON string. */
    private static JSONObject parseObject(String value) {
        try {
            Object parsed = new org.json.JSONTokener(value == null ? "{}" : value).nextValue();
            if (parsed instanceof JSONObject) return (JSONObject) parsed;
            if (parsed instanceof String) return new JSONObject((String) parsed);
        } catch (Exception ignored) { }
        return null;
    }

    private void submitCredentials() {
        if (web == null || submitting || submitted) return;
        if (pendingAccount == null || pendingPassword == null) { finish("login"); return; }
        submitting = true;
        try {
            JSONObject args = new JSONObject().put("account", pendingAccount).put("password", pendingPassword);
            web.evaluateJavascript("(" + librarySubmit + ")(" + args + ")", value -> {
                submitting = false;
                if (web == null) return;
                JSONObject result = parseObject(value);
                if (result != null && result.optBoolean("submitted")) {
                    submitted = true;
                    pendingAccount = pendingPassword = null;
                    schedule(1500);
                    return;
                }
                String error = result == null ? "" : result.optString("error");
                if ("captcha".equals(error)) {
                    pendingAccount = pendingPassword = null;
                    finish("captcha");
                    return;
                }
                if (("form".equals(error) || "origin".equals(error)) && submitTries++ < 3) {
                    callbacks.postDelayed(this::submitCredentials, 500);
                    return;
                }
                pendingAccount = pendingPassword = null;
                finish("login");
            });
        } catch (Exception error) {
            pendingAccount = pendingPassword = null;
            submitting = false;
            finish("login");
        }
    }

    /** CAS succeeded; the library callback page carries data/time/enc. Use the library SSO endpoint directly. */
    private void completeSso() {
        if (web == null || completingSso) return;
        completingSso = true;
        String script = "(() => { const h=document.documentElement.innerHTML;"
                + "const g=k=>(h.match(new RegExp(k + \"[: ]*'([^']*)'\"))||[])[1]||\"\";"
                + "return JSON.stringify({data:g(\"data\"),time:g(\"time\"),enc:g(\"enc\")}); })()";
        web.evaluateJavascript(script, value -> {
            completingSso = false;
            if (web == null) return;
            try {
                JSONObject data = parseObject(value);
                if (data == null) throw new org.json.JSONException("shape");
                String ticketData = data.optString("data");
                String time = data.optString("time");
                String enc = data.optString("enc");
                if (!ticketData.isEmpty() && !time.isEmpty() && !enc.isEmpty()) {
                    web.loadUrl("https://mfindnynu.libsp.cn/find/sso/login/nynu/1?data="
                            + Uri.encode(ticketData) + "&time=" + Uri.encode(time)
                            + "&enc=" + Uri.encode(enc));
                    return;
                }
            } catch (Exception ignored) { }
            if (ssoTries++ < 10) callbacks.postDelayed(this::completeSso, 350);
            else finish("login");
        });
    }

    private void finish(String issue) {
        if (web == null) return;
        AccountSync.debug("library finish issue=" + issue);
        close();
        host.librarySilentResult(requestId, renew, null, issue);
    }

    private void finish(JSONObject data) {
        if (web == null) return;
        AccountSync.debug("library finish ok bytes=" + data.toString().length());
        try { CookieManager.getInstance().flush(); } catch (Exception ignored) { }
        close();
        host.librarySilentResult(requestId, renew, data, "");
    }

    @Override protected void onClosed() {
        completingSso = false;
        injected = false;
    }
}
