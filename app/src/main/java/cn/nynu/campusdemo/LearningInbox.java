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
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Consumer;

final class LearningInbox {
    private static final String URL = "https://notice.chaoxing.com/pc/notice/myNotice";
    private static final int DETAIL_LIMIT = 2;
    private static final long DETAIL_TIMEOUT = 3000;
    private final MainActivity host;
    private final FrameLayout root;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private Consumer<String> callback;
    private String reader, detailReader;
    private Set<String> seen = Collections.emptySet();
    private JSONArray publications, detailQueue;
    private int detailIndex;
    private boolean detailMode;
    private final Runnable timeout = () -> done("null");
    private final Runnable detailTimeout = this::skipDetail;
    private final Runnable poll = this::inspect;

    LearningInbox(MainActivity host, FrameLayout root) { this.host = host; this.root = root; }

    private static boolean officialList(Uri uri) {
        return "https".equals(uri.getScheme()) && "notice.chaoxing.com".equals(uri.getHost())
                && "/pc/notice/myNotice".equals(uri.getPath()) && uri.getUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static boolean officialDetail(Uri uri) {
        String host = uri.getHost();
        return "https".equals(uri.getScheme()) && host != null && host.endsWith(".chaoxing.com")
                && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private String asset(String name) throws Exception {
        try (InputStream in = host.getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    void read(Consumer<String> result, Set<String> knownIds) {
        if (web != null) { result.accept("null"); return; }
        callback = result;
        seen = knownIds == null ? Collections.emptySet() : new HashSet<>(knownIds);
        try {
            if (reader == null) reader = asset("learning-inbox-reader.js");
            if (detailReader == null) detailReader = asset("learning-inbox-detail-reader.js");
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
                    boolean allowed = detailMode ? officialDetail(request.getUrl()) : officialList(request.getUrl());
                    if (!request.isForMainFrame() || allowed) return false;
                    ui.post(() -> { if (view == web) { if (detailMode) skipDetail(); else done("null"); } });
                    return true;
                }
                @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                    if (view != web) return;
                    boolean allowed = detailMode ? officialDetail(Uri.parse(url)) : officialList(Uri.parse(url));
                    if (!allowed) ui.post(() -> { if (view == web) { if (detailMode) skipDetail(); else done("null"); } });
                }
                @Override public void onPageFinished(WebView view, String url) {
                    if (view != web) return;
                    if (detailMode) {
                        if (officialDetail(Uri.parse(url))) inspectDetail();
                    } else if (officialList(Uri.parse(url))) {
                        inspect();
                    }
                }
                @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (view == web && request.isForMainFrame()) {
                        if (detailMode) skipDetail(); else done("null");
                    }
                }
                @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                    if (view == web && request.isForMainFrame()) {
                        if (detailMode) skipDetail(); else done("null");
                    }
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
        if (view == null || view.getUrl() == null || !officialList(Uri.parse(view.getUrl()))) return;
        view.evaluateJavascript(reader, value -> {
            if (web != view) return;
            if (value == null || "null".equals(value)) {
                ui.removeCallbacks(poll);
                ui.postDelayed(poll, 300);
                return;
            }
            try {
                JSONObject data = new JSONObject(value);
                if (!data.has("publications")) { done("null"); return; }
                ui.removeCallbacks(timeout);
                publications = data.optJSONArray("publications");
                detailQueue = new JSONArray();
                for (int i = 0; publications != null && i < publications.length(); i++) {
                    JSONObject item = publications.optJSONObject(i);
                    if (item == null || seen.contains(item.optString("id"))) continue;
                    if (!item.optString("course").isEmpty() || !item.optString("courseId").isEmpty()
                            || !item.optString("workId").isEmpty()) continue;
                    if (!"deadline".equals(item.optString("kind"))) continue;
                    String href = item.optString("href");
                    if (href.isEmpty() || !officialDetail(Uri.parse(href))) continue;
                    detailQueue.put(i);
                    if (detailQueue.length() >= DETAIL_LIMIT) break;
                }
                if (detailQueue.length() == 0) { finishPublications(data); return; }
                detailMode = true;
                detailIndex = 0;
                loadDetail();
            } catch (Exception e) { done("null"); }
        });
    }

    private void loadDetail() {
        ui.removeCallbacks(detailTimeout);
        if (web == null) { done("null"); return; }
        if (publications == null || detailQueue == null || detailIndex >= detailQueue.length()) {
            finishPublications(null);
            return;
        }
        JSONObject item = publications.optJSONObject(detailQueue.optInt(detailIndex));
        String href = item == null ? "" : item.optString("href");
        if (href.isEmpty() || !officialDetail(Uri.parse(href))) {
            detailIndex++;
            loadDetail();
            return;
        }
        ui.postDelayed(detailTimeout, DETAIL_TIMEOUT);
        web.loadUrl(href);
    }

    private void inspectDetail() {
        WebView view = web;
        if (view == null) { done("null"); return; }
        view.evaluateJavascript(detailReader, value -> {
            ui.removeCallbacks(detailTimeout);
            if (web != view) return;
            try {
                JSONObject detail = new JSONObject(value == null ? "{}" : value);
                JSONObject item = publications == null ? null
                        : publications.optJSONObject(detailQueue.optInt(detailIndex));
                if (item != null) {
                    for (String key : new String[]{"course", "courseId", "classId", "workId"}) {
                        if (item.optString(key).isEmpty() && !detail.optString(key).isEmpty())
                            item.put(key, detail.optString(key));
                    }
                }
            } catch (Exception ignored) { }
            detailIndex++;
            loadDetail();
        });
    }

    private void skipDetail() {
        ui.removeCallbacks(detailTimeout);
        if (web == null) return;
        detailIndex++;
        loadDetail();
    }

    private void finishPublications(JSONObject base) {
        try {
            JSONObject out = base == null ? new JSONObject() : base;
            out.put("publications", publications == null ? new JSONArray() : publications);
            done(out.toString());
        } catch (Exception e) { done("null"); }
    }

    private void done(String result) {
        Consumer<String> deliver = callback;
        close();
        if (deliver != null) deliver.accept(result);
    }

    void close() {
        ui.removeCallbacks(timeout);
        ui.removeCallbacks(poll);
        ui.removeCallbacks(detailTimeout);
        WebView old = web;
        web = null;
        callback = null;
        publications = null;
        detailQueue = null;
        detailIndex = 0;
        detailMode = false;
        seen = Collections.emptySet();
        if (old != null) {
            old.stopLoading();
            root.removeView(old);
            old.destroy();
        }
    }
}
