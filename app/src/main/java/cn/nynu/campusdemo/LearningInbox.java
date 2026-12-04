package cn.nynu.campusdemo;

import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

final class LearningInbox {
    private static final String URL = "https://notice.chaoxing.com/pc/notice/myNotice";
    private final MainActivity host;
    private final FrameLayout root;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private Consumer<String> callback;
    private String reader;
    private final Runnable timeout = () -> done("null");
    private final Runnable poll = this::inspect;

    LearningInbox(MainActivity host, FrameLayout root) { this.host = host; this.root = root; }

    private static boolean official(Uri uri) {
        return "https".equals(uri.getScheme()) && "notice.chaoxing.com".equals(uri.getHost())
                && "/pc/notice/myNotice".equals(uri.getPath()) && uri.getUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    void read(Consumer<String> result) {
        if (web != null) { result.accept("null"); return; }
        callback = result;
        try {
            if (reader == null) {
                try (InputStream in = host.getAssets().open("learning-inbox-reader.js")) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[1024];
                    int n;
                    while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                    reader = new String(out.toByteArray(), StandardCharsets.UTF_8);
                }
            }
            web = new WebView(host);
            web.setAlpha(0);
            web.setFocusable(false);
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.getSettings().setUserAgentString("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (!request.isForMainFrame() || official(request.getUrl())) return false;
                    ui.post(() -> { if (view == web) done("null"); });
                    return true;
                }
                @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                    if (view == web && !official(Uri.parse(url))) ui.post(() -> { if (view == web) done("null"); });
                }
                @Override public void onPageFinished(WebView view, String url) {
                    if (view == web && official(Uri.parse(url))) inspect();
                }
                @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (view == web && request.isForMainFrame()) done("null");
                }
                @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                    if (view == web && request.isForMainFrame()) done("null");
                }
                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    if (view == web) {
                        web = null;
                        root.removeView(view);
                        view.destroy();
                        done("null");
                    }
                    return true;
                }
            });
            root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
            ui.postDelayed(timeout, 8000);
            web.loadUrl(URL);
        } catch (Exception e) { done("null"); }
    }

    private void inspect() {
        WebView view = web;
        if (view == null || view.getUrl() == null || !official(Uri.parse(view.getUrl()))) return;
        view.evaluateJavascript(reader, value -> {
            if (web != view) return;
            if (value == null || "null".equals(value)) {
                ui.removeCallbacks(poll);
                ui.postDelayed(poll, 300);
                return;
            }
            try {
                JSONObject data = new JSONObject(value);
                done(data.has("publications") ? data.toString() : "null");
            } catch (Exception e) { done("null"); }
        });
    }

    private void done(String result) {
        Consumer<String> deliver = callback;
        close();
        if (deliver != null) deliver.accept(result);
    }

    void close() {
        ui.removeCallbacks(timeout);
        ui.removeCallbacks(poll);
        WebView old = web;
        web = null;
        callback = null;
        if (old != null) {
            old.stopLoading();
            root.removeView(old);
            old.destroy();
        }
    }
}