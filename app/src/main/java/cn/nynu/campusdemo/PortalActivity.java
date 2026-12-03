package cn.nynu.campusdemo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public class PortalActivity extends Activity {
    private WebView portal;
    private Button importButton;
    private String reader;
    private String enterAcademic;
    private final Handler callbacks = new Handler(Looper.getMainLooper());
    private int generation;
    private boolean fetching;
    private static final String ENTRY = "https://vpn.nynu.edu.cn/";

    private boolean schoolUrl(Uri uri) {
        String host = uri.getHost();
        return "https".equals(uri.getScheme()) && ("vpn.nynu.edu.cn".equals(host) ||
                "authserver.nynu.edu.cn".equals(host));
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            enterAcademic = readAsset("academic-entry.js");
            reader = "(async()=>{" + readAsset("calendar.js") + "\nreturn " + readAsset("portal-reader.js").trim() + "\n})()";
        } catch (Exception error) { finish(); return; }
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar = new LinearLayout(this);
        Button cancel = new Button(this);
        cancel.setText("返回");
        cancel.setOnClickListener(view -> finish());
        bar.addView(cancel);
        importButton = new Button(this);
        importButton.setText("获取学期课表");
        importButton.setOnClickListener(view -> importWeek());
        bar.addView(importButton);
        layout.addView(bar);
        portal = new WebView(this);
        portal.getSettings().setSavePassword(false);
        portal.getSettings().setSaveFormData(false);
        portal.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        portal.getSettings().setJavaScriptEnabled(true);
        portal.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        portal.getSettings().setDomStorageEnabled(true);
        portal.getSettings().setAllowFileAccess(false);
        portal.getSettings().setAllowContentAccess(false);
        portal.getSettings().setUseWideViewPort(true);
        portal.getSettings().setLoadWithOverviewMode(true);
        portal.getSettings().setBuiltInZoomControls(true);
        portal.getSettings().setDisplayZoomControls(false);
        portal.getSettings().setUserAgentString("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
        portal.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                generation++;
                callbacks.removeCallbacksAndMessages(null);
                fetching = false;
                importButton.setEnabled(true);
                importButton.setText("获取学期课表");
                importButton.setOnClickListener(v -> importWeek());
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!url.equals(view.getUrl())) return;
                if (isDashboard(url)) importWeek();
                else if (url.startsWith(ENTRY)) enterAfterLogin(generation, 0);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() && !schoolUrl(request.getUrl());
            }
        });
        layout.addView(portal, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(layout);
        portal.loadUrl(ENTRY);
    }

    private boolean isDashboard(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return schoolUrl(uri) && "vpn.nynu.edu.cn".equals(uri.getHost())
                && uri.getPath() != null && uri.getPath().endsWith("/nysfjw/frame/homes.action");
    }

    private void enterAfterLogin(int attempt, int poll) {
        if (generation != attempt || isFinishing() || isDestroyed()) return;
        Uri uri = Uri.parse(portal.getUrl());
        if (!"/".equals(uri.getPath()) && !"/index.html".equals(uri.getPath())) return;
        portal.evaluateJavascript(enterAcademic, opened -> {
            if (attempt != generation || isFinishing() || isDestroyed()) return;
            if ("true".equals(opened)) importButton.setText("正在进入教务平台…");
            else if (poll < 40) callbacks.postDelayed(() -> enterAfterLogin(attempt, poll + 1), 350);
        });
    }

    private String readAsset(String name) throws java.io.IOException {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(getAssets().open(name), StandardCharsets.UTF_8))) {
            StringBuilder out = new StringBuilder();
            String line;
            while ((line = in.readLine()) != null) out.append(line).append('\n');
            return out.toString();
        }
    }

    private void importWeek() {
        if (fetching || isFinishing()) return;
        if (!isDashboard(portal.getUrl())) {
            Toast.makeText(this,"请登录南阳师范 VPN，再打开「教务管理系统」",Toast.LENGTH_LONG).show();
            return;
        }
        fetching = true;
        int attempt = ++generation;
        importButton.setEnabled(false);
        importButton.setText("正在获取学期课表…");
        String start = "window.__nynuCourseResult=null; (async()=>{return " + reader.trim()
                + "})().then(data=>{window.__nynuCourseResult=data}).catch(()=>{"
                + "window.__nynuCourseResult={error:'获取课表失败，请重试'}});void 0";
        portal.evaluateJavascript(start, ignored -> awaitResult(attempt, SystemClock.elapsedRealtime() + 110000));
    }

    private void awaitResult(int attempt, long deadline) {
        if (generation != attempt || isFinishing() || isDestroyed() || !isDashboard(portal.getUrl())) return;
        portal.evaluateJavascript("window.__nynuCourseResult || null", value -> {
            if (generation != attempt || isFinishing() || isDestroyed()) return;
            if ("null".equals(value) && SystemClock.elapsedRealtime() < deadline) {
                callbacks.postDelayed(() -> awaitResult(attempt, deadline), 300);
                return;
            }
            fetching = false;
            importButton.setEnabled(true);
            importButton.setText("重新获取课表");
            try {
                JSONObject data = new JSONObject(value);
                if (data.optJSONArray("courses") != null && data.toString().getBytes(StandardCharsets.UTF_8).length < 200000) {
                    setResult(RESULT_OK,new Intent().putExtra("week",data.toString()));
                    finish();
                    return;
                }
                Toast.makeText(this,data.optString("error","课表格式或大小异常"),Toast.LENGTH_LONG).show();
                if ("login_required".equals(data.optString("code"))) {
                    importButton.setText("重新登录");
                    importButton.setOnClickListener(v -> {
                        importButton.setOnClickListener(next -> importWeek());
                        portal.loadUrl(ENTRY);
                    });
                }
            } catch (Exception error) {
                Toast.makeText(this,"未能取得完整课表，请重试",Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override public void onDestroy() {
        generation++;
        callbacks.removeCallbacksAndMessages(null);
        if (portal != null) {portal.stopLoading(); portal.destroy();}
        super.onDestroy();
    }
}
