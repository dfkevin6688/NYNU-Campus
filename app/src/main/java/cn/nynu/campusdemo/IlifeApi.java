package cn.nynu.campusdemo;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 慧生活798 的直饮水接口。
 *
 * 只做三件事：短信登录、设备授权、查询状态与账单。
 * 出水和结算必须在饮水机上手动完成，这里不做任何自动放水。
 */
final class IlifeApi {
    static final String BASE = "https://i.ilife798.com/api/v1";
    private static final String UA = "Android_ilife798_3.1.9";
    private static final String VERSION = "3.1.9";
    private static final String SALT = "AbCdEfGhIjKlMnOpQrStUvWxYz12345";
    /** 旧版 10 秒通用签名盐；作为领分签名回退候选。 */
    private static final String LEGACY_SCORE_SALT = "aslkdvcniu34h9tgufh278wv2";
    /** 服务端 Date 头与本地时钟的差值，用于 App 端 30 秒签名桶。 */
    private static volatile long serverOffsetMillis;

    private IlifeApi() { }

    static String md5(String text) {
        try {
            MessageDigest digest = MessageDigest.getInstance("MD5");
            byte[] bytes = digest.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder(32);
            for (byte b : bytes) out.append(String.format("%02x", b));
            return out.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** 登录签名：md5("authCode=<短信码>&un=<手机号><盐>") */
    static String loginSign(String phone, String sms) {
        return md5("authCode=" + sms + "&un=" + phone + SALT);
    }

    private static HttpURLConnection open(String path, Map<String, String> query, String token) throws Exception {
        StringBuilder url = new StringBuilder(BASE).append(path);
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
        c.setRequestProperty("user-agent", UA);
        c.setRequestProperty("VersionCode", VERSION);
        c.setRequestProperty("ApplicationType", "1,1");
        c.setRequestProperty("Accept", "application/json");
        c.setRequestProperty("Accept-Language", "zh-Hans-CN;q=1");
        if (token != null && !token.isEmpty()) c.setRequestProperty("Authorization", token);
        return c;
    }

    private static JSONObject read(HttpURLConnection c) throws Exception {
        int code = c.getResponseCode();
        long date = c.getDate();
        if (date > 0) serverOffsetMillis = date - System.currentTimeMillis();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        if (in == null) throw new java.io.IOException("empty");
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) != -1) bytes.write(buf, 0, n);
        in.close();
        String text = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        if (text.length() > 200_000) throw new java.io.IOException("too large");
        return new JSONObject(text);
    }

    static JSONObject get(String path, Map<String, String> query, String token) throws Exception {
        HttpURLConnection c = open(path, query, token);
        c.setRequestMethod("GET");
        try { return read(c); } finally { c.disconnect(); }
    }

    static JSONObject post(String path, Map<String, String> query, JSONObject body, String token) throws Exception {
        HttpURLConnection c = open(path, query, token);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        byte[] payload = body == null ? new byte[0] : body.toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream out = c.getOutputStream()) { out.write(payload); }
        try { return read(c); } finally { c.disconnect(); }
    }

    // ---- 具体接口 ----

    static JSONObject sendCode(String phone, String captcha, String seed) throws Exception {
        JSONObject body = new JSONObject().put("un", phone).put("authCode", captcha).put("s", Double.parseDouble(seed));
        return post("/acc/login/code", null, body, "");
    }

    static JSONObject login(String phone, String sms) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("sign", loginSign(phone, sms));
        JSONObject body = new JSONObject().put("un", phone).put("authCode", sms);
        return post("/acc/login", q, body, "");
    }

    static String captchaUrl(String seed, long ts) {
        return BASE + "/captcha/?s=" + seed + "&r=" + ts;
    }

    static JSONObject deviceStatus(String did, String token) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("did", did);
        return get("/ui/app/dev/status", q, token);
    }

    /** 账户级积分抵扣开关：结算时优先扣积分。 */
    static JSONObject setUseScore(String token, int value) throws Exception {
        JSONObject body = new JSONObject().put("useScore", value);
        return post("/acc/upt", null, body, token);
    }

    static JSONObject start(String did, String token) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("did", did);
        q.put("upgrade", "true");
        q.put("ptype", "91");
        q.put("rcp", "false");
        return get("/dev/start", q, token);
    }

    static JSONObject end(String did, String token) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("did", did);
        q.put("rcp", "false");
        return get("/dev/end", q, token);
    }

    static JSONObject bills(String token) throws Exception {
        return bills(token, 1);
    }

    private static JSONObject bills(String token, int page) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("page", Integer.toString(page));
        q.put("size", "3");
        return get("/bill/lst-owner", q, token);
    }

    static JSONObject todaySpend(String token) throws Exception {
        ZoneId zone = ZoneId.of("Asia/Shanghai");
        LocalDate today = LocalDate.now(zone);
        long from = today.atStartOfDay(zone).toInstant().toEpochMilli();
        long until = today.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli();
        long cents = 0;
        long previous = Long.MAX_VALUE;
        Set<String> seen = new HashSet<>();
        // The bill list is newest first. Require an end marker before showing a total.
        for (int page = 1; page <= 20; page++) {
            JSONObject reply = bills(token, page);
            if (reply.optInt("code", -999) != 0) return reply;
            JSONArray rows = reply.optJSONArray("data");
            if (rows == null) break;
            boolean complete = rows.length() < 3;
            for (int i = 0; i < rows.length(); i++) {
                JSONObject bill = rows.getJSONObject(i);
                String id = bill.isNull("id") ? "" : bill.optString("id", "");
                if (!id.isEmpty() && !seen.add(id)) continue;
                long at = bill.optLong("ctime");
                if (at > 0 && at < 100_000_000_000L) at *= 1000;
                if (at <= 0 || at >= until || at > previous) {
                    return new JSONObject().put("code", -999).put("msg", "账单时间异常");
                }
                previous = at;
                if (at < from) { complete = true; break; }
                double payment = bill.optDouble("payment");
                if (!Double.isFinite(payment) || payment < 0 || payment >= 1e9) {
                    return new JSONObject().put("code", -999).put("msg", "账单金额不完整");
                }
                cents += Math.round(payment * 100);
            }
            if (complete) return new JSONObject().put("code", 0).put("date", today.toString()).put("cents", cents);
        }
        return new JSONObject().put("code", -999).put("msg", "今日账单尚未读取完整");
    }

    /** 设备详情：名称、地址、单位、钱包（实测 /ui/app/dev/home/1?did= 可用）。 */
    static JSONObject deviceHome(String did, String token) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("did", did);
        return get("/ui/app/dev/home/1", q, token);
    }

    /** 账单详情：原价、折扣、设备、单号（实测 /bill/view-full?id= 可用）。 */
    static JSONObject billFull(String id, String token) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("id", id);
        return get("/bill/view-full", q, token);
    }

    /** 领分接口的候选数量：0=App 30 秒+登录盐，1=App 30 秒+旧盐，2=旧版 10 秒+旧盐。 */
    static final int SCORE_CANDIDATES = 3;

    static JSONObject missions(String token) throws Exception {
        return get("/acc/score/mission-lst", null, token);
    }

    static JSONObject scoreLedger(String token) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("page", "0");
        q.put("size", "50");
        q.put("hasCount", "1");
        q.put("src", "");
        return get("/acc/score/score-lst", q, token);
    }

    static JSONObject accScore(String token) throws Exception {
        return get("/acc/score/acc-score", null, token);
    }

    /** uid：/acc/view-info 的 data.id，App 登录与领分都用这个值。 */
    static String uidOf(String token) throws Exception {
        try {
            JSONObject r = get("/acc/view-info", null, token);
            JSONObject d = r.optJSONObject("data");
            return d == null ? "" : d.optString("id");
        } catch (Exception error) {
            return "";
        }
    }

    private static String tail(String value) {
        if (value == null) return "";
        return value.length() <= 8 ? value : value.substring(value.length() - 8);
    }

    /**
     * 领一次分。
     *
     * 0：App 3.1.9，30 秒时间桶，盐与 App 登录相同，s=1（life-798 v5.5.0 的实现）。
     * 1：App 3.1.9，30 秒时间桶，指南里的旧领分盐，s=1。
     * 2：旧版 10 秒时间桶，旧领分盐，s=0（指南原文）。
     *
     * 只有验签失败才切换候选；业务错误不重试。
     */
    static JSONObject scoreSend(String token, String uid, String adId,
                                boolean signIn, int weekday, int score, int candidate) throws Exception {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("sign", scoreSign(candidate, adId, token, uid));
        q.put("s", candidate == 2 ? "0" : "1");
        JSONObject body = new JSONObject().put("adId", adId).put("addScore", score);
        if (signIn) {
            // 现行 App 签到不带 type；旧版 10 秒协议按指南带 type=101。
            if (candidate == 2) body.put("type", 101);
            body.put("weekday", weekday).put("addScoreType", 1);
        } else {
            body.put("type", 101);
            body.put("addScoreType", "1705776998".equals(adId) ? 2 : 4);
        }
        return post("/acc/score/score-send", q, body, token);
    }

    /** 接口返回是否明确指向签名/验签问题。 */
    static boolean isSignatureFailure(JSONObject response) {
        if (response == null) return false;
        String msg = response.optString("msg", "");
        return msg.contains("验签") || msg.contains("签名");
    }

    private static String scoreSign(int candidate, String adId, String token, String uid) {
        long now = System.currentTimeMillis() + serverOffsetMillis;
        int bucketSeconds = candidate == 2 ? 10 : 30;
        long n = bucketSeconds * (now / (bucketSeconds * 1000L));
        String salt = candidate == 0 ? SALT : LEGACY_SCORE_SALT;
        return md5(adId + n + tail(token) + tail(uid) + salt);
    }

    static JSONObject scoreBalance(String token) throws Exception {
        return get("/acc/score/mission-lst", null, token);
    }

    /** 把接口 code 翻成给人看的话。 */
    static String describe(int code, String msg) {
        switch (code) {
            case 0: return "";
            case -15: return "这台设备正在被别人使用，换一台或等一会儿";
            case -2: return "上一次接水还没结算，请到饮水机上按「结算」键";
            case -21: return "需要重新登录";
            case -88: return "还没有开通支付宝免密，请先在慧生活798 里开通";
            case -87: return "免密签约已过期，请重新签约";
            case -98: return "操作太频繁，稍后再试";
            case -99: return "登录已过期，请重新登录";
            default: return msg == null || msg.isEmpty() ? ("操作失败（" + code + "）") : msg;
        }
    }
}
