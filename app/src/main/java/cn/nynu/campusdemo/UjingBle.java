package cn.nynu.campusdemo;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * U净 Nordic（moduleType=1）蓝牙启动。
 *
 * 流程与 ujing-mini 的 NordicWasher 一致：扫描随机地址 → 连接 → 读状态 →
 * /ble/data/report/nordic 让云端签发明文指令 → 写 ORDER_NO/目标特征。
 */
final class UjingBle {
    interface Callback {
        void done(JSONObject data, String error);
    }

    private static final UUID SERVICE = UUID.fromString("4A323000-79A1-44DE-A67E-11071F138630");
    private static final UUID BLE_VERSION = UUID.fromString("4A320001-79A1-44DE-A67E-11071F138630");
    private static final UUID POWER = UUID.fromString("4A320002-79A1-44DE-A67E-11071F138630");
    private static final UUID WASH_MODE = UUID.fromString("4A320003-79A1-44DE-A67E-11071F138630");
    private static final UUID START = UUID.fromString("4A320004-79A1-44DE-A67E-11071F138630");
    private static final UUID RANDOM = UUID.fromString("4A320006-79A1-44DE-A67E-11071F138630");
    private static final UUID STATUS = UUID.fromString("4A320009-79A1-44DE-A67E-11071F138630");
    private static final UUID WASH_COUNT = UUID.fromString("4A32000A-79A1-44DE-A67E-11071F138630");
    private static final UUID ORDER_NO = UUID.fromString("4A32000B-79A1-44DE-A67E-11071F138630");

    private final MainActivity host;
    private final String token, deviceId, macAddress, orderId;
    private final int moduleType;
    private final Callback callback;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<UUID, CountDownLatch> reads = new ConcurrentHashMap<>();
    private final Map<UUID, byte[]> readValues = new ConcurrentHashMap<>();
    private final Map<UUID, CountDownLatch> writes = new ConcurrentHashMap<>();
    private volatile BluetoothGatt gatt;
    private volatile CountDownLatch connectedLatch, servicesLatch;
    private volatile boolean connected, finished;

    UjingBle(MainActivity host, String token, String deviceId, String macAddress, int moduleType,
             String orderId, Callback callback) {
        this.host = host;
        this.token = token;
        this.deviceId = deviceId;
        this.macAddress = macAddress;
        this.moduleType = moduleType;
        this.orderId = orderId;
        this.callback = callback;
    }

    void start() {
        new Thread(this::run, "ujing-ble").start();
    }

    void cancel() {
        finished = true;
        close();
    }

    private void run() {
        try {
            if (moduleType != 1) {
                throw new Exception(moduleType == 5
                        ? "Cypress 机型暂未支持蓝牙启动" : "当前机型不支持 App 蓝牙启动");
            }
            BluetoothDevice device = scan();
            connect(device);
            byte[] status = read(STATUS);
            byte[] washCount = read(WASH_COUNT);
            byte[] version = read(BLE_VERSION);
            byte[] random = read(RANDOM);
            byte[] orderNo = read(ORDER_NO);

            JSONObject report = new JSONObject()
                    .put("type", 2)
                    .put("deviceId", deviceId)
                    .put("command", "startWash")
                    .put("commandType", "wash_mode")
                    .put("originStr", hex(status))
                    .put("deviceInfoStr", hex(washCount))
                    .put("bleVersionStr", hex(version))
                    .put("random", hex(random))
                    .put("orderNoStr", hex(orderNo))
                    .put("orderId", orderId);
            JSONObject response = UjingApi.nordicReport(token, report);
            if (!UjingApi.succeeded(response)) {
                throw new Exception(UjingApi.describe(response.optInt("code", -999), response.optString("msg")));
            }
            JSONObject data = response.optJSONObject("data");
            if (data == null) throw new Exception("服务端没有返回启动指令");
            if (!data.optString("orderId").isEmpty()) {
                throw new Exception("服务端提示已有进行中的订单，请刷新订单状态");
            }
            int code = data.optInt("errorCode", 0);
            if (code != 0 && code != 200) throw new Exception("服务端拒绝启动（" + code + "）");
            String command = data.optString("command", "");
            if (command.isEmpty()) throw new Exception("服务端未签发启动指令，订单号可能已失效");
            String responseOrderNo = data.optString("orderNo", "");
            if (!responseOrderNo.isEmpty() && characteristic(ORDER_NO) != null) {
                write(ORDER_NO, bytes(responseOrderNo));
            }
            String commandType = data.optString("commandType", "wash_mode");
            UUID target = "wash".equals(commandType) ? START : "switch".equals(commandType) ? POWER : WASH_MODE;
            write(target, bytes(command));

            Thread.sleep(2000);
            JSONObject sync = new JSONObject(report.toString())
                    .put("type", 3).put("command", "").put("commandType", "");
            sync.remove("orderId");
            try { UjingApi.nordicReport(token, sync); } catch (Exception ignored) { }
            done(new JSONObject().put("started", true).put("command", command), "");
        } catch (Exception error) {
            done(null, error.getMessage() == null ? "蓝牙启动失败" : error.getMessage());
        } finally {
            close();
        }
    }

    private void done(JSONObject data, String error) {
        if (finished) return;
        finished = true;
        main.post(() -> callback.done(data, error));
    }

    @SuppressLint("MissingPermission")
    private BluetoothDevice scan() throws Exception {
        BluetoothManager manager = (BluetoothManager) host.getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
        if (adapter == null || !adapter.isEnabled()) throw new Exception("请先打开手机蓝牙");
        String target = macAddress == null ? "" : macAddress.trim().toUpperCase(Locale.ROOT);
        if (!BluetoothAdapter.checkBluetoothAddress(target)) throw new Exception("洗衣机蓝牙地址无效");
        BluetoothLeScanner scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) throw new Exception("当前手机不支持蓝牙扫描");
        CountDownLatch latch = new CountDownLatch(1);
        BluetoothDevice[] found = new BluetoothDevice[1];
        ScanCallback callback = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult result) {
                BluetoothDevice device = result.getDevice();
                if (device != null && target.equalsIgnoreCase(device.getAddress())) {
                    found[0] = device;
                    latch.countDown();
                }
            }
            @Override public void onScanFailed(int errorCode) { latch.countDown(); }
        };
        scanner.startScan(null, new ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback);
        boolean hit;
        try { hit = latch.await(12, TimeUnit.SECONDS); }
        finally { scanner.stopScan(callback); }
        if (!hit || found[0] == null) throw new Exception("没找到洗衣机，请站在机器旁重试");
        Thread.sleep(400);
        return found[0];
    }

    @SuppressLint("MissingPermission")
    private void connect(BluetoothDevice device) throws Exception {
        for (int attempt = 0; attempt < 2; attempt++) {
            final CountDownLatch link = new CountDownLatch(1);
            final CountDownLatch services = new CountDownLatch(1);
            connectedLatch = link;
            servicesLatch = services;
            connected = false;
            gatt = device.connectGatt(host, false, new BluetoothGattCallback() {
                @Override public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
                    if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                        connected = true;
                        link.countDown();
                        g.discoverServices();
                    } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                        link.countDown();
                        services.countDown();
                    }
                }
                @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
                    services.countDown();
                }
                @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
                    if (status == BluetoothGatt.GATT_SUCCESS) readValues.put(c.getUuid(), c.getValue());
                    CountDownLatch waiter = reads.remove(c.getUuid());
                    if (waiter != null) waiter.countDown();
                }
                @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c,
                                                           byte[] value, int status) {
                    if (status == BluetoothGatt.GATT_SUCCESS) readValues.put(c.getUuid(), value);
                    CountDownLatch waiter = reads.remove(c.getUuid());
                    if (waiter != null) waiter.countDown();
                }
                @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
                    CountDownLatch waiter = writes.remove(c.getUuid());
                    if (waiter != null) waiter.countDown();
                }
            }, BluetoothDevice.TRANSPORT_LE);
            if (gatt == null || !link.await(15, TimeUnit.SECONDS) || !connected) {
                closeGatt();
                Thread.sleep(600);
                continue;
            }
            if (!services.await(10, TimeUnit.SECONDS)) {
                closeGatt();
                throw new Exception("未能读取洗衣机服务");
            }
            return;
        }
        throw new Exception("连接洗衣机失败，请靠近后重试");
    }

    @SuppressLint("MissingPermission")
    private BluetoothGattCharacteristic characteristic(UUID uuid) {
        BluetoothGatt g = gatt;
        BluetoothGattService service = g == null ? null : g.getService(SERVICE);
        return service == null ? null : service.getCharacteristic(uuid);
    }

    @SuppressLint("MissingPermission")
    private byte[] read(UUID uuid) throws Exception {
        BluetoothGattCharacteristic c = characteristic(uuid);
        if (c == null) return new byte[0];
        CountDownLatch latch = new CountDownLatch(1);
        reads.put(uuid, latch);
        if (!gatt.readCharacteristic(c)) { reads.remove(uuid); throw new Exception("读取洗衣机状态失败"); }
        if (!latch.await(5, TimeUnit.SECONDS)) { reads.remove(uuid); throw new Exception("读取洗衣机状态超时"); }
        return readValues.getOrDefault(uuid, new byte[0]);
    }

    @SuppressLint("MissingPermission")
    private void write(UUID uuid, byte[] value) throws Exception {
        BluetoothGattCharacteristic c = characteristic(uuid);
        if (c == null) throw new Exception("这台机器缺少启动特征");
        CountDownLatch latch = new CountDownLatch(1);
        writes.put(uuid, latch);
        int properties = c.getProperties();
        c.setWriteType((properties & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0
                ? BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                : BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE);
        c.setValue(value);
        if (!gatt.writeCharacteristic(c)) { writes.remove(uuid); throw new Exception("写入启动指令失败"); }
        if (!latch.await(5, TimeUnit.SECONDS)) { writes.remove(uuid); throw new Exception("写入启动指令超时"); }
    }

    private void closeGatt() {
        BluetoothGatt g = gatt;
        gatt = null;
        connected = false;
        if (g != null) {
            try { g.disconnect(); } catch (Exception ignored) { }
            try { g.close(); } catch (Exception ignored) { }
        }
        reads.clear();
        writes.clear();
    }

    private void close() {
        closeGatt();
        CountDownLatch link = connectedLatch;
        if (link != null) link.countDown();
        CountDownLatch services = servicesLatch;
        if (services != null) services.countDown();
    }

    private static String hex(byte[] value) {
        if (value == null) return "";
        StringBuilder out = new StringBuilder(value.length * 2);
        for (byte b : value) out.append(String.format(Locale.ROOT, "%02X", b));
        return out.toString();
    }

    private static byte[] bytes(String value) {
        String clean = value == null ? "" : value.replace(" ", "").replace(":", "");
        if ((clean.length() & 1) != 0) clean = "0" + clean;
        byte[] out = new byte[clean.length() / 2];
        for (int i = 0; i < out.length; i++) {
            out[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }
}
