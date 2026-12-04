package cn.nynu.campusdemo;

import android.app.Activity;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/** Runs the library sync in a dedicated WebView and shows the school form only when requested. */
public final class LibraryLoginActivity extends Activity {
    private static final String SCHOOL = "authserver.nynu.edu.cn";
    private static final String CAS_RETURN = "lsp-s.chaoxing.com";
    private static final String LIBRARY = "mfindnynu.libsp.cn";
    private static final String LIBRARY_SSO = "findnynu.libsp.cn";
    private static final String CAS_PATH = "/login_auth/cas/nysfxy/index";
    private static final String CAS_INIT_PATH = "/login_auth/nysfxy/init";
    private static final String CAS_LOGIN_PATH = "/login_auth/cas/nysfxy/login";
    private static final Set<String> CAS_SCRIPTS = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "/js/jquery-3.3.1.min.js", "/js/jquery-3.6.0.min.js", "/js/CXJSBridge.js", "/js/app.utils.js")));
    private static final int MAX_CAS_RESOURCE_BYTES = 512 * 1024;

    private WebView web;
    private TextView status;
    private boolean blocked;
    private boolean importing;
    private static final String CATALOG = "https://" + LIBRARY;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private int attempt;
    private boolean importMode;
    private static final String OPEN_BORROWING =
            "(()=>{const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);" +
            "for(let n=walker.nextNode();n;n=walker.nextNode()){const e=n.parentElement;" +
            "if(n.textContent.trim()==='我的借阅' && e.getClientRects().length){" +
            "e.click();return true;}}return false;})()";
    private String renewIds;
    private String renewReader;
    private boolean renewMode;
    private FrameLayout overlay;
    private LinearLayout official;
    private ProgressBar progress;
    private Button authenticate;
    private Button dismiss;
    private boolean loginStarted;
    private long loginGraceUntil;
    private String reader;
    private String requestId;

    private static boolean allowed(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(java.util.Locale.ROOT);
        String host = uri.getHost();
        if (host == null || uri.getUserInfo() != null) return false;
        if (SCHOOL.equalsIgnoreCase(host) || LIBRARY.equalsIgnoreCase(host))
            return "https".equals(scheme) && (uri.getPort() == -1 || uri.getPort() == 443);
        if (LIBRARY_SSO.equalsIgnoreCase(host))
            return "https".equals(scheme) && (uri.getPort() == -1 || uri.getPort() == 443)
                    && "/find/sso/login/nynu/1".equals(uri.getEncodedPath());
        if (!CAS_RETURN.equalsIgnoreCase(host)) return false;
        if ("https".equals(scheme)) return uri.getPort() == -1 || uri.getPort() == 443;
        return "http".equals(scheme) && (uri.getPort() == -1 || uri.getPort() == 80)
                && CAS_PATH.equals(uri.getEncodedPath());
    }

    private static boolean allowedCleartextRequest(WebResourceRequest request) {
        return request.isForMainFrame() && "GET".equals(request.getMethod()) && allowed(request.getUrl());
    }

    private static WebResourceResponse blockedResource() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                Collections.emptyMap(), null);
    }

    private static WebResourceResponse loadCasResource(WebResourceRequest request) {
        Uri target = request.getUrl();
        String path = target.getEncodedPath();
        String query = target.getEncodedQuery();
        boolean confirmLogin = CAS_LOGIN_PATH.equals(path) && query != null && !query.isEmpty();
        if (request.isForMainFrame() || !"GET".equals(request.getMethod())
                || !CAS_RETURN.equalsIgnoreCase(target.getHost()) || target.getUserInfo() != null
                || (target.getPort() != -1 && target.getPort() != 80) || (!confirmLogin && !CAS_SCRIPTS.contains(path))) {
            return blockedResource();
        }

        // The callback uses relative URLs for its scripts and session confirmation.
        // Keep those requests on the provider's HTTPS origin.
        String secureUrl = "https://" + CAS_RETURN + path;
        HttpsURLConnection connection = null;
        try {
            connection = (HttpsURLConnection) new URL(secureUrl + (confirmLogin ? "?" + query : "")).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            android.webkit.CookieManager cookies = android.webkit.CookieManager.getInstance();
            if (confirmLogin) {
                String cookie = cookies.getCookie(secureUrl);
                if (cookie != null) connection.setRequestProperty("Cookie", cookie);
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("X-Requested-With", "XMLHttpRequest");
            }
            if (connection.getResponseCode() != 200) return blockedResource();
            String type = connection.getContentType();
            if (!confirmLogin && (type == null || !type.toLowerCase(java.util.Locale.ROOT).contains("javascript"))) {
                return blockedResource();
            }
            try (InputStream body = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] bytes = new byte[8192];
                int length;
                while ((length = body.read(bytes)) != -1) {
                    if (output.size() + length > MAX_CAS_RESOURCE_BYTES) return blockedResource();
                    output.write(bytes, 0, length);
                }
                if (confirmLogin) {
                    for (java.util.Map.Entry<String, java.util.List<String>> header : connection.getHeaderFields().entrySet()) {
                        if ("Set-Cookie".equalsIgnoreCase(header.getKey())) {
                            for (String value : header.getValue()) cookies.setCookie(secureUrl, value, null);
                        }
                    }
                }
                return new WebResourceResponse(confirmLogin ? "application/json" : "text/javascript", "UTF-8",
                        new ByteArrayInputStream(output.toByteArray()));
            }
        } catch (IOException ex) {
            return blockedResource();
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestId = getIntent().getStringExtra("libraryRequest");
        importMode = requestId != null;
        renewIds = getIntent().getStringExtra("libraryRenewIds");
        renewMode = importMode && renewIds != null && !renewIds.isEmpty();
        if (importMode) {
            setResult(RESULT_CANCELED, new android.content.Intent().putExtra("libraryRequest", requestId));
            try (java.io.InputStream in = getAssets().open(
                    renewMode ? "library-renew-reader.js" : "library-loan-reader.js");
                 java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream()) {
                byte[] buf = new byte[4096]; int n;
                while ((n = in.read(buf)) != -1) bytes.write(buf, 0, n);
                String text = new String(bytes.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
                if (renewMode) renewReader = text; else reader = text;
            } catch (java.io.IOException ex) { finish(); return; }
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root = new FrameLayout(this);
        official = new LinearLayout(this);
        official.setOrientation(LinearLayout.VERTICAL);
        official.setBackgroundColor(0xFFF7F8FA);
        Button back = new Button(this);
        back.setText("取消同步");
        back.setOnClickListener(v -> finish());
        official.addView(back);
        root.addView(official, new FrameLayout.LayoutParams(-1, -1));
        overlay = new FrameLayout(this);
        overlay.setBackgroundColor(0x55000000);
        overlay.setClickable(true);
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(24), dp(20), dp(24), dp(12));
        android.graphics.drawable.GradientDrawable background = new android.graphics.drawable.GradientDrawable();
        background.setColor(0xFFF7F8FA);
        background.setCornerRadius(dp(24));
        card.setBackground(background);
        FrameLayout.LayoutParams box = new FrameLayout.LayoutParams(-1, -2, android.view.Gravity.CENTER);
        box.setMargins(dp(32), 0, dp(32), 0);
        overlay.addView(card, box);

        TextView title = new TextView(this);
        title.setText("同步图书馆");
        title.setTextSize(20);
        title.setTextColor(0xFF192B3D);
        card.addView(title);
        status = new TextView(this);
        status.setTextSize(15);
        status.setTextColor(0xFF384C60);
        status.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        status.setPadding(0, dp(8), 0, dp(8));
        card.addView(status);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        card.addView(progress, new LinearLayout.LayoutParams(-1, dp(12)));
        authenticate = new Button(this);
        authenticate.setText("继续学校认证");
        authenticate.setOnClickListener(v -> {
            String url = web.getUrl();
            if (url != null && SCHOOL.equals(Uri.parse(url).getHost())) showOfficialPage();
        });
        card.addView(authenticate);
        dismiss = new Button(this);
        dismiss.setText("取消");
        dismiss.setOnClickListener(v -> finish());
        card.addView(dismiss);
        showProgress("正在连接图书馆…");
        if (!importMode) showOfficialPage();
        web = new WebView(this);
        web.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        android.webkit.WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSavePassword(false);
        settings.setSaveFormData(false);
        settings.setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (request.isForMainFrame() && "GET".equals(request.getMethod())
                        && "http".equalsIgnoreCase(target.getScheme()) && CAS_RETURN.equalsIgnoreCase(target.getHost())
                        && target.getUserInfo() == null && (target.getPort() == -1 || target.getPort() == 80)
                        && CAS_INIT_PATH.equals(target.getEncodedPath())) {
                    // Enter through the library's own login link so it can preserve its return page.
                    view.loadUrl(target.buildUpon().scheme("https").encodedAuthority(CAS_RETURN).build().toString());
                    return true;
                }
                boolean allowedNavigation = "http".equalsIgnoreCase(target.getScheme())
                        ? allowedCleartextRequest(request) : allowed(target);
                if (allowedNavigation) return false;
                if (request.isForMainFrame()) block(view, "已拦截超出图书馆登录范围的跳转。");
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!"http".equalsIgnoreCase(request.getUrl().getScheme()) || allowedCleartextRequest(request)) {
                    return null;
                }
                return loadCasResource(request);
            }

            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                if (blocked) { view.stopLoading(); return; }
                if (!allowed(Uri.parse(url))) {
                    block(view, "已拦截不安全的登录跳转。");
                    return;
                }
                attempt++;
                importing = false;
                if (importMode && (inLibrary(url) || !SCHOOL.equals(Uri.parse(url).getHost()))) {
                    showProgress(inLibrary(url) ? "正在连接图书馆…" : "正在完成图书馆认证…");
                }
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (blocked || !url.equals(view.getUrl())) return;
                Uri current = Uri.parse(url);
                if (!allowed(current)) return;
                if (!importMode) return;
                if (SCHOOL.equals(current.getHost())) {
                    if (official.getVisibility() != android.view.View.VISIBLE) {
                        status.setText("请完成学校统一身份认证，完成后会继续同步。");
                        progress.setVisibility(android.view.View.GONE);
                        authenticate.setVisibility(android.view.View.VISIBLE);
                    }
                } else if (LIBRARY.equals(current.getHost())) {
                    if (loginStarted && loginGraceUntil == 0)
                        loginGraceUntil = android.os.SystemClock.elapsedRealtime() + 7000;
                    if (renewMode) renewLoans(); else readLoans();
                }
            }

            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                block(view, "证书校验失败，已停止登录。");
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && !blocked) block(view, "无法打开学校认证或图书馆回跳页面。");
            }
        });
        official.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        if (importMode) handler.postDelayed(() -> block(web, "同步超时，请返回后重试。"), 155000);
        web.loadUrl(CATALOG + "/#/Home");
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void showProgress(String text) {
        official.setVisibility(android.view.View.INVISIBLE);
        overlay.setVisibility(android.view.View.VISIBLE);
        status.setText(text);
        progress.setVisibility(android.view.View.VISIBLE);
        authenticate.setVisibility(android.view.View.GONE);
    }

    private void showOfficialPage() {
        overlay.setVisibility(android.view.View.GONE);
        official.setVisibility(android.view.View.VISIBLE);
    }

    private boolean inLibrary(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return allowed(uri) && LIBRARY.equals(uri.getHost());
    }

    private void readLoans() {
        if (!importMode || blocked || importing || !inLibrary(web.getUrl())) return;
        importing = true;
        int generation = ++attempt;
        showProgress("正在读取在借和借阅历史…");
        web.evaluateJavascript("window.__nynuLoans=null;" + reader.trim() +
                ".then(v=>{window.__nynuLoans=v});void 0", ignored ->
                pollLoans(generation, android.os.SystemClock.elapsedRealtime() + 20000));
    }

    private void pollLoans(int generation, long deadline) {
        if (blocked || isFinishing() || isDestroyed() || generation != attempt || !inLibrary(web.getUrl())) return;
        web.evaluateJavascript("window.__nynuLoans || null", value -> {
            if (blocked || isFinishing() || isDestroyed() || generation != attempt || !inLibrary(web.getUrl())) return;
            if ("null".equals(value) && android.os.SystemClock.elapsedRealtime() < deadline) {
                handler.postDelayed(() -> pollLoans(generation, deadline), 250);
                return;
            }
            importing = false;

            try {
                if (value == null || value.length() > 80000) throw new org.json.JSONException("size");
                org.json.JSONObject data = new org.json.JSONObject(value);
                if (data.optJSONObject("profile") != null && data.optJSONArray("current") != null
                        && data.optJSONArray("history") != null) {
                    setResult(RESULT_OK, new android.content.Intent().putExtra("libraryRequest", requestId)
                            .putExtra("librarySnapshot", data.toString()));
                    finish();
                    return;
                }
                if ("login".equals(data.optString("error"))) {
                    if (!loginStarted) {
                        loginStarted = true;
                        showProgress("正在检查学校登录…");
                        openBorrowing(generation, android.os.SystemClock.elapsedRealtime() + 7000);
                    } else if (android.os.SystemClock.elapsedRealtime() < loginGraceUntil) {
                        handler.postDelayed(() -> {
                            if (generation == attempt) readLoans();
                        }, 600);
                    } else {
                        block(web, "图书馆登录未完成，请返回后重试。");
                    }
                } else block(web, "未能读取馆方借阅记录，请返回后重试。");
            } catch (org.json.JSONException ex) {
                block(web, "未能读取馆方借阅记录，请返回后重试。");
            }
        });
    }

    private void openBorrowing(int generation, long deadline) {
        if (blocked || generation != attempt || web == null || !inLibrary(web.getUrl())) return;
        web.evaluateJavascript(OPEN_BORROWING, clicked -> {
            if (blocked || generation != attempt || isFinishing() || isDestroyed()) return;
            if ("true".equals(clicked)) return;
            if (android.os.SystemClock.elapsedRealtime() < deadline) {
                handler.postDelayed(() -> openBorrowing(generation, deadline), 350);
            } else {
                block(web, "未找到馆方登录入口，请返回后重试。");
            }
        });
    }

    private void renewLoans() {
        if (!renewMode || blocked || importing || !inLibrary(web.getUrl())) return;
        importing = true;
        int generation = ++attempt;
        showProgress("正在提交续借…");
        web.evaluateJavascript("window.__nynuRenew=null;" + renewReader.trim() + "(" + renewIds + ")"
                + ".then(v=>{window.__nynuRenew=v});void 0", ignored ->
                pollRenew(generation, android.os.SystemClock.elapsedRealtime() + 25000));
    }

    private void pollRenew(int generation, long deadline) {
        if (blocked || isFinishing() || isDestroyed() || generation != attempt) return;
        web.evaluateJavascript("window.__nynuRenew || null", value -> {
            if (blocked || isFinishing() || isDestroyed() || generation != attempt) return;
            if ("null".equals(value) && android.os.SystemClock.elapsedRealtime() < deadline) {
                handler.postDelayed(() -> pollRenew(generation, deadline), 250);
                return;
            }
            importing = false;
            try {
                if (value == null || value.length() > 40000) throw new org.json.JSONException("size");
                org.json.JSONObject data = new org.json.JSONObject(value);
                if (data.optJSONArray("results") != null) {
                    setResult(RESULT_OK, new android.content.Intent()
                            .putExtra("libraryRequest", requestId)
                            .putExtra("libraryRenewResult", data.toString()));
                    finish();
                    return;
                }
                if ("login".equals(data.optString("error"))) block(web, "图书馆登录未完成，请返回后重试。");
                else block(web, "续借未能完成，请返回后重试。");
            } catch (org.json.JSONException ex) {
                block(web, "续借未能完成，请返回后重试。");
            }
        });
    }

    private void block(WebView view, String text) {
        if (blocked || isFinishing() || isDestroyed()) return;
        blocked = true;
        handler.removeCallbacksAndMessages(null);
        if (view != null) view.stopLoading();
        if (importMode) setResult(RESULT_CANCELED, new android.content.Intent()
                .putExtra("libraryRequest", requestId).putExtra("libraryIssue", text));
        showProgress(text);
        progress.setVisibility(android.view.View.GONE);
        dismiss.setText("返回我的图书馆");
    }

    @Override protected void onDestroy() {
        attempt++;
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            if (web.getParent() instanceof android.view.ViewGroup) ((android.view.ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
