package cn.nynu.campusdemo;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Read-only catalogue lookup on the library's public mobile site. No account is
 * involved: once the school's group code has been fetched the site answers
 * anonymous search requests.
 */
final class LibraryApi {
    static final String ORIGIN = "https://mfindnynu.libsp.cn";
    private static final String UA = "Mozilla/5.0 (Linux; Android 13; Pixel 6) "
            + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final int MAX_BYTES = 768 * 1024;
    private final MainActivity host;
    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private volatile boolean closed;
    private volatile String cachedGroup = "";

    LibraryApi(MainActivity host) { this.host = host; }

    void call(String id, String op, String params) {
        if (closed) return;
        pool.execute(() -> {
            JSONObject data = null;
            String error = "";
            try {
                String group = groupCode();
                if ("search".equals(op)) {
                    data = post("/find/unify/search", new JSONObject(params == null ? "{}" : params), group);
                } else if ("items".equals(op)) {
                    data = post("/find/physical/groupitems", new JSONObject(params == null ? "{}" : params), group);
                } else if ("covers".equals(op)) {
                    data = post("/find/unify/getPItemAndOnShelfCountAndDuxiuImageUrl",
                            new JSONObject(params == null ? "{}" : params), group);
                } else if ("dict".equals(op)) {
                    JSONObject reply = get("/find/groupResource/dict", group);
                    JSONArray locations = reply.optJSONObject("data") == null
                            ? null : reply.getJSONObject("data").optJSONArray("locationId");
                    data = new JSONObject().put("locations", locations == null ? new JSONArray() : locations);
                } else {
                    throw new IOException("unknown operation");
                }
            } catch (Exception e) {
                error = "图书服务暂不可用，请稍后重试";
            }
            host.libraryResult(id, data, error);
        });
    }

    private String groupCode() throws Exception {
        String cached = cachedGroup;
        if (!cached.isEmpty()) return cached;
        JSONObject reply = post("/find/homePage/getGroupCode",
                new JSONObject().put("mappingPath", ""), "");
        JSONObject data = reply.optJSONObject("data");
        String code = data == null ? "" : data.optString("groupCode");
        if (code.isEmpty()) throw new IOException("no group code");
        cachedGroup = code;
        return code;
    }

    private HttpsURLConnection open(String path, String group) throws IOException {
        java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
        headers.put("Accept", "application/json, text/plain, */*");
        headers.put("User-Agent", UA);
        headers.put("Origin", ORIGIN);
        headers.put("Referer", ORIGIN + "/");
        if (group != null && !group.isEmpty()) headers.put("groupcode", group);
        return (HttpsURLConnection) Http.open("GET", ORIGIN + path, 8000, 15000, headers);
    }

    private JSONObject read(HttpsURLConnection connection) throws Exception {
        try {
            if (connection.getResponseCode() != 200) throw new IOException("http " + connection.getResponseCode());
            JSONObject reply = new JSONObject(Http.text(connection));
            if (!reply.optBoolean("success")) throw new IOException("api rejected the request");
            return reply;
        } finally {
            connection.disconnect();
        }
    }

    private JSONObject get(String path, String group) throws Exception {
        HttpsURLConnection connection = open(path, group);
        connection.setRequestMethod("GET");
        return read(connection);
    }

    private JSONObject post(String path, JSONObject body, String group) throws Exception {
        String url = ORIGIN + path;
        // 只读的 POST（取 groupCode、借阅列表）允许一次网络重试；续借这类写操作不重试。
        if (Http.retryablePost(url)) {
            java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
            headers.put("Accept", "application/json, text/plain, */*");
            headers.put("User-Agent", UA);
            headers.put("Origin", ORIGIN);
            headers.put("Referer", ORIGIN + "/");
            if (group != null && !group.isEmpty()) headers.put("groupcode", group);
            JSONObject reply = new JSONObject(Http.postText(url, body.toString(), headers));
            if (!reply.optBoolean("success")) throw new IOException("api rejected the request");
            return reply;
        }
        HttpsURLConnection connection = open(path, group);
        try {
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json;charset=UTF-8");
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
        } catch (Exception e) {
            connection.disconnect();
            throw e;
        }
        return read(connection);
    }

    void close() {
        closed = true;
        pool.shutdownNow();
    }
}
