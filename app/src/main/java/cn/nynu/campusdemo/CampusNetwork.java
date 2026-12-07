package cn.nynu.campusdemo;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class CampusNetwork {
    private static final class UpgradeRequired extends Exception {}

    private static final int MAX_JSON = 8 * 1024 * 1024;
    private static final int MAX_APK = 64 * 1024 * 1024;
    private final MainActivity host;
    private final URI origin;
    private final ExecutorService pool = Executors.newFixedThreadPool(2);
    private final Object statsLock = new Object();
    private volatile int statsGeneration;
    private HttpsURLConnection statsConnection;
    private volatile boolean closed;
    private volatile JSONObject latest;
    private volatile boolean installing;

    CampusNetwork(MainActivity host) {
        this.host = host;
        URI candidate;
        try {
            candidate = URI.create(host.getString(R.string.campus_service_origin).trim());
            if (!"https".equals(candidate.getScheme()) || candidate.getHost() == null
                    || candidate.getUserInfo() != null || candidate.getQuery() != null
                    || candidate.getFragment() != null
                    || !candidate.getPath().matches("(/[A-Za-z0-9_-]+)?/?")) candidate = null;
        } catch (IllegalArgumentException e) { candidate = null; }
        origin = candidate;
    }

    boolean configured() { return origin != null; }

    private PackageInfo installed(int flags) throws PackageManager.NameNotFoundException {
        return host.getPackageManager().getPackageInfo(host.getPackageName(), flags);
    }

    String version() {
        try { return installed(0).versionName; }
        catch (PackageManager.NameNotFoundException e) { return ""; }
    }

    int versionCode(PackageInfo info) {
        return info.versionCode;
    }

    void cancelStats() {
        synchronized (statsLock) {
            statsGeneration++;
            if (statsConnection != null) statsConnection.disconnect();
            statsConnection = null;
        }
    }

    void request(String id, String operation, String body) {
        if (closed || !id.matches("[0-9]{1,12}") || body.length() > 4 * 1024 * 1024) return;
        final int generation = statsGeneration;
        pool.execute(() -> {
            try {
                if (origin == null) throw new IllegalStateException();
                String path;
                boolean post = false;
                switch (operation) {
                    case "stats": path = "/v1/stats"; post = true; break;
                    case "feedback": path = "/v1/feedback"; post = true; break;
                    case "suggestion": path = "/v1/suggestions"; post = true; break;
                    case "suggestionCancel": path = "/v1/suggestions/cancel"; post = true; break;
                    case "device": path = "/v1/device"; post = true; break;
                    case "catUpload": path = "/v1/cats/photos"; post = true; break;
                    case "catSubmissions": path = "/v1/cats/submissions"; post = true; break;
                    case "catCancelSubmission": path = "/v1/cats/photo/cancel"; post = true; break;
                    case "catAdmin": path = "/v1/admin/cat"; post = true; break;
                    case "reviewReferences": path = "/v1/reviews/references"; post = true; break;
                    case "catGallery": path = "/v1/cats/gallery"; post = true; break;
                    case "catCatalog": path = "/v1/cats/catalog"; post = true; break;
                    case "catUpdates": path = "/v1/cats/updates"; post = true; break;
                    case "catRanking": path = "/v1/cats/ranking"; post = true; break;
                    case "catVote": path = "/v1/cats/vote"; post = true; break;
                    case "catPhoto": path = "/v1/cats/photo"; post = true; break;
                    case "catPreview": path = "/v1/cats/preview"; post = true; break;
                    case "catManageIdentities": path = "/v1/admin/photo/identities"; post = true; break;
                    case "catTag": path = "/v1/cats/photo/tag"; post = true; break;
                    case "catDelete": path = "/v1/cats/photo/delete"; post = true; break;
                    case "catLike": path = "/v1/cats/like"; post = true; break;
                    case "catCover": path = "/v1/admin/cover"; post = true; break;
                    case "catNote": path = "/v1/cats/note"; post = true; break;
                    case "catAppeal": path = "/v1/appeals"; post = true; break;
                    case "catAppealCancel": path = "/v1/appeals/cancel"; post = true; break;
                    case "reviewNext": path = "/v1/review/next"; post = true; break;
                    case "reviewVote": path = "/v1/review/vote"; post = true; break;
                    case "rules":
                        if (!body.matches("20\\d{2}-[12]")) throw new IllegalArgumentException();
                        path = "/v1/rules?term=" + body;
                        break;
                    case "update": path = "/v1/update"; break;
                    default: throw new IllegalArgumentException();
                }
                JSONObject data = fetch(path, post ? body : null, "stats".equals(operation), generation);
                if ("update".equals(operation)) {
                    latest = data.optBoolean("published", true) ? validate(data) : null;
                    data = latest == null ? new JSONObject().put("published", false)
                            : new JSONObject(latest.toString()).put("available",
                                    latest.getInt("versionCode") > versionCode(installed(0)));
                    data.put("currentVersion", version());
                    data.put("required", latest != null
                            && latest.getInt("minVersionCode") > versionCode(installed(0)));
                }
                host.networkResult(id, data, "");
            } catch (UpgradeRequired ex) {
                host.networkResult(id, null, "upgrade_required");
            } catch (Exception ex) {
                host.networkResult(id, null, "服务暂不可用，请稍后重试");
            }
        });
    }

    private HttpsURLConnection open(String path) throws Exception {
        String prefix = origin.getPath().replaceFirst("/$", "");
        HttpsURLConnection connection = (HttpsURLConnection) origin.resolve(prefix + path).toURL().openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(20000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("X-NYNU-Version", Integer.toString(versionCode(installed(0))));
        return connection;
    }

    private JSONObject fetch(String path, String post, boolean stats, int generation) throws Exception {
        HttpsURLConnection connection = open(path);
        try {
            if (stats) synchronized (statsLock) {
                if (generation != statsGeneration) throw new IllegalStateException();
                statsConnection = connection;
            }
            if (post != null) {
                byte[] bytes = post.getBytes(StandardCharsets.UTF_8);
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setFixedLengthStreamingMode(bytes.length);
                try (java.io.OutputStream stream = connection.getOutputStream()) { stream.write(bytes); }
            }
            int status = connection.getResponseCode();
            if (status == 404 && "/v1/update".equals(path)) return new JSONObject().put("published", false);
            if (status == 426) throw new UpgradeRequired();
            if (status / 100 != 2) throw new IllegalStateException();
            try (InputStream in = connection.getInputStream(); ByteArrayOutputStream result = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) != -1;) {
                    if (result.size() + n > MAX_JSON) throw new IllegalStateException();
                    result.write(buffer, 0, n);
                }
                return new JSONObject(result.toString("UTF-8"));
            }
        } finally {
            if (stats) synchronized (statsLock) {
                if (connection == statsConnection) statsConnection = null;
            }
            connection.disconnect();
        }
    }

    private JSONObject validate(JSONObject update) throws Exception {
        int code = update.getInt("versionCode");
        int minimum = update.optInt("minVersionCode", 0);
        String version = update.getString("versionName");
        String notes = update.getString("notes");
        String file = update.getString("apk");
        String sha = update.getString("sha256");
        if (code < 1 || minimum < 0 || minimum > code || !version.matches("[A-Za-z0-9.\\-]{1,40}") || notes.length() > 4000
                || !sha.matches("[a-fA-F0-9]{64}") || !file.matches("/releases/[A-Za-z0-9._-]{1,100}\\.apk")) {
            throw new IllegalArgumentException();
        }
        return new JSONObject().put("versionCode", code).put("minVersionCode", minimum).put("versionName", version)
                .put("notes", notes).put("apk", file).put("sha256", sha);
    }

    void install(String id) {
        if (!id.matches("[0-9]{1,12}") || closed) return;
        JSONObject update = latest;
        if (installing || update == null) {
            host.networkResult(id, null, "请先检查可用更新");
            return;
        }
        installing = true;
        pool.execute(() -> {
            try {
                if (update.getInt("versionCode") <= versionCode(installed(0))) throw new IllegalStateException();
                if (!host.getPackageManager().canRequestPackageInstalls()) {
                    host.runOnUiThread(() -> {
                        try {
                            host.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + host.getPackageName())));
                        } catch (Exception ignored) {}
                    });
                    host.networkResult(id, null, "请在系统设置允许安装更新，返回后再次点击");
                    return;
                }
                downloadAndCheck(update);
                host.runOnUiThread(() -> {
                    Uri content = Uri.parse("content://" + host.getPackageName() + ".updates/verified-"
                            + update.optInt("versionCode", 0) + ".apk");
                    try {
                        host.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(content, "application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        host.networkResult(id, new JSONObject(), "");
                    } catch (Exception ex) { host.networkResult(id, null, "暂时无法打开系统安装程序"); }
                });
            } catch (Exception ex) {
                host.networkResult(id, null, "下载校验失败，或安装包与当前版本的签名不一致");
            } finally {
                installing = false;
            }
        });
    }

    private Signature[] signers(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()
                : info.signatures;
    }

    private void downloadAndCheck(JSONObject update) throws Exception {
        File directory = new File(host.getCacheDir(), "update");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IllegalStateException();
        File temporary = File.createTempFile("pending-", ".apk", directory);
        HttpsURLConnection connection = open(update.getString("apk"));
        try {
            if (connection.getResponseCode() != 200 || connection.getContentLengthLong() > MAX_APK)
                throw new IllegalStateException();
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = new BufferedInputStream(connection.getInputStream());
                    FileOutputStream out = new FileOutputStream(temporary)) {
                byte[] bytes = new byte[32768];
                int total = 0;
                for (int n; (n = in.read(bytes)) != -1;) {
                    total += n;
                    if (closed || total > MAX_APK) throw new IllegalStateException();
                    digest.update(bytes, 0, n);
                    out.write(bytes, 0, n);
                }
            }
            StringBuilder hash = new StringBuilder();
            for (byte b : digest.digest()) hash.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
            if (!hash.toString().equalsIgnoreCase(update.getString("sha256"))) throw new IllegalStateException();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo archive = host.getPackageManager().getPackageArchiveInfo(temporary.getAbsolutePath(), flags);
            Signature[] trusted = signers(installed(flags));
            if (archive == null || !host.getPackageName().equals(archive.packageName)
                    || versionCode(archive) != update.getInt("versionCode") || trusted == null || trusted.length == 0
                    || !Arrays.equals(trusted, signers(archive))) throw new IllegalStateException();
            File verified = new File(directory, "verified-" + update.getInt("versionCode") + ".apk");
            for (File old : directory.listFiles((dir, name) -> name.startsWith("verified"))) {
                if (!old.equals(verified)) old.delete();
            }
            java.nio.file.Files.move(temporary.toPath(), verified.toPath(),
                    java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } finally {
            connection.disconnect();
            temporary.delete();
        }
    }

    void close() {
        closed = true;
        cancelStats();
        pool.shutdownNow();
    }
}

