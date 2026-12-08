package cn.nynu.campusdemo;

import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.ConsumerIrManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;

/**
 * Gree air-conditioner IR encoder (YAC/YAW1F, 64-bit).
 *
 * Timings and bit layout follow IRremoteESP8266 (ir_Gree.cpp) and the GREE YAP0F
 * remote dump in Flipper-IRDB. Only the transmit side is implemented: the WebView
 * sends a small JSON state and we build the raw microsecond pattern for the
 * phone's consumer IR emitter.
 */
public final class AcIr {
    private static final int CARRIER = 38_000;

    private final ConsumerIrManager ir;
    private Boolean cachedEmitter;

    public AcIr(Context context) {
        ConsumerIrManager found = null;
        try {
            if (context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CONSUMER_IR)) {
                found = (ConsumerIrManager) context.getSystemService(Context.CONSUMER_IR_SERVICE);
            }
        } catch (Exception ignored) {
            found = null;
        }
        ir = found;
    }

    public boolean available() {
        if (cachedEmitter != null) return cachedEmitter;
        boolean ok;
        try {
            ok = ir != null && ir.hasIrEmitter();
        } catch (Exception ignored) {
            ok = false;
        }
        cachedEmitter = ok;
        return ok;
    }

    /** Carrier frequencies the emitter accepts, e.g. "38000" or "38000,40000". */
    public String carriers() {
        if (!available()) return "";
        try {
            StringBuilder text = new StringBuilder();
            for (ConsumerIrManager.CarrierFrequencyRange range : ir.getCarrierFrequencies()) {
                if (text.length() > 0) text.append(',');
                text.append(range.getMinFrequency());
                if (range.getMaxFrequency() != range.getMinFrequency()) {
                    text.append('-').append(range.getMaxFrequency());
                }
            }
            return text.toString();
        } catch (Exception error) {
            return "";
        }
    }

    /** Returns "ok|gree|<hex>" or "error|<code>". */
    public String send(String payload) {
        if (!available()) return "error|no_emitter";
        JSONObject data;
        try {
            data = new JSONObject(payload == null ? "{}" : payload);
        } catch (JSONException error) {
            return "error|payload";
        }
        byte[] state;
        int[] pattern;
        try {
            state = greeState(greeMode(data.optString("mode", "cool")),
                    greeFan(data.optString("fan", "auto")),
                    data.optInt("temp", 26), data.optBoolean("power", true),
                    data.optInt("swingV", 1), data.optInt("swingH", 0), data.optInt("variant", 1),
                    data.optBoolean("modelA", true), data.optInt("options", GREE_LIGHT),
                    data.optInt("displayTemp", 0));
            pattern = greePattern(state);
        } catch (Exception error) {
            return "error|encode";
        }
        int repeat = clamp(data.optInt("repeat", 1), 1, 3);
        android.util.Log.i("NYNU", "ir send repeat=" + repeat
                + " entries=" + pattern.length + " state=" + hex(state));
        try {
            for (int i = 0; i < repeat; i++) {
                ir.transmit(CARRIER, pattern);
                if (i + 1 < repeat) Thread.sleep(60);
            }
        } catch (Exception error) {
            android.util.Log.w("NYNU", "ir transmit failed", error);
            return "error|transmit";
        }
        return "ok|gree|" + hex(state);
    }

    /** Optional Gree bits packed into one int so the encoder stays testable. */
    public static final int GREE_TURBO = 1;
    public static final int GREE_LIGHT = 2;
    public static final int GREE_XFAN = 4;
    public static final int GREE_ECONO = 8;
    public static final int GREE_SLEEP = 16;
    /** Display content: 0 off, 1 set temp, 2 inside temp, 3 outside temp. */
    public static final int GREE_DISPLAY_OFF = 0;
    public static final int GREE_DISPLAY_SET = 1;
    public static final int GREE_DISPLAY_INSIDE = 2;
    public static final int GREE_DISPLAY_OUTSIDE = 3;
    /**
     * Vertical vane values accepted by the AC (4-bit field, 8 and 10 are undefined):
     * 0 last position, 1 auto, 2 up, 3 mid-up, 4 middle, 5 mid-down, 6 down,
     * 7 swing down range, 9 swing middle range, 11 swing up range.
     */
    public static final int[] GREE_SWING_V_VALUES = {0, 1, 2, 3, 4, 5, 6, 7, 9, 11};
    /** Horizontal vane values (3-bit field): 0 off, 1 auto, 2 max left, 3 left, 4 middle, 5 right, 6 max right. */
    public static final int[] GREE_SWING_H_VALUES = {0, 1, 2, 3, 4, 5, 6};

    public static byte[] greeState(int mode, int fan, int temp, boolean power,
                                   int swingV, int swingH, int variant, boolean modelA, int options,
                                   int displayTemp) {
        temp = clamp(temp, 16, 30);
        variant = clamp(variant, 0, 2);
        swingV = accept(swingV, GREE_SWING_V_VALUES, 1);
        swingH = accept(swingH, GREE_SWING_H_VALUES, 0);
        boolean swingAuto = swingV == 1 || swingV == 7 || swingV == 9 || swingV == 11;

        byte[] s = new byte[8];
        s[0] = (byte) ((mode & 0x07)
                | ((power ? 1 : 0) << 3)
                | ((fan & 0x03) << 4)
                | ((swingAuto ? 1 : 0) << 6)
                | (((options & GREE_SLEEP) != 0 ? 1 : 0) << 7));
        s[1] = (byte) ((temp - 16) & 0x0F);
        s[2] = (byte) ((modelA ? 0x40 : 0)
                | ((options & GREE_LIGHT) != 0 ? 0x20 : 0)
                | ((options & GREE_TURBO) != 0 ? 0x10 : 0)
                | ((options & GREE_XFAN) != 0 ? 0x80 : 0));
        s[3] = (byte) 0x50;            // fixed 0b0101 in the high nibble
        s[4] = (byte) ((swingV & 0x0F) | ((swingH & 0x07) << 4));
        s[5] = (byte) (0x20 | (displayTemp & 0x03));
        s[6] = 0;
        int sum = 10;
        for (int i = 0; i < 4; i++) sum += s[i] & 0x0F;
        if (variant == 1) {
            for (int i = 4; i < 7; i++) sum += (s[i] >> 4) & 0x0F;
        } else if (variant == 2) {
            // YAN/YX1FF style: only the two low nibbles, plus 0xC0.
            s[7] = (byte) (((s[0] << 4) & 0xFF) + ((s[1] << 4) & 0xFF) + 0xC0);
            return s;
        }
        s[7] = (byte) (((sum & 0x0F) << 4) | ((options & GREE_ECONO) != 0 ? 0x04 : 0));
        return s;
    }




    public static int[] greePattern(byte[] state) {
        ArrayList<Integer> out = new ArrayList<>();
        out.add(9000);
        out.add(4500);
        for (int i = 0; i < 4; i++) bitsLsb(out, state[i] & 0xFF, 8);
        bitsMsb(out, 0b010, 3);
        out.add(620);
        out.add(19980);
        for (int i = 4; i < 8; i++) bitsLsb(out, state[i] & 0xFF, 8);
        out.add(620);
        out.add(19980);
        out.add(620);
        out.add(20_000);
        return toArray(out);
    }


    private static void bitsLsb(ArrayList<Integer> out, int value, int count) {
        for (int i = 0; i < count; i++) {
            boolean one = ((value >> i) & 1) == 1;
            out.add(620);
            out.add(one ? 1600 : 540);
        }
    }

    private static void bitsMsb(ArrayList<Integer> out, int value, int count) {
        for (int i = count - 1; i >= 0; i--) {
            boolean one = ((value >> i) & 1) == 1;
            out.add(560);
            out.add(one ? 1680 : 560);
        }
    }

    private static int[] toArray(ArrayList<Integer> values) {
        int[] pattern = new int[values.size()];
        for (int i = 0; i < pattern.length; i++) pattern[i] = values.get(i);
        return pattern;
    }

    static int greeMode(String name) {
        switch (name) {
            case "cool": return 1;
            case "dry": return 2;
            case "fan": return 3;
            case "heat": return 4;
            default: return 0; // auto
        }
    }

    static int greeFan(String name) {
        switch (name) {
            case "low": return 1;
            case "mid": return 2;
            case "high": return 3;
            default: return 0; // auto
        }
    }



    /** Return {@code value} when it is in {@code allowed}, otherwise the fallback. */
    static int accept(int value, int[] allowed, int fallback) {
        for (int candidate : allowed) {
            if (candidate == value) return value;
        }
        return fallback;
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }

    private static String hex(byte[] state) {
        StringBuilder text = new StringBuilder();
        for (byte value : state) {
            if (text.length() > 0) text.append(' ');
            text.append(String.format("%02X", value & 0xFF));
        }
        return text.toString();
    }
}
