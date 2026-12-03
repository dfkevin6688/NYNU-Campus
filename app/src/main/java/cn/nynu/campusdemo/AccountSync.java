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
final class AccountSync {
    private static final long LOGIN_LIMIT = 30_000;
    private static final long VERIFICATION_LIMIT = 120_000;
    private static final long HOMEWORK_LIMIT = 180_000;
    private static final long LEARNING_STEP_LIMIT = 18_000;
    private static final String LEARNING_HOME = "https://i.chaoxing.com/base";
    private final MainActivity host;
    private final FrameLayout root;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final LinkedHashMap<String, JSONObject> tasks = new LinkedHashMap<>();
    private final boolean school, grades, sessionOnly;
    private final String kind;
    private final String reader, submit, academicEntry, academicReader, loginState;
    private final String requestedAccount;
    private String account, password;
    private String rememberAccount, rememberPassword;
    private final boolean manualSaved, canUseSaved;
    private boolean loadedSaved, restartedForAuth;
    private boolean rememberedSubmitted;
    private Boolean rememberResult;
    private WebView web;
    private final HomeworkCourseScope homeworkScope;
    private boolean catalogOnly, fullCourseScan;
    private Set<String> chosenCourses;
    private JSONArray courseCatalog = new JSONArray();
    private JSONArray courses;
    private JSONArray skippedNames = new JSONArray();
    private int availableCourses;
    private JSONObject course;
    private int generation, position, previous;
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
        this.host = host;
        this.root = root;
        this.kind = kind;
        this.school = !kind.equals("chaoxing") && !kind.equals("learning-cookie");
        this.grades = kind.equals("grades");
        this.sessionOnly = kind.endsWith("-cookie");
        this.requestedAccount = school ? account : "";
        this.account = account;
        this.password = password;
        this.manualSaved = kind.equals("chaoxing") && manualSaved;
        this.canUseSaved = password.isEmpty() && (school
                ? !requestedAccount.isEmpty() && (host.schoolVault().status() & 2) != 0
                : this.manualSaved || (host.learningVault().status() & 2) != 0);
        if ((kind.equals("chaoxing") || kind.equals("account")) && !manualSaved && !account.isEmpty() && !password.isEmpty()) {
            LearningVault vault = school ? host.schoolVault() : host.learningVault();
            // An explicit sign-in might change accounts; don't reuse the old credentials.
            boolean cleared = vault.forget();
            if (remember) {
                rememberResult = false;
                if (cleared && vault.enableRemember()) {
                    rememberAccount = account;
                    rememberPassword = password;
                }
            }
        }
        this.loginStarted = loginStarted;
        this.homeworkScope = kind.equals("chaoxing") ? parseHomeworkOptions(scope) : null;
        submit = asset("account-submit.js");
        academicEntry = school ? asset("academic-entry.js") : "";
        academicReader = school ? asset("academic-reader.js") : "";
        loginState = school ? "" : asset("chaoxing-login-state.js");
        reader = school ? "(async()=>{" + asset("calendar.js") + "\nreturn " + asset("portal-reader.js") + "})()"
                        : asset("chaoxing-reader.js");
    }
    private HomeworkCourseScope parseHomeworkOptions(String scope) {
        if (scope == null || scope.length() > 48000) return null;
        try {
            JSONObject input = new JSONObject(scope);
            catalogOnly = input.optBoolean("catalog");
            fullCourseScan = input.optBoolean("full");
            JSONArray choices = input.optJSONArray("selected");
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
            return filter.hasNames() || catalogOnly ? filter : null;
        } catch (Exception | LinkageError e) { return null; }
    }

    private String asset(String name) throws Exception {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(host.getAssets().open(name), StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            String line;
            while ((line = in.readLine()) != null) text.append(line).append('\n');
            return text.toString();
        }
    }
    private boolean allowed(Uri u) {
        String h = u.getHost();

        return "https".equals(u.getScheme()) && h != null && u.getUserInfo() == null &&
                (u.getPort() == -1 || u.getPort() == 443) && (school ?
                h.equals("vpn.nynu.edu.cn") || h.equals("authserver.nynu.edu.cn") : h.endsWith(".chaoxing.com"));
    }
    void start() {
        web = new WebView(host);
        web.setAlpha(0);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setFocusable(false);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setJavaScriptCanOpenWindowsAutomatically(school);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setSaveFormData(false);
        web.getSettings().setSavePassword(false);
        web.getSettings().setUserAgentString("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
        if (school) root.addView(web, 0, new FrameLayout.LayoutParams(-1,-1));
        else {
            prepareVerificationPanel();
            deadline = loginStarted + LOGIN_LIMIT;
        }
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame() || allowed(r.getUrl())) return false;
                if (!school && v == web) {
                    handler.post(() -> {
                        
                        if (v == web) finish(null, learningStep + "时，官方页面跳转到了学习通站点之外。请重试。", false);
                    });
                }
                return true;
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                generation++;
                readingSchedule = false;
                if (!school) handler.removeCallbacks(poll);
            }
            @Override public void onPageCommitVisible(WebView v, String url) {
                if (!school && v == web && url.equals(v.getUrl())) schedule();
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (v == web && url.equals(v.getUrl())) schedule(50);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
                if (v == web && request.isForMainFrame() && !expired()) {
                    finish(null, school ? "无法连接学校，请检查网络后重试"

                            : learningStep + "时" + learningNetworkError(error.getErrorCode()) + "，请重试", false);
                }
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest request, WebResourceResponse response) {
                if (v == web && request.isForMainFrame() && !expired()) {
                    int status = response.getStatusCode();
                    if (!school && status == 401) {
                        handler.post(() -> { if (v == web && !restartForLearningAuth())
                            finish(null, "学习通要求重新登录（HTTP 401）", true); });
                    } else {
                        finish(null, (school ? "教务页面" : learningStep) + "加载失败（HTTP " + status + "）", false);
                    }
                }
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (v == web) {
                    android.util.Log.w("NYNU", detail.didCrash() ? "Sync WebView renderer crashed" : "Sync WebView renderer exited");
                    releaseForRecovery();
                    host.syncRendererGone(AccountSync.this, kind, (school ? "教务" : "学习通") + "页面已中断，请重试");
                }
                return true;
            }
        });
        if (school) {
            deadline = loginStarted + 120_000;
            Runnable enter = () -> { if (!expired()) web.loadUrl("https://vpn.nynu.edu.cn/"); };
            if (password.isEmpty()) enter.run();
            else clearSchoolSession(enter);
        } else {
            host.syncStep(learningStep);
            web.loadUrl(LEARNING_HOME);
        }
        armWatchdog();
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

    private static final String[] SCHOOL_COOKIES = {
        "wengine_vpn_ticketvpn_nynu_edu_cn=; Domain=vpn.nynu.edu.cn",
        "wengine_vpn_ticketvpn_nynu_edu_cn=", "refresh=", "heartbeat=",
    };

    static void clearSchoolSession(Runnable complete) {
        clearSchoolCookie(0, complete);
    }

    private static void clearSchoolCookie(int index, Runnable complete) {
        if (index == SCHOOL_COOKIES.length) {
            complete.run();
            return;
        }
        CookieManager.getInstance().setCookie("https://vpn.nynu.edu.cn/",
                SCHOOL_COOKIES[index] + "; Path=/; Max-Age=0; Secure",
                ignored -> clearSchoolCookie(index + 1, complete));
    }
    private void describeLearningStep(String step) {
        if (step.equals(learningStep)) return;
        learningStep = step;
        host.syncStep(step);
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
        handler.removeCallbacks(watchdog);
        long due = nextDeadline();
        long remaining = due - SystemClock.elapsedRealtime();
        handler.postDelayed(watchdog, due == 0 ? 1000 : Math.max(0, Math.min(1000, remaining)));
    }
    private boolean expired() {
        if (web == null) return true;
        long due = nextDeadline();
        if (due == 0 || SystemClock.elapsedRealtime() < due) return false;
        String issue;
        if (school) issue = "同步超时，请稍后重试";
        else if (isVerifying()) issue = "学习通验证超时，请重新登录";
        else if (readingHomework && due == deadline) issue = "学习通同步已达总时限，停在：" + learningStep;
        else issue = learningStep + "超时，请重试";
        finish(null, issue, false);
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
    private final Runnable poll = this::read;
    private void schedule() {
        schedule(300);
    }
    private void schedule(long delay) {
        if (web == null) return;
        handler.removeCallbacks(poll);
        handler.postDelayed(poll, delay);
    }
    private void read() {
        if (expired() || web.getUrl() == null) return;
        Uri u = Uri.parse(web.getUrl());
        if (!allowed(u)) { finish(null,"官方服务暂不可用",false); return; }
        int current = generation;
        if (!readingHomework && !schoolAuthenticated) host.syncStage("login");
        String path = u.getPath() == null ? "" : u.getPath();
        if (!school) {
            readLearningPage(u, path, current);
        } else if (path.endsWith("/authserver/login")) {
            authenticate(current);
        } else if (school && path.endsWith("/nysfjw/frame/homes.action")) {
            if (!readingSchedule) {
                host.syncStage("open");
                readingSchedule = true;
                String args = JSONObject.quote(requestedAccount);
                String academic = "(" + academicReader + ")";
                String load = sessionOnly ? "{...identity,session:true}"
                        : grades ? academic + "('grades',null," + args + ")"
                        : reader + ".then(async schedule=>{if(schedule.error)return schedule;"
                        + "const data=await " + academic + "('account',schedule," + args + ");"
                        + "return data.error?data:{...schedule,...data};})";
                web.evaluateJavascript("window.__nynuData=null;window.__nynuIdentity=null;"
                        + academic + "('identity',null," + args
                        + ").then(identity=>{if(identity.error)return identity;window.__nynuIdentity=identity;return " + load + ";})"
                        + ".then(v=>window.__nynuData=v).catch(()=>window.__nynuData={error:'读取教务数据失败'});void 0",
                        v -> { if(current==generation)schedule(); });
            } else web.evaluateJavascript("({identity:window.__nynuIdentity,result:window.__nynuData})", value -> {
                if (current != generation || expired()) return;
                if ("null".equals(value)) {schedule();return;}
                try {
                    JSONObject state = new JSONObject(value);
                    JSONObject identity = state.optJSONObject("identity");
                    if (!schoolAuthenticated && identity != null) {
                        schoolAuthenticated = true;
                        if (rememberedSubmitted && rememberPassword != null &&
                                rememberAccount.equals(identity.optString("schoolAccount"))) {
                            rememberResult = host.schoolVault().save(rememberAccount, rememberPassword);
                        }
                        rememberAccount = rememberPassword = null;
                        host.syncAuthenticated(identity);
                        if (!sessionOnly) host.syncStage("read");
                    }
                    JSONObject data = state.optJSONObject("result");
                    if (data == null) {schedule();return;}
                    if (sessionOnly ? data.optBoolean("session") : data.has(grades ? "grades" : "courses")) finish(data,"",false);
                    else finish(null,data.optString("error","读取教务数据失败"),"login_required".equals(data.optString("code")));
                } catch (Exception e) { finish(null,"教务数据格式异常",false); }
            });
        } else {
            host.syncStage("open");
            web.evaluateJavascript(academicEntry, value -> { if(current==generation)schedule(); });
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
        if (!readingHomework && (!"i.chaoxing.com".equals(pageHost) || !path.matches("/base/?"))) {
            if (!isVerifying()) describeLearningStep("等待跳转到学习通个人主页");
            schedule();
            return;
        }
        if (!readingHomework && !isVerifying()) describeLearningStep("读取学习通个人主页");
        web.evaluateJavascript(reader + "(" + previous + ")", value -> {
            if (current != generation || expired()) return;
            if ("null".equals(value)) { schedule(); return; }
            try {
                JSONObject result = new JSONObject(value);
                if (result.optBoolean("login")) {
                    if (!restartForLearningAuth()) finish(null, "学习通要求重新登录", true);
                    return;
                }
                if (!readingHomework && result.has("open")) {
                    readingHomework = true;
                    if (rememberedSubmitted && rememberPassword != null)
                        rememberResult = host.learningVault().save(rememberAccount, rememberPassword);
                    rememberAccount = rememberPassword = null;
                    account = password = "";
                    hideVerification();
                    host.syncStage("open");
                    host.syncAuthenticated(null);
                    if (sessionOnly) {
                        finish(new JSONObject().put("session", true), "", false);
                        return;
                    }
                    deadline = SystemClock.elapsedRealtime() + HOMEWORK_LIMIT;
                    armWatchdog();
                }
                work(result);
            } catch (Exception e) {
                finish(null, learningStep + "时无法解析学习通页面", false);
            }
        });
    }

    private boolean restartForLearningAuth() {
        if (!canUseSaved || loadedSaved || restartedForAuth || !password.isEmpty() || submitted != 0) return false;
        restartedForAuth = true;
        readingHomework = false;
        courses = null;
        course = null;
        availableCourses = position = previous = 0;
        skippedNames = new JSONArray();
        courseCatalog = new JSONArray();
        tasks.clear();
        learningStepDeadline = 0;
        deadline = SystemClock.elapsedRealtime() + LOGIN_LIMIT;
        describeLearningStep("学习通会话已失效，打开官方登录页");
        open(LEARNING_HOME);
        armWatchdog();
        return true;
    }

    private boolean loadSaved() {
        LearningVault vault = school ? host.schoolVault() : host.learningVault();
        if (!canUseSaved || loadedSaved || (!manualSaved && (vault.status() & 2) == 0)) return false;
        loadedSaved = true;
        String[] pair = vault.read();
        if (pair == null) return false;
        if (school && !requestedAccount.equals(pair[0])) {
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
    private void authenticate(int current) {
        if (submitted != 0) {
            if (SystemClock.elapsedRealtime()-submitted < 6500) schedule();
            else finish(null,"认证未完成，请检查账号密码或官方验证要求",true);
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
            finish(null, result.getString("error"), false);
            return;
        }
        if (result.has("open")) {
            String target = result.getString("open");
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
                tasks.put(key,row);
            }
            if (result.optBoolean("more")) {
                previous = result.getInt("index");
                advanceLearningStep(courseStep("加载作业第 " + (previous + 1) + " 页"));
                int current = generation;
                web.evaluateJavascript("(()=>{const next=document.querySelector('#page .xl-nextPage:not(.xl-disabled)');"
                        + "if(!next)return false;next.click();return true;})()", v -> {
                    if (current != generation || expired()) return;
                    if ("false".equals(v)) finish(null, learningStep + "时未找到下一页按钮", false);
                    else schedule();
                });
                return;
            }
        } else {
            schedule();
            return;
        }
        if (position == courses.length()) {
            finish(new JSONObject().put("items",new JSONArray(tasks.values()))
                    .put("synced",System.currentTimeMillis()).put("scanned",courses.length())
                    .put("total",availableCourses).put("skippedNames",skippedNames)
                    .put("manualSelection",chosenCourses != null && !fullCourseScan)
                    .put("courseCatalog",chosenCourses != null ? courseCatalog : null),"",false);
        } else {
            course = courses.getJSONObject(position++);
            previous = 0;
            advanceLearningStep(courseStep("打开课程作业入口"));
            open(course.getString("url"));
        }
    }
    private static boolean validCourseId(String value) {
        return value.matches("[0-9]{1,20}:[0-9]{1,20}(?::[0-9]{1,20})?");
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

    private JSONArray selectHomeworkCourses(JSONArray list) throws Exception {
        availableCourses = list.length();
        if (fullCourseScan) return list;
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

    private void finish(JSONObject data, String issue, boolean auth) {
        if (web == null) return;
        if (data != null && rememberResult != null) {
            try { data.put("remembered", rememberResult); } catch (Exception ignored) {}
        }
        if (data == null && loadedSaved && !(school ? schoolAuthenticated : readingHomework))
            (school ? host.schoolVault() : host.learningVault()).setAuto(false);
        if (data != null && data.toString().getBytes(StandardCharsets.UTF_8).length > 200000) {
            issue = "返回的数据过大"; data = null;
        }
        if (data != null || (!school && readingHomework && !auth)) CookieManager.getInstance().flush();
        close();
        host.syncComplete(data,issue,auth);
    }
    String kind() { return kind; }
    void close() { disposeWebView(true); }
    void releaseForRecovery() { disposeWebView(false); }
    private void disposeWebView(boolean live) {
        generation++;
        account = password = "";
        rememberAccount = rememberPassword = null;
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            if (live) hideVerification();
            else if (isVerifying()) host.showLearningVerification(false);
            WebView old = web; web = null;
            if (verificationPanel != null) {
                root.removeView(verificationPanel);
                verificationPanel.removeView(old);
                verificationPanel = verificationBar = null;
                verificationTitle = null;
            } else root.removeView(old);
            if (live) old.stopLoading();
            old.destroy();
        }
    }
}
