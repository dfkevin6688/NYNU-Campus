package cn.nynu.campusdemo;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * U净（美的校园洗衣）接口。
 *
 * 登录用 x-app-code: BO / 1.1.0；业务查询用 x-app-code: ZA / 2.4.18 + Bearer token。
 * 接口路径与协议来自开源实现（SchedR、liteU、ujing-mini），见 docs/U净洗衣-实现规划.md。
 */
final class UjingApi {
    static final String BASE = "https://phoenix.ujing.online";
    private static final String LOGIN_APP = "BO";
    private static final String LOGIN_VER = "1.1.0";
    private static final String APP = "ZA";
    private static final String VER = "2.4.18";

    private UjingApi() { }

    private static HttpURLConnection open(String path, Map<String, String> query, String token,
                                          String appCode, String appVersion) throws Exception {
        StringBuilder url = new StringBuilder(BASE).append("/api/v1/").append(path);
        if (query != null && !query.isEmpty()) {
            char sep = path.contains("?") ? '&' : '?';
            for (Map.Entry<String, String> e : query.entrySet()) {
                url.append(sep).append(URLEncoder.encode(e.getKey(), "UTF-8")).append('=')
                        .append(URLEncoder.encode(e.getValue(), "UTF-8"));
                sep = '&';
            }
        }
        HttpURLConnection c = (HttpURLConnection) new URL(url.toString()).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("x-app-code", appCode);
        c.setRequestProperty("x-app-version", appVersion);
        c.setRequestProperty("Accept", "application/json");
        if (token != null && !token.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + token);
        return c;
    }

    private static JSONObject read(HttpURLConnection c) throws Exception {
        int code = c.getResponseCode();
        if (code == 401 || code >= 300 && code < 400) return new JSONObject().put("code", code);
        try (InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream()) {
            if (in == null) return new JSONObject().put("code", code >= 400 ? code : -999);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (bytes.size() + n > 300_000) throw new IOException("U净响应过大");
                bytes.write(buf, 0, n);
            }
            JSONObject result;
            try { result = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8)); }
            catch (JSONException e) { return new JSONObject().put("code", code >= 400 ? code : -999); }
            if (code >= 400 && (succeeded(result) || !result.has("code"))) result.put("code", code);
            return result;
        }
    }

    static JSONObject getLogin(String path, Map<String, String> query) throws Exception {
        HttpURLConnection c = open(path, query, "", LOGIN_APP, LOGIN_VER);
        c.setRequestMethod("GET");
        try { return read(c); } finally { c.disconnect(); }
    }

    static JSONObject postLogin(String path, JSONObject body) throws Exception {
        HttpURLConnection c = open(path, null, "", LOGIN_APP, LOGIN_VER);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        try {
            try (OutputStream out = c.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            return read(c);
        } finally { c.disconnect(); }
    }

    static JSONObject getBus(String path, Map<String, String> query, String token) throws Exception {
        HttpURLConnection c = open(path, query, token, APP, VER);
        c.setRequestMethod("GET");
        try { return read(c); } finally { c.disconnect(); }
    }

    static JSONObject postBus(String path, JSONObject body, String token) throws Exception {
        HttpURLConnection c = open(path, null, token, APP, VER);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        try {
            try (OutputStream out = c.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            return read(c);
        } finally { c.disconnect(); }
    }

    // ── 具体接口 ──────────────────────────────────────────────

    static JSONObject sendCaptcha(String mobile) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("mobile", mobile);
        q.put("type", "1");
        return getLogin("v1/captcha", q);
    }

    static JSONObject login(String mobile, String captcha) throws Exception {
        JSONObject body = new JSONObject().put("mobile", mobile).put("captcha", captcha);
        return postLogin("login", body);
    }

    static JSONObject checkLogin(String token) throws Exception {
        return getBus("captchaHasLogin", null, token);
    }

    static JSONObject userInfo(String token) throws Exception {
        return getBus("users/", null, token);
    }

    static JSONObject scan(String token, String qrCode) throws Exception {
        return postBus("devices/scanWasherCode", new JSONObject().put("qrCode", qrCode), token);
    }

    static JSONObject programs(String token, String deviceId) throws Exception {
        return getBus("app/washer/devices/program/info", java.util.Collections.singletonMap("deviceId", deviceId), token);
    }

    static JSONObject buildingStores(String token, String keyword) throws Exception {
        // 卧龙岗校区中段的校园查询点，覆盖同一路段的东、中、西区。
        return nearbyStores(token, "32.9778", "112.4871", "2000", keyword);
    }

    static JSONObject eastNearbyStores(String token) throws Exception {
        return nearbyStores(token, "32.97221", "112.48954", "450", null);
    }

    private static JSONObject nearbyStores(String token, String lat, String longitude, String scope, String keyword)
            throws Exception {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("lat", lat);
        query.put("lont", longitude);
        query.put("scope", scope);
        query.put("page", "1");
        query.put("size", "100");
        query.put("mode", "BA");
        if (keyword != null) query.put("keyword", keyword);
        return getBus("stores/near", query, token);
    }

    static JSONObject storeAvailability(String token, String storeId, int deviceTypeId, String keyword) throws Exception {
        // 收藏的洗衣房可能没有 deviceTypeId；devices/reserve 会返回 1614。
        // 用洗衣房名走 stores/near 汇总，不需要扫码。
        if (deviceTypeId <= 0 && keyword != null && !keyword.trim().isEmpty()) {
            JSONObject nearby = nearbyStores(token, "32.9778", "112.4871", "2000", keyword.trim());
            JSONObject data = nearby.optJSONObject("data");
            JSONArray list = data == null ? null : data.optJSONArray("storeList");
            for (int i = 0; list != null && i < list.length(); i++) {
                JSONObject store = list.optJSONObject(i);
                if (store == null || !storeId.equals(store.optString("id"))) continue;
                JSONArray info = store.optJSONArray("storeInfo");
                JSONArray devices = new JSONArray();
                for (int j = 0; info != null && j < info.length(); j++) {
                    JSONObject type = info.optJSONObject(j);
                    if (type == null || type.optInt("category", -1) != 1) continue;
                    String name = type.optString("deviceTypeName", "");
                    if (name.isEmpty()) name = "洗衣机";
                    devices.put(new JSONObject().put("device", new JSONObject()
                            .put("deviceTypeName", name)
                            .put("free", type.opt("access"))
                            .put("total", type.opt("num"))));
                }
                if (devices.length() > 0) {
                    return new JSONObject().put("code", 0).put("data", new JSONObject().put("devices", devices));
                }
            }
        }
        Map<String, String> query = new LinkedHashMap<>();
        query.put("storeId", storeId);
        if (deviceTypeId > 0) query.put("deviceTypeId", Integer.toString(deviceTypeId));
        JSONObject result = getBus("devices/reserve", query, token);
        JSONObject payload = result.optJSONObject("data");
        JSONArray devices = payload == null ? null : payload.optJSONArray("devices");
        if (result.optInt("code", -999) == 401 || succeeded(result) && devices != null && devices.length() > 0) return result;

        JSONObject detail = getBus("app/washer/store/info", java.util.Collections.singletonMap("storeId", storeId), token);
        if (detail.optInt("code", -999) == 401) return detail;
        if (!succeeded(detail)) return result;
        payload = detail.optJSONObject("data");
        JSONArray tags = payload == null ? null : payload.optJSONArray("deviceTags");
        if (tags == null || tags.length() == 0) return result;
        devices = new JSONArray();
        for (int i = 0; i < tags.length(); i++) {
            JSONObject tag = tags.optJSONObject(i);
            if (tag == null) continue;
            devices.put(new JSONObject().put("device", new JSONObject()
                    .put("deviceTypeName", tag.opt("deviceTypeName"))
                    .put("free", tag.opt("idleNum"))
                    .put("total", tag.opt("totalNum"))));
        }
        return new JSONObject().put("code", 0).put("data", new JSONObject().put("devices", devices));
    }

    static JSONObject orderDetail(String token, String orderId) throws Exception {
        return getBus("orders/" + orderId + "/detail", java.util.Collections.singletonMap("additional", "price"), token);
    }

    static JSONObject createOrder(String token, JSONObject body) throws Exception {
        return postBus("orders/create", body, token);
    }

    static JSONObject alipay(String token, String orderId, String subjectId, String deviceId) throws Exception {
        Map<String, String> query = new LinkedHashMap<>();
        query.put("orderId", orderId);
        query.put("serviceSubjectId", subjectId);
        query.put("deviceId", deviceId);
        JSONObject methods = getBus("payment/methods", query, token);
        if (!succeeded(methods)) return methods;
        JSONObject body = methods.optJSONObject("data");
        JSONArray channels = body == null ? null : body.optJSONArray("channels");
        JSONObject fallback = null;
        for (int i = 0; channels != null && i < channels.length(); i++) {
            JSONObject option = channels.optJSONObject(i);
            if (option == null || option.isNull("branchType")) continue;
            String channel = option.optString("channel");
            if (!"alipayF2F".equals(channel) && !"alipay".equals(channel)) continue;

            Map<String, String> args = new LinkedHashMap<>();
            args.put("orderId", orderId);
            args.put("channel", channel);
            args.put("branchType", option.optString("branchType"));
            args.put("couponId", "");
            args.put("isUseRedPacket", "false");
            args.put("redPacketId", "0");
            args.put("alipayF2FNoAds", "false");
            args.put("jumpToAliMini", "false");
            args.put("payVersion", "1");
            JSONObject result = getBus("payment/arguments", args, token);
            if (!succeeded(result)) {
                if (result.optInt("code", -999) == 401) return result;
                continue;
            }
            JSONObject data = result.optJSONObject("data");
            JSONObject info = data == null ? null : data.optJSONObject("payInfo");
            if (info == null && data != null) info = data;
            String url = info == null ? "" : info.optString("url");
            String orderInfo = info == null ? "" : info.optString("orderInfo");
            boolean queryPay = data != null && (data.optBoolean("skipPay", false) || data.optBoolean("jumpToQuery", false));
            if (!url.isEmpty() || queryPay) {
                data.put("channel", channel);
                return result;
            }
            if (!orderInfo.isEmpty() && fallback == null) {
                data.put("channel", channel);
                data.put("hasOrderInfo", true);
                fallback = result;
            }
        }
        if (fallback != null) return fallback;
        return new JSONObject().put("code", -998).put("msg", "此订单没有可拉起的支付宝渠道");
    }

    static JSONObject lastPayStatus(String token, String orderId) throws Exception {
        return getBus("app/payment/" + orderId + "/lastPayStatus", null, token);
    }

    /** Nordic 洗衣机：读到的设备状态/指令上报，云端回传明文指令。 */
    static JSONObject nordicReport(String token, JSONObject report) throws Exception {
        return postBus("ble/data/report/nordic", report, token);
    }

    static boolean succeeded(JSONObject result) {
        int code = result.optInt("code", -999);
        return code == 0 || code == 200;
    }

    static String describe(int code, String msg) {
        switch (code) {
            case 0: return "";
            case 401: return "U净登录已过期，请重新登录";
            case 429: return "请求太频繁，请稍后重试";
            case 1002: return "请求参数不对";
            case 2005: return "洗衣机已停用（每日 22:30–次日 06:00），请 06:00 后再使用";
            case 1614: return "U净未返回此洗衣房的汇总状态（1614），可扫码查单台";
            case -999: return "U净返回了无法读取的结果";
            default: return msg == null || msg.isEmpty() ? ("操作失败（" + code + "）") : msg;
        }
    }
}
