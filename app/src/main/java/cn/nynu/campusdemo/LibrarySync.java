package cn.nynu.campusdemo;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * 图书馆借阅的静默同步：在后台的 WebView 里复用馆方会话读取借阅或提交续借，
 * 页面本身只显示一行进度，不再弹出遮罩页面。
 * 需要人工登录时返回 login 错误，由界面引导用户走可交互的登录页。
 */
final class LibrarySync {
    private static final String ORIGIN = "https://mfindnynu.libsp.cn";
    private static final String ENTRY = ORIGIN + "/#/Home";
    private static final String UA = "Mozilla/5.0 (Linux; Android 13; Pixel 6) "
            + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final long LIMIT = 45_000;
    private static final int MAX_RESULT = 40_000;
    private final MainActivity host;
    private final FrameLayout root;
    private final String requestId;
    private final String ids;
    private final boolean renew;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final String reader;
    private WebView web;
    private int generation;
    private boolean injected;
    private long deadline;

    LibrarySync(MainActivity host, FrameLayout root, String requestId, String ids, boolean renew) throws Exception {
        this.host = host;
        this.root = root;
        this.requestId = requestId;
        this.ids = ids == null ? "" : ids;
        this.renew = renew;
        this.reader = asset(renew ? "library-renew-reader.js" : "library-loan-reader.js");
    }

    private String asset(String name) throws Exception {
        try (BufferedReader in = new BufferedReader(
                new InputStreamReader(host.getAssets().open(name), StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            String line;
            while ((line = in.readLine()) != null) text.append(line).append('\n');
            return text.toString();
        }
    }

    void start() {
        web = new WebView(host);
        web.setAlpha(0);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        web.setFocusable(false);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setSavePassword(false);
        web.getSettings().setSaveFormData(false);
        web.getSettings().setUserAgentString(UA);
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                String site = request.getUrl().getHost();
                if ("https".equalsIgnoreCase(scheme)
                        && (ORIGIN.endsWith(site == null ? "" : site) || "mfindnynu.libsp.cn".equalsIgnoreCase(site)))
                    return false;
                if (request.isForMainFrame()) {
                    // 会话过期时会跳去统一认证，这里直接当成需要登录。
                    handler.post(() -> finish("login"));
                    return true;
                }
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (web != view || url == null) return;
                String site = android.net.Uri.parse(url).getHost();
                if ("mfindnynu.libsp.cn".equalsIgnoreCase(site)) schedule(250);
                else if ("authserver.nynu.edu.cn".equalsIgnoreCase(site)) finish("login");
                else schedule(600);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request.isForMainFrame()) handler.post(() -> finish("network"));
            }
        });
        deadline = SystemClock.elapsedRealtime() + LIMIT;
        web.loadUrl(ENTRY);
        handler.postDelayed(watchdog, 1000);
    }

    private final Runnable watchdog = new Runnable() {
        public void run() {
            if (web == null) return;
            if (SystemClock.elapsedRealtime() > deadline) {
                finish("timeout");
                return;
            }
            handler.postDelayed(this, 800);
        }
    };

    private void schedule(long delay) {
        handler.removeCallbacks(poll);
        handler.postDelayed(poll, delay);
    }

    private final Runnable poll = this::read;

    private void read() {
        if (web == null) return;
        String url = web.getUrl();
        if (url == null) { schedule(300); return; }
        String site = android.net.Uri.parse(url).getHost();
        if (!"mfindnynu.libsp.cn".equalsIgnoreCase(site)) { schedule(400); return; }
        if (!injected) {
            injected = true;
            String call = renew ? "(" + reader.trim() + ")(" + ids + ")" : reader.trim();
            web.evaluateJavascript("window.__nynuLib=null;" + call
                    + ".then(v=>{window.__nynuLib=v})"
                    + ".catch(()=>{window.__nynuLib={error:'response'}});void 0",
                    ignored -> schedule(300));
            return;
        }
        web.evaluateJavascript("window.__nynuLib || null", value -> {
            if (web == null) return;
            if ("null".equals(value)) { schedule(300); return; }
            if (value == null || value.length() > MAX_RESULT) { finish("response"); return; }
            try {
                JSONObject data = new JSONObject(value);
                if (data.has("error")) finish(data.optString("error"));
                else finish(data);
            } catch (org.json.JSONException error) {
                finish("response");
            }
        });
    }

    private void finish(String issue) {
        if (web == null) return;
        close();
        host.librarySilentResult(requestId, renew, null, issue);
    }

    private void finish(JSONObject data) {
        if (web == null) return;
        close();
        host.librarySilentResult(requestId, renew, data, "");
    }

    void close() {
        generation++;
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            WebView old = web;
            web = null;
            root.removeView(old);
            old.stopLoading();
            old.destroy();
        }
    }
}
