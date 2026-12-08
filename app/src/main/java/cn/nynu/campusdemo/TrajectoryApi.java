package cn.nynu.campusdemo;

import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.function.BiConsumer;

/** Reads the ehall trajectory card over HTTPS using the WebView's session. */
final class TrajectoryApi {
    private static final Pattern TIME = Pattern.compile("\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}");
    private static final Pattern TRAVEL = Pattern.compile("^(?:.*?[-－]\\s*)?([进出])\\s*(.*)$");
    private static final String ENDPOINT =
            "https://ehall.nynu.edu.cn/execCardMethod/8093480480929783/CUS_CARD_ZZFW";
    private static final String BODY =
            "{\"cardWid\":\"8093480480929783\",\"cardId\":\"CUS_CARD_ZZFW\",\"method\":\"getChartInfo\","
            + "\"param\":{\"interfaceName\":\"getXssyGrgj\",\"lang\":\"zh_CN\",\"platformType\":0},\"n\":\"0.1\"}";

    private TrajectoryApi() {
    }

    static void fetch(String account, BiConsumer<String, Boolean> completion) {
        new Thread(() -> {
            String rows = null;
            boolean mismatch = false;
            try {
                rows = load(account);
            } catch (AccountMismatch failure) {
                mismatch = true;
            } catch (Exception ignored) { }
            final String result = rows;
            final boolean wrongAccount = mismatch;
            new Handler(Looper.getMainLooper()).post(() -> completion.accept(result, wrongAccount));
        }, "ehall-trajectory").start();
    }

    private static String load(String account) throws Exception {
        String cookie = CookieManager.getInstance().getCookie(ENDPOINT);
        if (cookie == null || cookie.isEmpty()) return null;

        HttpURLConnection connection = (HttpURLConnection) new URL(ENDPOINT).openConnection();
        connection.setRequestMethod("POST");
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(5000);
        connection.setReadTimeout(6000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json;charset=UTF-8");
        connection.setRequestProperty("Accept", "application/json, text/plain, */*");
        connection.setRequestProperty("Cookie", cookie);
        String text;
        try {
            try (OutputStream body = connection.getOutputStream()) {
                body.write(BODY.getBytes(StandardCharsets.UTF_8));
            }
            if (connection.getResponseCode() != 200) return null;
            try (InputStream stream = connection.getInputStream()) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int read;
                while ((read = stream.read(chunk)) != -1) {
                    if (buffer.size() + read > 1_048_576) return null;
                    buffer.write(chunk, 0, read);
                }
                text = buffer.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            connection.disconnect();
        }
        JSONObject payload = new JSONObject(text);
        JSONObject data = payload.optJSONObject("data");
        JSONArray list = data == null ? null : data.optJSONArray("list");
        if (list == null) return null;
        if (list.length() == 0) return "[]";

        JSONArray rows = new JSONArray();
        boolean missingOwner = false;
        for (int index = 0; index < list.length(); index++) {
            JSONObject item = list.optJSONObject(index);
            if (item == null) continue;
            String owner = field(item, "xh");
            if (owner.isEmpty()) missingOwner = true;
            else if (!owner.equalsIgnoreCase(account)) throw new AccountMismatch();
            if (rows.length() >= 500) continue;
            String time = field(item, "cssj");
            if (!TIME.matcher(time).matches()) continue;

            String gateText = field(item, "csdd");
            Matcher travel = TRAVEL.matcher(gateText);

            String place = field(item, "jzwmc");
            if (place.isEmpty()) place = field(item, "gisdlsj");
            if (place.isEmpty() || place.length() > 120) continue;

            JSONObject row = new JSONObject().put("time", time).put("place", place);
            if (travel.matches()) {
                row.put("direction", "进".equals(travel.group(1)) ? "in" : "out");
                String gate = travel.group(2).trim();
                if (!gate.isEmpty() && gate.length() <= 40) row.put("gate", gate);
            }
            rows.put(row);
        }
        return missingOwner || rows.length() == 0 ? null : rows.toString();
    }

    private static String field(JSONObject item, String key) {
        return item.isNull(key) ? "" : item.optString(key, "").trim();
    }

    private static final class AccountMismatch extends Exception { }
}
