package cn.nynu.campusdemo;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/**
 * 同步流程里与业务无关的那一半：不可见 WebView 的创建、读者脚本注入、代际号与销毁。
 *
 * 子类只保留两件事——「页面到没到」和「读到什么算成功」。
 * 解析规则全部在 assets/parsers.js：{@link #script(String)} 会把它拼在读者脚本前面，
 * 读者脚本用闭包里的 NYNUParsers，不再各自抄一份正则。
 */
abstract class WebViewSyncBase {
    static final String DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    static final String MOBILE_UA = "Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    protected final MainActivity host;
    protected final FrameLayout root;
    protected final Handler callbacks = new Handler(Looper.getMainLooper());
    /** 当前页面的 WebView；关闭后为 null，回调里必须判空。 */
    protected WebView web;
    /** 每次页面跳转 +1，用来丢弃上一页迟到的注入结果。 */
    protected int generation;
    private boolean closed;

    WebViewSyncBase(MainActivity host, FrameLayout root) {
        this.host = host;
        this.root = root;
    }

    /** 读 assets 里的 UTF-8 文本；五个同步类原来各有一份同样的实现。 */
    static String readAsset(Context context, String name) throws IOException {
        try (BufferedReader source = new BufferedReader(
                new InputStreamReader(context.getAssets().open(name), StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            String line;
            while ((line = source.readLine()) != null) text.append(line).append('\n');
            return text.toString();
        }
    }

    /** 读者脚本可能以 IIFE 结尾并带分号，包进括号前要先把尾部空白与分号去掉。 */
    static String body(String source) {
        String text = source == null ? "" : source.trim();
        while (text.endsWith(";")) text = text.substring(0, text.length() - 1).trim();
        return text;
    }
    protected String asset(String name) throws IOException {
        return readAsset(host, name);
    }

    /**
     * 读者脚本 + 解析器，拼成可直接 evaluateJavascript 的表达式。
     *
     * 读者脚本可以是自执行的 IIFE（portal-reader.js）也可以是函数表达式
     * （trajectory-reader.js），这两种写法的值都会原样返回：
     * 前者得到 Promise，后者得到函数，调用方按需追加 {@code (args)}。
     */
    protected String script(String name) throws IOException {
        // 括号不能省：读者脚本可能以换行开头，`return` 后直接换行会被自动分号插入吞掉，
        // 结果是「脚本注入成功但一句都没执行」（图书馆 reader 就是这么坏的）。
        return "(function(){" + asset("parsers.js") + "\nreturn (" + body(asset(name)) + ");\n})()";
    }

    /** 建一个不可见、只跑脚本的 WebView；调用方负责 {@link #attach}。 */
    protected WebView createWebView(String userAgent) {
        WebView view = new WebView(host);
        view.setAlpha(0f);
        view.setFocusable(false);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // 复用网关与教务的 CSS/JS/字体，减少每次同步的重复下载。
        settings.setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSavePassword(false);
        settings.setSaveFormData(false);
        if (userAgent != null) settings.setUserAgentString(userAgent);
        return view;
    }

    protected void attach(WebView view) {
        root.addView(view, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    protected boolean isClosed() {
        return closed;
    }

    /** 收尾：停加载、销毁 WebView、清掉所有延迟回调。幂等。 */
    void close() {
        closed = true;
        generation++;
        callbacks.removeCallbacksAndMessages(null);
        WebView old = web;
        web = null;
        if (old != null) {
            try { old.stopLoading(); } catch (RuntimeException ignored) { }
            root.removeView(old);
            old.destroy();
        }
        onClosed();
    }

    /** 子类清理自己的状态；此时 {@link #web} 已经是 null。 */
    protected void onClosed() { }
}
