package cn.nynu.campusdemo;

import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * 官方站点的 HTTP 出口，统一超时、请求头、Cookie 与读体方式。
 *
 * 只做「怎么发」这一层：路由（校园网直连 / VPN / 代理前缀）仍由各业务类决定，
 * 这里不参与任何跳转判断。GET 才重试一次，POST 一律不重试。
 */
final class Http {
    static final int CONNECT_TIMEOUT = 8000;
    static final int READ_TIMEOUT = 15000;
    static final int MAX_BYTES = 4 * 1024 * 1024;

    private Http() { }

    /** 带默认超时的连接；调用方可用 {@link #open} 覆盖超时。 */
    static HttpURLConnection open(String method, String url, Map<String, String> headers)
            throws IOException {
        return open(method, url, CONNECT_TIMEOUT, READ_TIMEOUT, headers);
    }

    static HttpURLConnection open(String method, String url, int connectMs, int readMs,
                                  Map<String, String> headers) throws IOException {
        return open(method, url, connectMs, readMs, headers, true);
    }

    /**
     * 不带 WebView Cookie 的连接。用于「只取静态资源、不能带上会话」的代理场景
     * （图书馆 CAS 回跳页的脚本由 {@link LibraryLoginActivity} 代取）。
     */
    static HttpURLConnection openPlain(String method, String url, int connectMs, int readMs,
                                       Map<String, String> headers) throws IOException {
        return open(method, url, connectMs, readMs, headers, false);
    }

    private static HttpURLConnection open(String method, String url, int connectMs, int readMs,
                                          Map<String, String> headers, boolean withCookies) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(connectMs);
        connection.setReadTimeout(readMs);
        connection.setUseCaches(false);
        connection.setInstanceFollowRedirects(false);
        if (headers != null) {
            for (Map.Entry<String, String> entry : headers.entrySet()) {
                if (entry.getValue() != null) connection.setRequestProperty(entry.getKey(), entry.getValue());
            }
        }
        // WebView 里登录拿到的 Cookie 也要能带到原生请求上（轨迹接口靠它）。
        if (withCookies) {
            String cookie = cookiesFor(url);
            if (!cookie.isEmpty() && connection.getRequestProperty("Cookie") == null) {
                connection.setRequestProperty("Cookie", cookie);
            }
        }
        return connection;
    }

    static String cookiesFor(String url) {
        try {
            String cookie = CookieManager.getInstance().getCookie(url);
            return cookie == null ? "" : cookie;
        } catch (RuntimeException ignored) {
            return "";
        }
    }

    static void writeBody(HttpURLConnection connection, byte[] body) throws IOException {
        connection.setDoOutput(true);
        connection.setFixedLengthStreamingMode(body.length);
        try (OutputStream out = connection.getOutputStream()) {
            out.write(body);
        }
    }

    static void writeJson(HttpURLConnection connection, String json) throws IOException {
        connection.setRequestProperty("Content-Type", "application/json;charset=UTF-8");
        writeBody(connection, json.getBytes(StandardCharsets.UTF_8));
    }

    /** 读完整响应体；4xx/5xx 读错误流，方便上层的错误分级判断。 */
    static String text(HttpURLConnection connection) throws IOException {
        int code = connection.getResponseCode();
        InputStream in = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
        if (in == null) return "";
        try (InputStream stream = in; ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            for (int n; (n = stream.read(chunk)) != -1; ) {
                if (buffer.size() + n > MAX_BYTES) throw new IOException("response too large");
                buffer.write(chunk, 0, n);
            }
            return buffer.toString("UTF-8");
        }
    }

    /**
     * GET 文本：网络层失败（IOException）重试一次，HTTP 状态码不重试。
     * 只读接口用它，其余老调用点继续自己 open + text。
     */
    static String getText(String url, Map<String, String> headers) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection connection = null;
            try {
                connection = open("GET", url, headers);
                int code = connection.getResponseCode();
                if (code >= 400) throw new HttpStatusException(code, url);
                return text(connection);
            } catch (HttpStatusException error) {
                throw error;
            } catch (IOException error) {
                last = error;
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        throw last == null ? new IOException("request failed") : last;
    }

    /**
     * 只读的 POST：这些路径在服务端没有副作用，网络失败可以像 GET 一样重试一次。
     * 白名单按路径后缀匹配；写接口（续借、上报、登录）永远不重试。
     */
    private static final String[] RETRYABLE_POST_SUFFIXES = {
            "/find/homePage/getGroupCode",
            "/find/loanInfo/loanList",
            "/find/loanInfo/loanHistoryList",
            "/execCardMethod/",
            "/v1/update",
            "/v1/cats/catalog",
            "/v1/cats/updates",
    };

    static boolean retryablePost(String url) {
        if (url == null) return false;
        for (String suffix : RETRYABLE_POST_SUFFIXES) {
            if (url.contains(suffix)) return true;
        }
        return false;
    }

    /** POST 文本：写接口只发一次；只读接口允许一次网络重试。 */
    static String postText(String url, String json, Map<String, String> headers) throws IOException {
        boolean retryable = retryablePost(url);
        IOException last = null;
        for (int attempt = 0; attempt < (retryable ? 2 : 1); attempt++) {
            HttpURLConnection connection = null;
            try {
                connection = open("POST", url, headers);
                writeJson(connection, json);
                int code = connection.getResponseCode();
                if (code >= 400) throw new HttpStatusException(code, url);
                return text(connection);
            } catch (HttpStatusException error) {
                throw error;
            } catch (IOException error) {
                last = error;
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
        throw last == null ? new IOException("request failed") : last;
    }

    /** HTTP 状态码异常：上层据 code 判断是登录失效还是服务异常。 */
    static final class HttpStatusException extends IOException {
        final int code;

        HttpStatusException(int code, String url) {
            super("http " + code + " " + url);
            this.code = code;
        }
    }
}
