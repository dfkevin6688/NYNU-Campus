package cn.nynu.campusdemo;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class LearningVault {
    private final String keyAlias;
    private final AtomicFile credentials;
    private final File auto, remember;

    LearningVault(Context context) { this(context, "learning"); }
    LearningVault(Context context, String type) {
        File dir = context.getNoBackupFilesDir();
        keyAlias = "nynu." + type + ".credentials.v1";
        credentials = new AtomicFile(new File(dir, type + "-credentials.v1"));
        auto = new File(dir, type + "-auto-login.v1");
        remember = new File(dir, type + "-remember-enabled.v1");
    }
    private KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }
    private SecretKey key(boolean create) throws Exception {
        SecretKey value = (SecretKey)keyStore().getKey(keyAlias, null);
        if (value != null || !create) return value;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    synchronized int status() {
        boolean saved = credentials.getBaseFile().isFile();
        return (saved ? (auto.isFile() ? 3 : 1) : 0) | (saved || remember.isFile() ? 4 : 0);
    }
    synchronized boolean enableRemember() {
        try {
            if ((status() & 1) != 0) return setAuto(true);
            return remember.isFile() || remember.createNewFile();
        }
        catch (Exception ignored) { return false; }
    }
    synchronized boolean setAuto(boolean enabled) {
        try {
            if (!enabled) return !auto.exists() || auto.delete();
            return (status() & 1) != 0 && (auto.isFile() || auto.createNewFile());
        } catch (Exception ignored) { return false; }
    }
    /** 密码失效时只清掉密文，保留「记住密码」的意图，等用户重新输入后自动再存。 */
    synchronized boolean forgetPassword() {
        try {
            setAuto(false);
            if (credentials.getBaseFile().exists()) credentials.delete();
            // 留一个 remember 标记：状态从 7 掉到 4 =「密码待重输」，而不是 0 =「用户关了保存」。
            if (!remember.isFile()) remember.createNewFile();
            return !credentials.getBaseFile().exists();
        } catch (Exception ignored) { return false; }
    }

    synchronized boolean forget() {
        boolean revoked = false;
        try { keyStore().deleteEntry(keyAlias); revoked = true; } catch (Exception ignored) {}
        credentials.delete();
        boolean clearedAuto = setAuto(false);
        boolean clearedRemember = !remember.exists() || remember.delete();
        return clearedAuto && clearedRemember && (revoked || !credentials.getBaseFile().exists());
    }
    synchronized boolean save(String account, String password) {
        if (account.isEmpty() || account.length() > 128 || password.isEmpty() || password.length() > 256) return false;
        byte[] plain = null;
        FileOutputStream file = null;
        try {
            WipeableBuffer buffer = new WipeableBuffer();
            try (DataOutputStream form = new DataOutputStream(buffer)) {
                form.writeUTF(account);
                form.writeUTF(password);
                plain = buffer.toByteArray();
            } finally { buffer.wipe(); }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            byte[] iv = cipher.getIV();
            if (iv.length != 12) return false;
            byte[] data = cipher.doFinal(plain);
            file = credentials.startWrite();
            file.write(iv);
            file.write(data);
            credentials.finishWrite(file);
            boolean saved = credentials.getBaseFile().isFile();
            if (saved) setAuto(true); // the save option explicitly includes one-shot reauthentication
            return saved;
        } catch (Exception ignored) {
            if (file != null) credentials.failWrite(file);
            return false;
        } finally {
            if (plain != null) Arrays.fill(plain, (byte)0);
        }
    }
    synchronized String[] read() {
        byte[] plain = null;
        try {
            byte[] bytes = credentials.readFully();
            if (bytes.length < 29 || bytes.length > 4096) return null;
            SecretKey stored = key(false);
            if (stored == null) return null;
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, stored, new GCMParameterSpec(128, bytes, 0, 12));
            plain = cipher.doFinal(bytes, 12, bytes.length - 12);
            try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(plain))) {
                String account = in.readUTF(), password = in.readUTF();
                return in.available() == 0 && !account.isEmpty() && account.length() <= 128 &&
                        !password.isEmpty() && password.length() <= 256 ? new String[]{account,password} : null;
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (plain != null) Arrays.fill(plain, (byte)0);
        }
    }

    private static final class WipeableBuffer extends ByteArrayOutputStream {
        WipeableBuffer() { super(1200); }
        void wipe() { Arrays.fill(buf, (byte)0); }
    }
}
