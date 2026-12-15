package cn.nynu.campusdemo;

import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** One official-site WebView, behind the campus UI, for the duration of a sync. */
final class AccountSync extends WebViewSyncBase {
    private static final long LOGIN_LIMIT = 45_000;
    private static final long VERIFICATION_LIMIT = 120_000;
    private static final long HOMEWORK_LIMIT = 180_000;
    private static final long LEARNING_STEP_LIMIT = 18_000;
    private static final String LEARNING_COURSES = "https://mooc1.chaoxing.com/visit/interaction";
    private static final long LEARNING_CATALOG_LIMIT = 30_000;
    private static final long WORK_URL_TTL = 8 * 60 * 60 * 1000L;
    // The power site answers 403 unless the request looks like WeChat, and its
    // sign-in only completes when a CAS ticket already exists, so the caller must
    // have signed in to the school account first.
    private static final String POWER_ENTRY = "https://dk.nynu.edu.cn/outIndex/power";
    private static final String POWER_UA = "Mozilla/5.0 (Linux; Android 13; Pixel 6) "
            + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 "
            + "MicroMessenger/8.0.44(0x18002c2b) NetType/WIFI Language/zh_CN";
    private static final long POWER_LIMIT = 60_000;
    private static final long POWER_LOGIN_LIMIT = 90_000;
    private static final String DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) "
            + "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final String SCHOOL_LOGIN = "https://authserver.nynu.edu.cn/authserver/login";
    private static final String SCHOOL_PORTAL = "https://vpn.nynu.edu.cn/";
    private static final String SCHOOL_ACADEMIC_HOME = SCHOOL_PORTAL
            + "http/77726476706e69737468656265737421feee52852d27265e67069ce29d51367b58d2/nysfjw/frame/homes.action";
    private static final String SCHOOL_CAMPUS_HOST = "nysyjw.nynu.edu.cn";
    private static final String SCHOOL_CAMPUS_ROOT = "http://" + SCHOOL_CAMPUS_HOST + "/nysfjw/";
    private static final String SCHOOL_CAMPUS_CAS = SCHOOL_CAMPUS_ROOT + "caslogin";
    private final LinkedHashMap<String, JSONObject> tasks = new LinkedHashMap<>();
    private final LinkedHashMap<String, JSONObject> fullCourseTasks = new LinkedHashMap<>();
    private final Set<String> fullCheckedIds = new java.util.LinkedHashSet<>();
    private int fullCompleted, fullSkipped;
    private String fullFirstIssue = "", fullLastIssue = "";
    private final boolean school, grades, curriculum, sessionOnly, power;
    private final String kind;
    private final String reader, submit, academicEntry, academicReader, loginState;
    private final JSONObject classroomQuery;
    private final String powerMode, powerParams, powerRequestId;
    private String powerReader = "";
    private boolean powerInjected, powerAuthTried, powerLoggingIn;
    private int powerSubmitTries;
    private String powerLastUrl = "";
    private String originalPowerTicket;

    private void powerLog(String text) {
        if (power) android.util.Log.d("NYNU-POWER", text);
    }
    private final String requestedAccount;
    private String account, password;
    private String rememberAccount, rememberPassword;
    private final boolean manualSaved, canUseSaved;
    private boolean loadedSaved, restartedForAuth;
    private boolean rememberedSubmitted;
    private final boolean explicitCredentials;
    private boolean campusEntry, campusLoginOpened, schoolRenewRequested;
    private Boolean rememberResult;
    private final HomeworkCourseScope homeworkScope;
    private boolean catalogOnly, fullCourseScan;
    private Set<String> chosenCourses;
    private Set<String> inboxCourses;
    private JSONArray courseCatalog = new JSONArray();
    private JSONArray courses;
    private JSONArray skippedNames = new JSONArray();
    private int availableCourses;
    private JSONObject course;
    private int position, previous;
    private long submitted, deadline, learningStepDeadline;
    private String learningStep = "打开学习通登录入口";
    private boolean submitting;
    private boolean readingSchedule;
    private boolean schoolAuthenticated;
    private final long loginStarted;
    private boolean readingHomework;
    private LinearLayout verificationPanel;
    private LinearLayout verificationBar;
    private TextView verificationTitle;

    AccountSync(MainActivity host, FrameLayout root, String kind, String account, String password,
                long loginStarted, String scope, boolean remember, boolean manualSaved) throws Exception {
        this(host, root, kind, account, password, loginStarted, scope, remember, manualSaved, "", "", "");
    }

    AccountSync(MainActivity host, FrameLayout root, String kind, String account, String password,
                long loginStarted, String scope, boolean remember, boolean manualSaved,
                String powerMode, String powerParams, String powerRequestId) throws Exception {
        super(host, root);
        this.kind = kind;
        this.power = "power".equals(kind);
        this.powerMode = power ? powerMode : "";
        this.powerParams = power ? normalizedPowerParams(powerMode, powerParams) : "";
        this.powerRequestId = power ? powerRequestId : "";
        this.school = !power && !kind.equals("chaoxing") && !kind.equals("learning-cookie");
        this.grades = kind.equals("grades");
        this.curriculum = kind.equals("curriculum");
        this.classroomQuery = kind.equals("classroom") ? new JSONObject(scope) : null;
        this.sessionOnly = kind.endsWith("-cookie");
        this.requestedAccount = school || power ? account : "";
        this.account = account;
        this.password = password;
        this.manualSaved = manualSaved;
        this.canUseSaved = !power && password.isEmpty() &&
                (classroomQuery == null || !"catalog".equals(classroomQuery.optString("op"))) && (school
                ? !requestedAccount.isEmpty() && (host.schoolVault().status() & 2) != 0
                : this.manualSaved || (host.learningVault().status() & 2) != 0);
        explicitCredentials = (kind.equals("chaoxing") || kind.equals("account")) &&
                !manualSaved && !account.isEmpty() && !password.isEmpty();
        if (explicitCredentials && remember) {
            rememberResult = false;
            rememberAccount = account;
            rememberPassword = password;
        }
        this.loginStarted = loginStarted;
        this.homeworkScope = kind.equals("chaoxing") ? parseHomeworkOptions(scope) : null;
        submit = asset("account-submit.js");
        academicEntry = school ? asset("academic-entry.js") : "";
        // 读者脚本只做「打开页面 + 等结果」，解析规则统一来自 parsers.js。
        academicReader = school ? "(function(){" + asset("parsers.js") + "\nreturn (" + WebViewSyncBase.body(asset("academic-reader.js")) + ");})()" : "";
        loginState = school || power ? "" : asset("chaoxing-login-state.js");
        reader = power ? "" : school ? "(async()=>{" + asset("parsers.js") + "\n" + asset("calendar.js")
                + "\nreturn (" + WebViewSyncBase.body(asset("portal-reader.js")) + ");})()"
                        : asset("chaoxing-reader.js");
        if (power) powerReader = asset("power-reader.js");
    }

    /** Re-serialise the caller's object so no script text from the UI reaches the WebView. */
    private static String normalizedPowerParams(String mode, String params) throws Exception {
        JSONObject input = params == null || params.isEmpty() ? new JSONObject() : new JSONObject(params);
        JSONObject clean = new JSONObject();
        for (String key : new String[]{"areaId", "buildId", "compCode", "roomId"}) {
            String value = input.optString(key, "");
            if (!value.isEmpty() && value.matches("[0-9]{1,20}")) clean.put(key, value);
        }
        clean.put("mode", mode);
        return clean.toString();
    }
    private HomeworkCourseScope parseHomeworkOptions(String scope) {
        if (scope == null || scope.length() > 48000) return null;
        try {
            JSONObject input = new JSONObject(scope);
            catalogOnly = input.optBoolean("catalog");
            fullCourseScan = input.optBoolean("full");
            JSONArray choices = input.optJSONArray("selected");
            JSONArray hints = input.optJSONArray("inboxCourses");
            if (hints != null) {
                inboxCourses = new HashSet<>();
                for (int i = 0; i < Math.min(hints.length(), 20); i++) {
                    String name = hints.optString(i);
                    if (!name.isEmpty() && name.length() <= 170) inboxCourses.add(normalizeCourseName(name));
                }
            }
            if (choices != null && choices.length() <= 512) {
                Set<String> ids = new HashSet<>();
                for (int i = 0; i < choices.length(); i++) {
                    String id = choices.optString(i);
                    if (!validCourseId(id)) return null;
                    ids.add(id);
                }
                chosenCourses = ids;
            }
            JSONArray raw = input.optJSONArray("names");
            if (raw == null || raw.length() > 256 || input.optString("start").isEmpty()) return null;
            ArrayList<String> names = new ArrayList<>();
            for (int i = 0; i < raw.length(); i++) {
                Object value = raw.get(i);
                if (!(value instanceof String) || ((String)value).length() > 170) return null;
                names.add((String)value);
            }
            HomeworkCourseScope filter = new HomeworkCourseScope(LocalDate.parse(input.getString("start")), names);
            return filter.hasNames() || catalogOnly || fullCourseScan ? filter : null;
        } catch (Exception | LinkageError e) { return null; }
    }

    private boolean allowed(Uri u) {
        String h = u.getHost();
        if (school && campusEntry && SCHOOL_CAMPUS_HOST.equals(h)) {
            return u.getUserInfo() == null && u.getPath() != null && u.getPath().startsWith("/nysfjw/")
                    && ("http".equals(u.getScheme()) && (u.getPort() == -1 || u.getPort() == 80)
                    || "https".equals(u.getScheme()) && (u.getPort() == -1 || u.getPort() == 443));
        }
        return "https".equals(u.getScheme()) && h != null && u.getUserInfo() == null &&
                (u.getPort() == -1 || u.getPort() == 443) && (power ?
                h.equals("dk.nynu.edu.cn") || h.equals("authserver.nynu.edu.cn") : school ?
                h.equals("vpn.nynu.edu.cn") || h.equals("authserver.nynu.edu.cn") : h.endsWith(".chaoxing.com"));
    }
    void start() {
        debug("sync start kind=" + kind + " school=" + school + " savedVault=" + canUseSaved);
        web = new WebView(host);
        web.setAlpha(0);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setFocusable(false);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(school);
        web.getSettings().setDomStorageEnabled(true);
        // 这里不再启用 LOAD_CACHE_ELSE_NETWORK：同步用的 WebView 一旦读到缓存里的教务页，
        // 会把「会话已过期」的旧页面当成当前状态（0.6 的缓存模式只在主界面生效）。
        web.getSettings().setCacheMode(android.webkit.WebSettings.LOAD_DEFAULT);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setSaveFormData(false);
        web.getSettings().setSavePassword(false);
        web.getSettings().setUserAgentString(power ? POWER_UA : DESKTOP_UA);
        if (school || power) root.addView(web, 0, new FrameLayout.LayoutParams(-1,-1));
        else {
            prepareVerificationPanel();
            deadline = loginStarted + LOGIN_LIMIT;
        }
        // 官方页面的控制台内容可能包含身份信息，只保留级别和行号。
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                debug("js " + message.messageLevel() + " @" + message.lineNumber());
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                Uri target = r.getUrl();
                powerLog("nav " + target.getHost() + target.getPath() + (powerLoggingIn ? " [login]" : ""));
                // 认证成功后回电费入口，避免继续进入无关的门户页面。
                if (power && powerLoggingIn && submitted != 0 && newPowerTicket()) {
                    goToPowerPage();
                    return true;
                }
                if (power && allowed(target) && "authserver.nynu.edu.cn".equals(target.getHost())) {
                    // 拿到票据就够了：认证服务器之后会跳个人中心，其中还夹着明文 HTTP，
                    // 跟着走必然被白名单和 cleartext 策略拦下。
                    if (powerLoggingIn || hasSchoolTicket()) return false;
                    if (beginPowerLogin()) return true;
                    String need = "请先在「我的」登录学校账号并勾选记住密码，电费才能自动查询";
                    callbacks.post(() -> { if (v == web) finish(issueJson("login_required", need), need, true); });
                    return true;
                }
                String hostName = target.getHost() == null ? "" : target.getHost();
                // 万一还是跳到了微信/企业微信自己的域名，说明落到了免密分支：
                // 立刻改道账号密码，而不是把它当成"非法地址"。
                if (power && (hostName.endsWith("weixin.qq.com") || hostName.endsWith("work.weixin.qq.com"))) {
                    if (!powerLoggingIn && beginPowerLogin()) return true;
                    String need = "学校认证要求微信环境，App 内无法完成；请先在「我的」登录学校账号并勾选记住密码";
                    callbacks.post(() -> { if (v == web) finish(issueJson("login_required", need), need, true); });
                    return true;
                }
                if (allowed(target)) return false;
                String blocked = (target.getScheme() == null ? "" : target.getScheme() + "://")
                        + (target.getHost() == null ? "" : target.getHost());
                if (power && v == web) {
                    callbacks.post(() -> {
                        if (v == web) finish(null, "电费页面跳转到了无法打开的地址（" + blocked + "）", false);
                    });
                } else if (!school && v == web) {
                    callbacks.post(() -> {
                        if (v == web) finish(null, "已拦截学习通的第三方跳转，请重试", false);
                    });
                }
                return true;
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                generation++;
                readingSchedule = false;
                powerInjected = false;
                if (!school) callbacks.removeCallbacks(poll);
            }
            @Override public void onPageCommitVisible(WebView v, String url) {
                if (!school && v == web && url.equals(v.getUrl())) schedule();
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (v == web && url.equals(v.getUrl())) schedule(50);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
                if (v == web && request.isForMainFrame() && !expired()) {
                    if (directSchoolEntry && retrySchoolPortal()) return;
                    String where = request.getUrl() == null ? "" : String.valueOf(request.getUrl().getHost());
                    // 改道登录会主动中断当前页，WebView 会以"未知错误"（ERR_ABORTED）回调，
                    // 这不是网络故障。
                    if (power && powerLoggingIn && error.getErrorCode() == WebViewClient.ERROR_UNKNOWN) return;
                    // 校园网里 VPN 网关常直接连不上：先尝试校内入口，再报错。
                    if (school && !campusEntry && error.getErrorCode() != WebViewClient.ERROR_UNKNOWN
                            && openSchoolCampusFallback()) return;
                    // 校内入口不可用（例如校外网络）时，回退 VPN 门户一次。
                    if (school && campusEntry && error.getErrorCode() != WebViewClient.ERROR_UNKNOWN
                            && fallbackSchoolPortal()) return;
                    finish(null, power ? "无法连接电费服务（" + where + "，" + networkErrorText(error.getErrorCode()) + "）"
                            : school ? "无法连接学校（" + where + " " + error.getErrorCode() + "），请检查网络后重试"

                            : learningStep + "时" + learningNetworkError(error.getErrorCode()) + "，请重试", false);
                }
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest request, WebResourceResponse response) {
                if (v == web && request.isForMainFrame() && !expired()) {
                    int status = response.getStatusCode();
                    if (school && status == 403 && "vpn.nynu.edu.cn".equals(request.getUrl().getHost())
                            && !schoolAuthenticated && submitted == 0
                            && openSchoolCampusFallback()) return;
                    if (school && campusEntry && (status == 401 || status == 403)
                            && !schoolAuthenticated && submitted == 0 && fallbackSchoolPortal()) return;
                    if (directSchoolEntry && retrySchoolPortal()) return;
                    if (power) {
                        // 自动登录阶段停留的页面与电费无关，不据此判定失败。
                        if (powerLoggingIn) { schedule(); return; }
                        finish(null, status == 403
                                ? "电费页面拒绝了本次访问（HTTP 403），请稍后重试"
                                : "电费页面加载失败（HTTP " + status + "）", false);
                    } else if (!school && status == 401) {
                        callbacks.post(() -> { if (v == web && !restartForLearningAuth())
                            finish(null, "学习通要求重新登录（HTTP 401）", true); });
                    } else {
                        String host = request.getUrl().getHost();
                        String path = request.getUrl().getPath() == null ? "" : request.getUrl().getPath();
                        String where = host + path;
                        // 统一认证在表单提交后可能以 401 返回错误页（密码错误、需要验证码等）。
                        // 这不是页面加载失败：继续读页面，交给 read()/authenticate() 判断提示文案。
                        if (school && status == 401 && submitted != 0 && path.endsWith("/authserver/login")) {
                            debug("authserver login submit returned 401, keep reading page");
                            schedule();
                            return;
                        }
                        // VPN 代理拒绝（401）：校园网里很常见——先回退校内入口，不行再清票据重走门户。
                        if (school && status == 401 && submitted == 0 && "vpn.nynu.edu.cn".equals(host)) {
                            if (openSchoolCampusFallback()) return;
                            if (!proxyRetried) {
                                proxyRetried = true;
                                debug("vpn proxy rejected session (401) -> clear session and retry portal");
                                clearSchoolSession(() -> { if (web != null && !expired()) web.loadUrl(SCHOOL_PORTAL); });
                                return;
                            }
                        }
                        debug("http error " + status + " " + where);
                        finish(null, (school ? "教务页面" : learningStep) + "加载失败（HTTP " + status + " " + where + "）", false);
                    }
                }
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (v == web) {
                    android.util.Log.w("NYNU", detail.didCrash() ? "Sync WebView renderer crashed" : "Sync WebView renderer exited");
                    releaseForRecovery();
                    host.syncRendererGone(AccountSync.this, kind, (power ? "电费" : school ? "教务" : "学习通") + "页面已中断，请重试");
                }
                return true;
            }
        });
        if (school && password.isEmpty() && !canUseSaved) {
            // 没有可用凭据时不要说「正在登录」然后干等 120 秒：直接让用户补一次密码。
            debug("no usable credential -> ask the user to sign in");
            finish(null, "请先在「我的」登录一次校园账号", true);
            return;
        }
        if (power) {
            deadline = SystemClock.elapsedRealtime() + POWER_LIMIT;
            web.loadUrl(POWER_ENTRY);
        } else if (school) {
            deadline = loginStarted + 120_000;
            // 校园网判据：优先看校园 DNS/地址，其次「非 VPN 且校内教务域名可达」。
            // 这里必须阻塞探测（最多 1.5 秒）：非阻塞探测在冷启动或缓存过期时会返回 false，
            // 校园网里也会误走 VPN 门户，而校园网内 VPN 门户恰恰进不去（0.6 重构引入的回归）。
            CampusNet.State networkState = CampusNet.inspect(host);
            boolean reachable = campusReachable(true);
            boolean campus = reachable && (networkState.campus || !networkState.vpn);
            debug("network " + networkState + " campusReachable=" + reachable
                    + " campusEntry=" + campus);
            if (campus) {
                campusEntry = true;
                web.loadUrl(SCHOOL_CAMPUS_ROOT);
                armWatchdog();
                return;
            }
            Runnable enter = () -> { if (!expired()) web.loadUrl(SCHOOL_PORTAL); };
            // 回到 0.5.6 的做法：只有「没存密码」时才复用票据直连教务。
            // 存了密码就必须走一遍门户——青果的 JSESSIONID 是点磁贴那次 CAS 换票建立的，
            // 直连 homes.action 会把过期的那份会话原样带进来（0.5.7 起一直踩这个坑）。
            reusedSession = password.isEmpty() && hasSchoolSession();
            debug("reusedSession=" + reusedSession + " password=" + (password.isEmpty() ? "none" : "saved"));
            if (reusedSession) {
                directSchoolEntry = true;
                web.loadUrl(SCHOOL_ACADEMIC_HOME);
                callbacks.postDelayed(() -> { if (!readingSchedule) retrySchoolPortal(); }, 8000);
            } else if (password.isEmpty()) enter.run();
            else clearSchoolSession(enter);
        } else {
            host.syncStep(learningStep);
            web.loadUrl(LEARNING_COURSES);
        }
        armWatchdog();
    }

    /** VPN 页面明确说过「您在校内，无需登录 VPN」的时刻；探针单独不足以切校内入口。 */
    private static volatile long campusConfirmedAt;
    private static volatile long campusProbeAt;
    private static volatile boolean campusProbeHit;

    /** 校内教务域名只在校园网内可解析/连通，用它判断是否绕开 VPN。 */
    static boolean campusReachable(boolean blocking) {
        long now = SystemClock.elapsedRealtime();
        if (campusProbeAt != 0 && now - campusProbeAt < 60_000) return campusProbeHit;
        if (!blocking) {
            warmCampusProbe();
            // 缓存过期时沿用上次结果，避免「过了一分钟，第一次同步必然误走 VPN」。
            return campusProbeAt != 0 && campusProbeHit;
        }
        boolean hit = false;
        java.net.HttpURLConnection connection = null;
        try {
            // 校内域名探测：短超时（1.5s），命中即认为在校园网内。
            connection = Http.open("GET", SCHOOL_CAMPUS_ROOT, 1500, 1500, null);
            hit = connection.getResponseCode() > 0;
        } catch (Exception ignored) {
        } finally {
            if (connection != null) connection.disconnect();
        }
        campusProbeAt = SystemClock.elapsedRealtime();
        campusProbeHit = hit;
        return hit;
    }

    static void warmCampusProbe() {
        if (campusProbeAt != 0 && SystemClock.elapsedRealtime() - campusProbeAt < 60_000) return;
        new Thread(() -> campusReachable(true), "nynu-campus-probe").start();
    }

    private static String networkErrorText(int errorCode) {
        switch (errorCode) {
            case WebViewClient.ERROR_HOST_LOOKUP: return "域名解析失败";
            case WebViewClient.ERROR_CONNECT: return "连接被拒绝";
            case WebViewClient.ERROR_TIMEOUT: return "连接超时";
            case WebViewClient.ERROR_FAILED_SSL_HANDSHAKE: return "HTTPS 握手失败";
            case WebViewClient.ERROR_UNSUPPORTED_SCHEME: return "不支持的协议";
            case WebViewClient.ERROR_REDIRECT_LOOP: return "重定向循环";
            case WebViewClient.ERROR_IO: return "读写中断";
            case WebViewClient.ERROR_UNKNOWN: return "网络中断";
            default: return "网络错误 " + errorCode;
        }
    }

    private static String learningNetworkError(int errorCode) {
        switch (errorCode) {
            case WebViewClient.ERROR_HOST_LOOKUP: return "无法解析学习通服务地址";
            case WebViewClient.ERROR_TIMEOUT: return "网络响应超时";
            case WebViewClient.ERROR_FAILED_SSL_HANDSHAKE: return "HTTPS 校验失败";
            case WebViewClient.ERROR_REDIRECT_LOOP: return "官方页面重复跳转";
            case WebViewClient.ERROR_UNSUPPORTED_SCHEME: return "遇到无法打开的跳转方式";
            default: return "网络连接失败";
        }
    }

    private static boolean hasSchoolSession() {
        try {
            String cookies = CookieManager.getInstance().getCookie("https://vpn.nynu.edu.cn/");
            return cookies != null && cookies.contains("wengine_vpn_ticketvpn_nynu_edu_cn=");
        } catch (Exception ignored) {
            return false;
        }
    }

    private static final String[] SCHOOL_COOKIES = {
        "wengine_vpn_ticketvpn_nynu_edu_cn=; Domain=vpn.nynu.edu.cn",
        "wengine_vpn_ticketvpn_nynu_edu_cn=", "refresh=", "heartbeat=",
    };

    /** 调试包（applicationInfo 带 FLAG_DEBUGGABLE）才输出同步细节，正式包保持安静。 */
    static volatile boolean debugLogging = false;
    static void debug(String message) {
        if (debugLogging) android.util.Log.d("NYNU-SYNC", message);
    }

    static void clearSchoolSession(Runnable complete) {
        debug("clearSchoolSession start");
        clearSchoolCookie(0, () -> {
            debug("clearSchoolSession done");
            complete.run();
        });
    }

    static void clearCampusSession(Runnable complete) {
        debug("clearCampusSession start");
        CookieManager cookies = CookieManager.getInstance();
        cookies.setCookie(SCHOOL_CAMPUS_ROOT, "JSESSIONID=; Path=/nysfjw; Max-Age=0",
                ignored -> cookies.setCookie(SCHOOL_CAMPUS_ROOT, "JSESSIONID=; Path=/; Max-Age=0",
                        result -> { debug("clearCampusSession done"); complete.run(); }));
    }

    private static void clearSchoolCookie(int index, Runnable complete) {
        if (index == SCHOOL_COOKIES.length) {
            complete.run();
            return;
        }
        CookieManager.getInstance().setCookie("https://vpn.nynu.edu.cn/",
                SCHOOL_COOKIES[index] + "; Path=/; Max-Age=0; Secure",
                ignored -> {
                    debug("cleared cookie #" + index + " " + SCHOOL_COOKIES[index]);
                    clearSchoolCookie(index + 1, complete);
                });
    }
    private void describeLearningStep(String step) {
        if (step.equals(learningStep)) return;
        learningStep = step;
        reportLearningStep();
    }

    private void reportLearningStep() {
        String detail = learningStep;
        if (fullCourseScan && courses != null) {
            detail += " · 成功 " + fullCompleted + " 门 · 已跳过 " + fullSkipped + " 门";
            if (!fullLastIssue.isEmpty()) detail += " · 最近跳过：" + fullLastIssue;
        }
        host.syncStep(detail);
    }

    private void advanceLearningStep(String step) {
        describeLearningStep(step);
        learningStepDeadline = SystemClock.elapsedRealtime() + LEARNING_STEP_LIMIT;
        armWatchdog();
    }

    private long nextDeadline() {
        return learningStepDeadline > 0 ? Math.min(deadline, learningStepDeadline) : deadline;
    }

    private void armWatchdog() {
        callbacks.removeCallbacks(watchdog);
        long due = nextDeadline();
        long remaining = due - SystemClock.elapsedRealtime();
        callbacks.postDelayed(watchdog, due == 0 ? 1000 : Math.max(0, Math.min(1000, remaining)));
    }
    private boolean expired() {
        if (web == null) return true;
        long due = nextDeadline();
        if (due == 0 || SystemClock.elapsedRealtime() < due) return false;
        String issue;
        if (power) issue = powerLoggingIn
                ? "自动登录未完成，请手动登录学校账号后重试" : "电费查询超时，请稍后重试";
        else if (school) issue = "同步超时，请稍后重试";
        else if (isVerifying()) issue = "学习通验证超时，请重新登录";
        else if (readingHomework && due == deadline) issue = "学习通同步已达总时限，停在：" + learningStep;
        else issue = learningStep + "超时，请重试";
        if (!school && !power && fullCourseScan && readingHomework && !isVerifying() && courses != null) {
            if (due == deadline) {
                if (fullCompleted > 0) finishHomework(true, issue);
                else finish(null, issue, false);
                return true;
            }
            if (skipFullCourse(issue)) return true;
        }
        finish(null, issue, false);
        debug("watchdog expired kind=" + kind);
        return true;
    }
    private final Runnable watchdog = new Runnable() {
        public void run() {
            if (!expired()) {
                if (isVerifying()) updateVerificationTitle();
                armWatchdog();
            }
        }
    };
    private boolean reusedSession;
    private boolean sessionRetried;
    private boolean directSchoolEntry;
    private boolean proxyRetried;

    private boolean retrySchoolPortal() {
        if (!directSchoolEntry || web == null || expired()) return false;
        directSchoolEntry = false;
        callbacks.post(() -> { if (web != null && !expired()) web.loadUrl(SCHOOL_PORTAL); });
        return true;
    }
    private boolean openSchoolCampus() {
        if (campusEntry || web == null || expired()) return false;
        campusEntry = true;
        directSchoolEntry = false;
        callbacks.removeCallbacks(poll);
        callbacks.post(() -> { if (web != null && !expired()) web.loadUrl(SCHOOL_CAMPUS_ROOT); });
        return true;
    }

    private boolean campusFallbackTried, portalFallbackTried;

    /** VPN 门户进不去（校园网内常见 401/403/加载失败）时，回退到校内直连入口一次。 */
    private boolean openSchoolCampusFallback() {
        if (campusEntry || campusFallbackTried || web == null || expired()) return false;
        if (!campusReachable(true)) return false;
        campusFallbackTried = true;
        debug("vpn portal unusable -> fallback to campus entry");
        return openSchoolCampus();
    }

    /** 校内入口不可用时回退到 VPN 门户一次（例如校外网络但校内域名恰好可探测）。 */
    private boolean fallbackSchoolPortal() {
        if (portalFallbackTried || web == null || expired()) return false;
        portalFallbackTried = true;
        campusEntry = false;
        directSchoolEntry = false;
        debug("campus entry unusable -> fallback to vpn portal");
        callbacks.post(() -> { if (web != null && !expired()) web.loadUrl(SCHOOL_PORTAL); });
        return true;
    }

    private void readSchoolEntry(Uri uri, int current) {
        if (campusEntry && SCHOOL_CAMPUS_HOST.equals(uri.getHost())) {
            if (!campusLoginOpened && "/nysfjw/cas/login.action".equals(uri.getPath())) {
                openSchoolCampusLogin();
            } else if ("/nysfjw/cas/login.action".equals(uri.getPath())) {
                finish(null, "校内教务未建立会话，请重试", false);
            } else schedule();
            return;
        }
        web.evaluateJavascript("(/您在校内[，,]?\\s*无需登录\\s*VPN|请直接访问校内资源/.test(document.body?.innerText || ''))",
                value -> {
                    if (current != generation || expired()) return;
                    if ("true".equals(value)) campusConfirmedAt = SystemClock.elapsedRealtime();
                    if ("true".equals(value) && submitted == 0 && openSchoolCampus()) return;
                    web.evaluateJavascript(academicEntry, result -> { if (current == generation) schedule(); });
                });
    }

    private void openSchoolCampusLogin() {
        debug("campus CAS login");
        campusLoginOpened = true;
        Uri.Builder login = Uri.parse(SCHOOL_LOGIN).buildUpon().appendQueryParameter("service", SCHOOL_CAMPUS_CAS);
        if (explicitCredentials) login.appendQueryParameter("renew", "true");
        web.loadUrl(login.build().toString());
    }

    private final Runnable poll = this::read;
    private void schedule() {
        // 页面刚打开的前 2.5 秒密集轮询，之后放慢，既快又省电。
        long elapsed = SystemClock.elapsedRealtime() - loginStarted;
        schedule(elapsed < 2500 ? 100 : 400);
    }
    private void schedule(long delay) {
        if (web == null) return;
        callbacks.removeCallbacks(poll);
        callbacks.postDelayed(poll, delay);
    }
    private String lastLoggedUrl = "";

    private void read() {
        if (expired() || web.getUrl() == null) return;
        Uri u = Uri.parse(web.getUrl());
        if (!u.toString().equals(lastLoggedUrl)) {
            lastLoggedUrl = u.toString();
            debug("url host=" + u.getHost());
        }
        if (!allowed(u)) {
            powerLog("blocked " + u);
            finish(null, power ? "官方服务暂不可用（" + u.getScheme() + "://" + u.getHost() + "）" : "官方服务暂不可用", false);
            return;
        }
        int current = generation;
        if (!power && !readingHomework && !schoolAuthenticated) host.syncStage("login");
        String path = u.getPath() == null ? "" : u.getPath();
        if (power) {
            readPowerPage(u, path, current);
        } else if (!school) {
            readLearningPage(u, path, current);
        } else if (path.endsWith("/authserver/login")) {
            // 提交后（尤其是 401 错误页）URL 会丢掉 service 查询参数，只在初始页做一致性校验。
            if (campusEntry && submitted == 0 && (!"authserver.nynu.edu.cn".equals(u.getHost())
                    || !SCHOOL_CAMPUS_CAS.equals(u.getQueryParameter("service")))) {
                finish(null, "校内教务的统一认证入口发生变化，请重试", false);
                return;
            }
            if (retrySchoolPortal()) return;
            if (explicitCredentials && !schoolRenewRequested && submitted == 0 &&
                    !"true".equals(u.getQueryParameter("renew"))) {
                schoolRenewRequested = true;
                web.loadUrl(u.buildUpon().appendQueryParameter("renew", "true").build().toString());
                return;
            }
            if (reusedSession && !sessionRetried && canUseSaved) {
                // The reused ticket was stale: drop it once and go through the portal again.
                sessionRetried = true;
                clearSchoolSession(() -> { if (web != null && !expired()) web.loadUrl(SCHOOL_PORTAL); });
                return;
            }
            authenticate(current);
        } else if (path.endsWith("/nysfjw/cas/login.action") && !campusEntry) {
            debug("academic cas login page (session expired)");
            // 青果自己的 CAS 登录页：VPN 票据还有效、但青果会话（JSESSIONID）过期时会落到这里。
            // 清一次票据重走门户，让磁贴那次 CAS 换票重新 set JSESSIONID。
            if (reusedSession && !sessionRetried && canUseSaved) {
                sessionRetried = true;
                clearSchoolSession(() -> { if (web != null && !expired()) web.loadUrl(SCHOOL_PORTAL); });
                return;
            }
            finish(null, "教务会话已过期，请在「我的」重新登录校园账号", true);
        } else if (path.endsWith("/nysfjw/frame/homes.action")) {
            if (campusEntry && explicitCredentials && !campusLoginOpened) {
                openSchoolCampusLogin();
                return;
            }
            directSchoolEntry = false;
            if (!readingSchedule) {
                host.syncStage("open");
                readingSchedule = true;
                String args = JSONObject.quote(requestedAccount);
                String academic = "(" + academicReader + ")";
                String identityKind = kind.equals("account") || sessionOnly ? "identity" : "identity-basic";
                String load = sessionOnly ? "{...identity,session:true}"
                        : classroomQuery != null ? academic + "('classroom'," + classroomQuery + "," + args + ")"
                        : grades || curriculum ? academic + "(" + JSONObject.quote(kind) + ",null," + args + ")"
                        : reader + ".then(async schedule=>{if(schedule.error)return schedule;"
                        + "const data=await " + academic + "('account',schedule," + args + ");"
                        + "return data.error?data:{...schedule,...data};})";
                String identityCall = academic + "(" + JSONObject.quote(identityKind) + ",null," + args + ")";
                String debugPrelude = debugLogging ? "window.__nynuDebug=true;" : "";
                String serial = debugPrelude + "window.__nynuData=null;window.__nynuIdentity=null;"
                        + identityCall
                        + ".then(identity=>{if(identity.error)return identity;window.__nynuIdentity=identity;return " + load + ";})"
                        + ".then(v=>window.__nynuData=v).catch(()=>window.__nynuData={error:'读取教务数据失败'});void 0";
                // 身份与目标页互不依赖，一起发可以减少一次串行等待。
                String parallel = debugPrelude + "window.__nynuData=null;window.__nynuIdentity=null;"
                        + "Promise.all([" + identityCall + "," + load + "]).then(function(r){"
                        + "var identity=r[0],data=r[1];"
                        + "if(identity&&identity.error){window.__nynuData=identity;return;}"
                        + "window.__nynuIdentity=identity;window.__nynuData=data;"
                        + "}).catch(function(){window.__nynuData={error:'读取教务数据失败'}});void 0";
                web.evaluateJavascript(grades || curriculum ? parallel : serial,
                        v -> { if(current==generation)schedule(); });
            } else web.evaluateJavascript("({identity:window.__nynuIdentity,result:window.__nynuData})", value -> {
                if (current != generation || expired()) return;
                if ("null".equals(value)) {schedule();return;}
                try {
                    JSONObject state = new JSONObject(value);
                    JSONObject identity = state.optJSONObject("identity");
                    if (!schoolAuthenticated && identity != null) {
                        schoolAuthenticated = true;
                        completeCredentialSignIn(identity.optString("schoolAccount"));
                        host.syncAuthenticated(identity);
                        if (!sessionOnly) host.syncStage("read");
                    }
                    JSONObject data = state.optJSONObject("result");
                    if (data == null) {schedule();return;}
                    storeFixture(data);
                    if (sessionOnly ? data.optBoolean("session") : data.has(classroomQuery != null ? "classroom" : curriculum ? "curriculum" : grades ? "grades" : "courses")) finish(data,"",false);
                    else {
                        // 青果会话（JSESSIONID）由「门户磁贴 → CAS 换票」建立，和 VPN 票据是两回事。
                        // reusedSession 的快捷路径直接进教务、跳过了磁贴，所以过期时重走一次门户即可，
                        // 不需要清掉 VPN 票据，更不能因此把保存的密码判成错误。
                        if ("login_required".equals(data.optString("code")) && !sessionRetried) {
                            sessionRetried = true;
                            debug("academic session expired -> back to portal for the tile CAS");
                            reusedSession = false;
                            directSchoolEntry = false;
                            if (web != null && !expired()) web.loadUrl(SCHOOL_PORTAL);
                            return;
                        }
                        finish(null,data.optString("error","读取教务数据失败"),"login_required".equals(data.optString("code")));
                    }
                } catch (Exception e) { finish(null,"教务数据格式异常",false); }
            });
        } else {
            if (retrySchoolPortal()) return;
            host.syncStage("open");
            readSchoolEntry(u, current);
        }
    }
    private void readLearningPage(Uri uri, String path, int current) {
        String pageHost = uri.getHost();
        if (pageHost != null && pageHost.matches("passport\\d*\\.chaoxing\\.com")) {
            if (readingHomework) {
                if (!restartForLearningAuth()) finish(null, "读取作业时，学习通要求重新登录", true);
            } else {
                if (!isVerifying() && submitted == 0) describeLearningStep("等待学习通登录表单");
                web.evaluateJavascript(loginState, value -> inspectLogin(current, value));
            }
            return;
        }
        boolean catalogPage = "/visit/interaction".equals(path) || "/visit/interaction/".equals(path);
        if (!readingHomework && !catalogPage) {
            if (!isVerifying()) describeLearningStep("等待跳转到学习通课程列表");
            schedule();
            return;
        }
        if (!readingHomework && !isVerifying() && learningStepDeadline == 0) {
            describeLearningStep("读取学习通课程列表");
            deadline = SystemClock.elapsedRealtime() + LEARNING_CATALOG_LIMIT;
            learningStepDeadline = deadline;
            armWatchdog();
        }
        web.evaluateJavascript(reader + "(" + previous + ")", value -> {
            if (current != generation || expired()) return;
            if ("null".equals(value)) { schedule(); return; }
            try {
                JSONObject result = new JSONObject(value);
                if (result.optBoolean("login")) {
                    if (!restartForLearningAuth()) finish(null, "学习通要求重新登录", true);
                    return;
                }
                if (!readingHomework && result.has("courses")) {
                    readingHomework = true;
                    completeCredentialSignIn(null);
                    account = password = "";
                    hideVerification();
                    host.syncStage("open");
                    host.syncAuthenticated(null);
                    if (sessionOnly) {
                        finish(new JSONObject().put("session", true), "", false);
                        return;
                    }
                    deadline = SystemClock.elapsedRealtime() + HOMEWORK_LIMIT;
                    learningStepDeadline = 0;
                    armWatchdog();
                }
                String waiting = result.optString("waiting");
                if (courses != null && course != null && ("entry".equals(waiting) || "list".equals(waiting))) {
                    describeLearningStep(courseStep("entry".equals(waiting) ? "等待课程页出现作业入口" : "作业页已打开，等待读取列表"));
                }
                work(result);
            } catch (Exception e) {
                String issue = learningStep + "时无法解析学习通页面";
                if (!skipFullCourse(issue)) finish(null, issue, false);
            }
        });
    }

    private void completeCredentialSignIn(String verifiedAccount) {
        LearningVault vault = school ? host.schoolVault() : host.learningVault();
        debug("credential sign-in school=" + school + " manual=" + manualSaved
                + " explicit=" + explicitCredentials + " submitted=" + rememberedSubmitted);
        if (manualSaved) {
            vault.setAuto(true);
        } else if (explicitCredentials && rememberedSubmitted) {
            if (rememberPassword != null && (!school || rememberAccount.equalsIgnoreCase(verifiedAccount))) {
                rememberResult = vault.save(rememberAccount, rememberPassword);
                if (Boolean.FALSE.equals(rememberResult)) vault.setAuto(false);
                debug("credential save=" + rememberResult);
            } else if (rememberPassword == null) {
                vault.forget();
            }
        }
        rememberAccount = rememberPassword = null;
        CookieManager.getInstance().flush();
    }

    private boolean restartForLearningAuth() {
        if (!canUseSaved || loadedSaved || restartedForAuth || !password.isEmpty() || submitted != 0) return false;
        restartedForAuth = true;
        readingHomework = false;
        courses = null;
        course = null;
        try { workUrlCache().edit().clear().apply(); } catch (Exception ignored) { }
        availableCourses = position = previous = 0;
        skippedNames = new JSONArray();
        courseCatalog = new JSONArray();
        tasks.clear();
        fullCourseTasks.clear();
        fullCheckedIds.clear();
        fullCompleted = fullSkipped = 0;
        fullFirstIssue = fullLastIssue = "";
        learningStepDeadline = 0;
        deadline = SystemClock.elapsedRealtime() + LOGIN_LIMIT;
        describeLearningStep("学习通会话已失效，打开官方登录页");
        open(LEARNING_COURSES);
        armWatchdog();
        return true;
    }

    private boolean loadSaved() {
        LearningVault vault = school ? host.schoolVault() : host.learningVault();
        if (!canUseSaved || loadedSaved || (!manualSaved && (vault.status() & 2) == 0)) return false;
        loadedSaved = true;
        String[] pair = vault.read();
        if (pair == null) return false;
        if (school && !requestedAccount.equalsIgnoreCase(pair[0])) {
            java.util.Arrays.fill(pair, null);
            return false;
        }
        account = pair[0];
        password = pair[1];
        java.util.Arrays.fill(pair, null);
        return true;
    }

    private void inspectLogin(int current, String value) {
        if (current != generation || expired()) return;
        try {
            JSONObject state = "null".equals(value) ? new JSONObject() : new JSONObject(value);
            if (state.optBoolean("verification")) {
                if (loadedSaved && !manualSaved) {
                    finish(null, "学习通需要人工验证，已停止自动重登", true);
                    return;
                }
                if (submitted == 0 && password.isEmpty()) {
                    finish(null, "学习通会话需要重新登录验证", true);
                    return;
                }
                showVerification();
            } else if (!state.optString("error").isEmpty()
                    && (!isVerifying() || !state.optBoolean("verificationError"))) {
                finish(null, state.optString("error"), true);
                return;
            } else if (submitted == 0 && !isVerifying() && state.optBoolean("passwordForm")) {
                if (password.isEmpty() && !loadSaved()) finish(null, "请登录学习通", true);
                else submitCredentials(current);
                return;
            }
            schedule();
        } catch (Exception e) {
            finish(null, "暂时无法读取学习通登录状态", false);
        }
    }

    private void prepareVerificationPanel() {
        verificationPanel = new LinearLayout(host);
        verificationPanel.setOrientation(LinearLayout.VERTICAL);
        verificationBar = new LinearLayout(host);
        verificationBar.setGravity(Gravity.CENTER_VERTICAL);
        verificationBar.setVisibility(View.GONE);
        boolean light = host.getPreferences(MainActivity.MODE_PRIVATE).getBoolean("lightBars", true);
        verificationBar.setBackgroundColor(light ? 0xffe7edf7 : 0xff2b3036);
        TextView title = new TextView(host);
        verificationTitle = title;
        title.setText("完成学习通验证");
        title.setTextSize(18);
        title.setTextColor(light ? 0xff192c41 : Color.WHITE);
        title.setPaddingRelative(Math.round(16 * host.getResources().getDisplayMetrics().density), 0, 0, 0);
        verificationBar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        Button cancel = new Button(host);
        cancel.setText("取消");
        cancel.setOnClickListener(v -> cancelVerification());
        verificationBar.addView(cancel);
        verificationPanel.addView(verificationBar, new LinearLayout.LayoutParams(-1, -2));
        verificationPanel.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        web.getSettings().setUseWideViewPort(true);
        web.getSettings().setLoadWithOverviewMode(true);
        web.getSettings().setBuiltInZoomControls(true);
        web.getSettings().setDisplayZoomControls(false);
        root.addView(verificationPanel, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private void showVerification() {
        if (isVerifying()) return;
        host.syncStage("verify");
        describeLearningStep("等待完成学习通官方验证");
        deadline = loginStarted + VERIFICATION_LIMIT;
        armWatchdog();
        verificationBar.setVisibility(View.VISIBLE);
        updateVerificationTitle();
        verificationPanel.bringToFront();
        host.showLearningVerification(true);
        web.setAlpha(1);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        web.setFocusableInTouchMode(true);
    }

    private void updateVerificationTitle() {
        long elapsed = (SystemClock.elapsedRealtime() - loginStarted) / 1000;
        verificationTitle.setText("完成学习通验证 · 已用 " + elapsed + " 秒");
    }

    private void hideVerification() {
        if (!isVerifying()) return;
        InputMethodManager keyboard = host.getSystemService(InputMethodManager.class);
        if (keyboard != null) keyboard.hideSoftInputFromWindow(web.getWindowToken(), 0);
        verificationBar.setVisibility(View.GONE);
        web.setAlpha(0);
        web.setFocusable(false);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        host.showLearningVerification(false);
    }

    private boolean isVerifying() {
        return verificationBar != null && verificationBar.getVisibility() == View.VISIBLE;
    }

    boolean cancelVerification() {
        if (!isVerifying()) return false;
        finish(null, "已取消学习通验证", true);
        return true;
    }
    /** 调试包：把读者回传的原始页面落到 files/fixtures/，供 tests/fixtures 抓样本。 */
    private void storeFixture(JSONObject data) {
        if (!debugLogging || data == null || !data.has("fixture")) return;
        String blob = data.optString("fixture", "");
        data.remove("fixture");
        int cut = blob.indexOf('\n');
        String name = cut > 0 ? blob.substring(0, cut) : kind;
        String html = cut > 0 ? blob.substring(cut + 1) : blob;
        if (!name.matches("[a-z0-9-]{1,20}") || html.length() < 200) return;
        try {
            java.io.File dir = new java.io.File(host.getFilesDir(), "fixtures");
            if (!dir.exists() && !dir.mkdirs()) return;
            try (java.io.Writer out = new java.io.OutputStreamWriter(
                    new java.io.FileOutputStream(new java.io.File(dir, name + ".html")),
                    StandardCharsets.UTF_8)) {
                out.write(html);
            }
            debug("fixture saved " + name + " " + html.length() + "B");
        } catch (Exception error) {
            debug("fixture failed " + error.getMessage());
        }
    }

    private void authenticate(int current) {
        debug("authenticate submitted=" + submitted + " reused=" + reusedSession);
        if (submitted != 0) {
            if (SystemClock.elapsedRealtime()-submitted < 6500) schedule();
            else web.evaluateJavascript("(" + submit + ")({kind:'account',checkRejection:true})", result -> {
                if (current != generation || expired()) return;
                if (!"true".equals(result)) {
                    finish(null, "校园认证未完成，请稍后重试或检查官方验证要求", false);
                    return;
                }
                // 手动输入失败时，保留之前登录账号的凭据。
                if (loadedSaved || manualSaved) host.clearSchoolPassword();
                finish(null, "校园账号或密码有误，请重新输入", true);
            });
            return;
        }
        if (password.isEmpty() && !loadSaved()) { finish(null,"请登录账号",true); return; }
        submitCredentials(current);
    }

    private void submitCredentials(int current) {
        if (submitting) return;
        if (!school) describeLearningStep("提交学习通登录表单");
        submitting = true;
        try {
            JSONObject args = new JSONObject().put("kind",school ? "account" : "chaoxing")
                    .put("account",account).put("password",password).put("fromVault",loadedSaved);
            web.evaluateJavascript("(" + submit + ")(" + args + ")", value -> {
                debug("accountForm submitted=" + "true".equals(value));
                if (expired()) return;
                submitting = false;
                if ("true".equals(value)) {
                    if (rememberPassword != null) rememberedSubmitted = true;
                    submitted = SystemClock.elapsedRealtime();
                    account = password = "";
                    if (!school) describeLearningStep("等待学习通确认登录");
                }
                if (!"true".equals(value) && loadedSaved) {
                    finish(null, "官方登录页需要手动确认，已停止自动续登", true);
                    return;
                }
                if (generation == current) schedule();
            });
        } catch (Exception e) { finish(null,"无法连接认证服务",false); }
    }
    private void open(String url) {
        if (!allowed(Uri.parse(url))) { finish(null,"学习通链接无效",false); return; }
        callbacks.removeCallbacks(poll);
        generation++;
        web.loadUrl(url);
    }
    private String courseStep(String detail) {
        return "第 " + position + "/" + courses.length() + " 门课"
                + (courses.length() < availableCourses ? "（筛自 " + availableCourses + " 门）" : "")
                + "：" + detail;
    }

    private void work(JSONObject result) throws Exception {
        if (result.has("error")) {
            if (course != null) invalidateWorkUrl(courseId(course));
            String issue = result.getString("error");
            if (!skipFullCourse(issue)) finish(null, issue, false);
            return;
        }
        if (result.has("open")) {
            String target = result.getString("open");
            if (courses != null && course != null && officialWorkUrl(target)) {
                cacheWorkUrl(courseId(course), target);
            }
            String nextStep = courses == null ? "打开学习通课程列表" : courseStep("加载作业列表");
            // Repeated redirects must not keep extending the same step.
            if (!nextStep.equals(learningStep)) advanceLearningStep(nextStep);
            open(target);
            return;
        }
        if (courses == null && result.has("courses")) {
            host.syncStage("read");
            JSONArray listed = result.getJSONArray("courses");
            if (catalogOnly || chosenCourses != null) courseCatalog = buildCourseCatalog(listed);
            if (catalogOnly) {
                finish(new JSONObject().put("courseCatalog",courseCatalog),"",false);
                return;
            }
            courses = selectHomeworkCourses(listed);
            if (inboxCourses != null) courses = selectInboxCourses(courses);
        } else if (courses != null && result.has("pending")) {
            JSONArray rows = result.getJSONArray("pending");
            for (int i=0;i<rows.length();i++) {
                JSONObject row = rows.getJSONObject(i);
                String key = course.getString("url") + "\n" + row.getString("key");
                row.remove("key");
                row.put("course",course.getString("name")).put("starts",course.optString("starts"));
                String courseId = courseId(course);
                row.put("courseId",courseId);
                if (chosenCourses != null && chosenCourses.contains(courseId)) row.put("manuallySelected",true);
                (fullCourseScan ? fullCourseTasks : tasks).put(key,row);
            }
            if (result.optBoolean("more")) {
                previous = result.getInt("index");
                advanceLearningStep(courseStep("加载作业第 " + (previous + 1) + " 页"));
                int current = generation;
                web.evaluateJavascript("(()=>{const next=document.querySelector('#page .xl-nextPage:not(.xl-disabled)');"
                        + "if(!next)return false;next.click();return true;})()", v -> {
                    if (current != generation || expired()) return;
                    if ("false".equals(v)) {
                        String issue = learningStep + "时未找到下一页按钮";
                        if (!skipFullCourse(issue)) finish(null, issue, false);
                    } else schedule();
                });
                return;
            }
            if (fullCourseScan) {
                tasks.putAll(fullCourseTasks);
                fullCourseTasks.clear();
                String id = courseId(course);
                if (validCourseId(id)) fullCheckedIds.add(id);
                fullCompleted++;
            }
        } else {
            schedule();
            return;
        }
        nextHomeworkCourse();
    }

    private boolean skipFullCourse(String issue) {
        if (!fullCourseScan || !readingHomework || courses == null || course == null) return false;
        if (fullFirstIssue.isEmpty()) fullFirstIssue = issue;
        fullLastIssue = issue;
        fullSkipped++;
        fullCourseTasks.clear();
        nextHomeworkCourse();
        return true;
    }

    private void nextHomeworkCourse() {
        if (position >= courses.length()) {
            if (fullCourseScan) {
                learningStep = "全量查找结束";
                reportLearningStep();
            }
            if (fullCourseScan && fullCompleted == 0 && !fullFirstIssue.isEmpty()) {
                finish(null, "未能读取任何课程：" + fullFirstIssue, false);
            } else finishHomework(fullCourseScan && fullCompleted < courses.length(), fullFirstIssue);
            return;
        }
        course = courses.optJSONObject(position++);
        previous = 0;
        String cached = cachedWorkUrl(courseId(course));
        advanceLearningStep(courseStep(cached.isEmpty() ? "打开课程作业入口" : "打开缓存的作业列表"));
        open(cached.isEmpty() ? course.optString("url") : cached);
    }

    private void finishHomework(boolean incomplete, String partialIssue) {
        try {
            JSONArray checkedIds = new JSONArray();
            if (fullCourseScan) {
                for (String id : fullCheckedIds) checkedIds.put(id);
            } else {
                for (int i = 0; i < courses.length(); i++) {
                    String id = courseId(courses.getJSONObject(i));
                    if (validCourseId(id)) checkedIds.put(id);
                }
            }
            finish(new JSONObject().put("items",new JSONArray(tasks.values()))
                    .put("synced",System.currentTimeMillis()).put("scanned",fullCourseScan ? fullCompleted : courses.length())
                    .put("total",availableCourses).put("skippedNames",skippedNames)
                    .put("checkedCourseIds",checkedIds)
                    .put("inboxTargeted",inboxCourses != null)
                    .put("manualSelection",chosenCourses != null && !fullCourseScan)
                    .put("fullSkipped",fullSkipped)
                    .put("partialFullScan",incomplete)
                    .put("partialIssue",incomplete ? partialIssue : "")
                    .put("courseCatalog",chosenCourses != null ? courseCatalog : null),"",false);
        } catch (Exception e) {
            finish(null,"无法保存作业同步结果，已保留上次数据",false);
        }
    }
    private static boolean validCourseId(String value) {
        return value.matches("[0-9]{1,20}:[0-9]{1,20}(?::[0-9]{1,20})?");
    }

    private static boolean officialWorkUrl(String value) {
        try {
            Uri uri = Uri.parse(value);
            String host = uri.getHost();
            String path = uri.getPath();
            return "https".equals(uri.getScheme()) && host != null && host.endsWith(".chaoxing.com")
                    && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443)
                    && path != null && path.contains("/work/list");
        } catch (Exception e) {
            return false;
        }
    }

    private android.content.SharedPreferences workUrlCache() {
        return host.getSharedPreferences("learning-work-cache", 0);
    }

    private String cachedWorkUrl(String id) {
        if (id == null || id.isEmpty()) return "";
        try {
            String raw = workUrlCache().getString("work:" + id, "");
            if (raw == null || raw.isEmpty()) return "";
            JSONObject entry = new JSONObject(raw);
            if (System.currentTimeMillis() - entry.optLong("ts", 0) > WORK_URL_TTL) {
                workUrlCache().edit().remove("work:" + id).apply();
                return "";
            }
            String url = entry.optString("url", "");
            return officialWorkUrl(url) ? url : "";
        } catch (Exception e) {
            return "";
        }
    }

    private void cacheWorkUrl(String id, String url) {
        if (id == null || id.isEmpty() || !officialWorkUrl(url)) return;
        try {
            workUrlCache().edit().putString("work:" + id,
                    new JSONObject().put("url", url).put("ts", System.currentTimeMillis()).toString()).apply();
        } catch (Exception ignored) { }
    }

    private void invalidateWorkUrl(String id) {
        if (id == null || id.isEmpty()) return;
        try { workUrlCache().edit().remove("work:" + id).apply(); } catch (Exception ignored) { }
    }

    private static String courseId(JSONObject entry) {
        Uri url = Uri.parse(entry.optString("url"));
        if (!url.isHierarchical()) return "";
        String course = "", clazz = "", cpi = "";
        for (String key : url.getQueryParameterNames()) {
            String value = url.getQueryParameter(key);
            if (value == null || !value.matches("[0-9]{1,20}")) continue;
            if ("courseid".equalsIgnoreCase(key)) course = value;
            else if ("clazzid".equalsIgnoreCase(key) || "classid".equalsIgnoreCase(key)) clazz = value;
            else if ("cpi".equalsIgnoreCase(key)) cpi = value;
        }
        return course.isEmpty() || clazz.isEmpty() ? "" : course + ":" + clazz + (cpi.isEmpty() ? "" : ":" + cpi);
    }

    private JSONArray buildCourseCatalog(JSONArray list) throws Exception {
        if (list.length() > 512) throw new IllegalArgumentException("Too many courses");
        JSONArray out = new JSONArray();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            String id = courseId(item), name = item.getString("name");
            if (!id.isEmpty() && !seen.add(id)) continue;
            String starts = item.optString("starts");
            out.put(new JSONObject().put("id",id).put("name",name).put("starts",starts)
                    .put("suggested",homeworkScope != null && homeworkScope.matches(name,starts)));
        }
        return out;
    }

    private static String normalizeCourseName(String name) {
        return java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFKC)
                .replaceAll("[\\\\s\\\\p{Z}]+", "");
    }

    private JSONArray selectInboxCourses(JSONArray candidates) throws Exception {
        java.util.Map<String, JSONObject> byName = new java.util.LinkedHashMap<>();
        Set<String> ambiguous = new HashSet<>();
        for (int i = 0; i < candidates.length(); i++) {
            JSONObject entry = candidates.getJSONObject(i);
            String name = normalizeCourseName(entry.optString("name"));
            if (!inboxCourses.contains(name) || !validCourseId(courseId(entry))) continue;
            JSONObject previous = byName.putIfAbsent(name, entry);
            if (previous != null && !courseId(previous).equals(courseId(entry))) ambiguous.add(name);
        }
        JSONArray matches = new JSONArray();
        for (java.util.Map.Entry<String, JSONObject> item : byName.entrySet()) {
            if (!ambiguous.contains(item.getKey())) matches.put(item.getValue());
        }
        return matches;
    }

    private JSONArray selectHomeworkCourses(JSONArray list) throws Exception {
        availableCourses = list.length();
        if (fullCourseScan) {
            // Full scans keep every course, but spend the time budget on this term first.
            JSONArray ordered = new JSONArray();
            ArrayList<JSONObject> first = new ArrayList<>(), currentTerm = new ArrayList<>(), other = new ArrayList<>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                if (chosenCourses != null && chosenCourses.contains(courseId(item))) first.add(item);
                else if (homeworkScope != null && homeworkScope.matches(item.optString("name"), item.optString("starts"))) currentTerm.add(item);
                else other.add(item);
            }
            for (JSONObject item : first) ordered.put(item);
            for (JSONObject item : currentTerm) ordered.put(item);
            for (JSONObject item : other) ordered.put(item);
            return ordered;
        }
        if (chosenCourses != null) {
            JSONArray selected = new JSONArray();
            Set<String> seen = new HashSet<>();
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                String id = courseId(item);
                if (chosenCourses.contains(id) && seen.add(id)) selected.put(item);
            }
            return selected; // a confirmed empty selection requests no assignments
        }
        if (homeworkScope == null) return list;
        JSONArray selected = new JSONArray();
        Set<String> selectedNames = new HashSet<>();
        Set<String> others = new java.util.LinkedHashSet<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject entry = list.getJSONObject(i);
            String name = entry.getString("name");
            if (homeworkScope.matches(name, entry.optString("starts"))) {
                selected.put(entry);
                selectedNames.add(name);
            } else others.add(name);
        }
        if (selected.length() == 0) return list;
        others.removeAll(selectedNames);
        skippedNames = new JSONArray(others);
        return selected;
    }

    /**
     * The power site only renders once CAS has already signed in, so reaching the
     * sign-in page here means the caller has no usable school session.
     */
    private void readPowerPage(Uri u, String path, int current) {
        String full = u.toString();
        if (!full.equals(powerLastUrl)) {
            powerLastUrl = full;
            powerLog("page " + u.getHost() + path);
        }
        String site = u.getHost();
        if ("authserver.nynu.edu.cn".equals(site)) {
            if (maintainPowerLogin(current)) return;
            String need = "请先在「我的」登录学校账号并勾选记住密码，电费才能自动查询";
            finish(issueJson("login_required", need), need, true);
            return;
        }
        if (!"dk.nynu.edu.cn".equals(site) || !path.endsWith("/member/power")) {
            schedule();
            return;
        }
        if (!powerInjected) {
            powerInjected = true;
            web.evaluateJavascript("window.__nynuPower=null;(" + powerReader + ")(" + powerParams + ")"
                    + ".then(function(v){window.__nynuPower=v})"
                    + ".catch(function(){window.__nynuPower={code:'upstream',error:'读取电费失败'}});void 0",
                    value -> { if (current == generation) schedule(); });
            return;
        }
        web.evaluateJavascript("window.__nynuPower", value -> {
            if (current != generation || expired()) return;
            if (value == null || "null".equals(value) || "undefined".equals(value)) { schedule(); return; }
            try {
                JSONObject data = new JSONObject(value);
                String code = data.optString("code");
                if (code.isEmpty()) finish(data, "", false);
                else if (!"login_required".equals(code) || !beginPowerLogin())
                    finish(data, data.optString("error", "读取电费失败"), "login_required".equals(code));
            } catch (Exception error) {
                finish(null, "电费数据格式异常", false);
            }
        });
    }

    private static JSONObject issueJson(String code, String message) {
        try { return new JSONObject().put("code", code).put("error", message); }
        catch (Exception ignored) { return null; }
    }

    private static boolean hasSchoolTicket() { return schoolTicket() != null; }

    private static String schoolTicket() {
        CookieManager cookies = CookieManager.getInstance();
        // CASTGC 的 Path 是 /authserver，用站点根路径查不到它。
        for (String url : new String[]{"https://authserver.nynu.edu.cn/authserver/",
                "https://authserver.nynu.edu.cn/"}) {
            String value = cookies.getCookie(url);
            if (value == null) continue;
            for (String cookie : value.split(";")) {
                String entry = cookie.trim();
                if (entry.startsWith("CASTGC=") && entry.length() > 7) return entry;
            }
        }
        return null;
    }

    /**
     * The power site rejects anything that is not WeChat, but the sign-in page only
     * renders the password form for an ordinary browser. Saved credentials are
     * therefore used with the desktop agent first, then the WeChat agent is
     * restored once the CAS ticket exists.
     */
    private boolean maintainPowerLogin(int current) {
        if (!powerLoggingIn) {
            // 正常回跳途中会短暂经过认证页，已有票据时等它自己完成即可。
            if (hasSchoolTicket()) { schedule(); return true; }
            return beginPowerLogin();
        }
        if (submitted != 0 && newPowerTicket()) {
            goToPowerPage();
            return true;
        }
        if (submitted == 0) {
            submitPowerCredentials(current);
            return true;
        }
        schedule();
        return true;
    }

    private boolean newPowerTicket() {
        String ticket = schoolTicket();
        return ticket != null && !ticket.equals(originalPowerTicket);
    }

    /** 票据到手后立刻切回微信 UA 回电费页，不跟随认证服务器的后续跳转。 */
    private void goToPowerPage() {
        if (!powerLoggingIn) return;
        powerLoggingIn = false;
        originalPowerTicket = null;
        submitted = 0;
        powerSubmitTries = 0;
        powerLog("ticket ready → back to power page");
        web.getSettings().setUserAgentString(POWER_UA);
        final WebView loading = web;
        callbacks.post(() -> { if (web == loading) loading.loadUrl(POWER_ENTRY); });
    }

    /** 用本地保存的学校凭据换一张 CAS 票据；返回 false 表示没有可用凭据。 */
    private boolean beginPowerLogin() {
        if (powerLoggingIn) return true;
        if (powerAuthTried) return false;
        powerAuthTried = true;
        if ((host.schoolVault().status() & 2) == 0) return false;
        String[] pair = host.schoolVault().read();
        if (pair == null) return false;
        if (!requestedAccount.equalsIgnoreCase(pair[0])) {
            java.util.Arrays.fill(pair, null);
            return false;
        }
        account = pair[0];
        password = pair[1];
        java.util.Arrays.fill(pair, null);
        if (account.isEmpty() || password.isEmpty()) return false;
        powerLoggingIn = true;
        originalPowerTicket = schoolTicket();
        deadline = SystemClock.elapsedRealtime() + POWER_LOGIN_LIMIT;
        armWatchdog();
        web.getSettings().setUserAgentString(DESKTOP_UA);
        // 不要在导航回调里直接再次 loadUrl，放到下一轮消息里更稳。
        final WebView loading = web;
        callbacks.post(() -> { if (web == loading) loading.loadUrl(SCHOOL_LOGIN + "?renew=true"); });
        return true;
    }

    private void submitPowerCredentials(int current) {
        if (submitting) return;
        if (++powerSubmitTries > 12) {
            finish(null, "自动登录未完成，请手动登录学校账号后重试", true);
            return;
        }
        try {
            JSONObject args = new JSONObject().put("kind", "account")
                    .put("account", account).put("password", password).put("fromVault", true);
            submitting = true;
            web.evaluateJavascript("(" + submit + ")(" + args + ")", value -> {
                debug("accountForm submitted=" + "true".equals(value));
                submitting = false;
                if (expired()) return;
                if ("true".equals(value)) {
                    submitted = SystemClock.elapsedRealtime();
                    account = password = "";
                }
                if (current == generation) schedule();
            });
        } catch (Exception error) {
            finish(null, "无法连接认证服务", false);
        }
    }

    private void finish(JSONObject data, String issue, boolean auth) {
        if (web == null) return;
        debug("finish " + (issue == null || issue.isEmpty() ? "ok" : issue) + " auth=" + auth
                + " bytes=" + (data == null ? 0 : data.toString().length()));
        powerLog("finish " + (issue == null || issue.isEmpty() ? "ok" : issue));
        if (data != null && rememberResult != null) {
            try { data.put("remembered", rememberResult); } catch (Exception ignored) {}
        }
        // 只有真提交过密码、还是失败时，才认为保存的密码不可用。会话过期（没提交过）不该关自动登录。
        if (!school && data == null && loadedSaved && auth && submitted > 0 && !readingHomework) {
            host.learningVault().setAuto(false);
        }
        if (data != null && data.toString().getBytes(StandardCharsets.UTF_8).length > 200000) {
            issue = "返回的数据过大"; data = null;
        }
        if (data != null || power || (!school && readingHomework && !auth)) CookieManager.getInstance().flush();
        close();
        if (power) host.powerComplete(powerRequestId, data, issue);
        else host.syncComplete(data,issue,auth);
    }
    String kind() { return kind; }
    void close() { disposeWebView(true); }
    void releaseForRecovery() { disposeWebView(false); }
    private void disposeWebView(boolean live) {
        account = password = "";
        rememberAccount = rememberPassword = null;
        if (web != null) {
            if (live) hideVerification();
            else if (isVerifying()) host.showLearningVerification(false);
            if (verificationPanel != null) {
                verificationPanel.removeView(web);
                root.removeView(verificationPanel);
                verificationPanel = verificationBar = null;
                verificationTitle = null;
            }
        }
        // 代际号自增、清掉延迟回调、移除并销毁 WebView 都在基类里，这里只做自己的收尾。
        super.close();
    }
}
