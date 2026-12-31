package dev.zan.app;

import android.app.Activity;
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
import android.content.Context;
import android.util.Base64;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Android Bluetooth / BLE bridge for Zan.Bluetooth (adapter state, BLE scan, and GATT client).
 */
public class ZanBluetooth {
    private static final HashMap<String, BluetoothGatt> sGattMap = new HashMap<String, BluetoothGatt>();
    private static volatile CountDownLatch sOpLatch = null;
    private static final AtomicReference<byte[]> sLastRead = new AtomicReference<byte[]>(null);
    private static final AtomicBoolean sLastOpOk = new AtomicBoolean(false);

    static BluetoothAdapter getAdapter(Activity a) {
        if (a == null) { return null; }
        try {
            BluetoothManager mgr = (BluetoothManager) a.getSystemService(Context.BLUETOOTH_SERVICE);
            return mgr != null ? mgr.getAdapter() : BluetoothAdapter.getDefaultAdapter();
        } catch (Throwable t) {
            return null;
        }
    }

    public static boolean isAvailable(Activity a) {
        return getAdapter(a) != null;
    }

    public static boolean isEnabled(Activity a) {
        BluetoothAdapter ad = getAdapter(a);
        try { return ad != null && ad.isEnabled(); } catch (Throwable t) { return false; }
    }

    public static String getAdapterName(Activity a) {
        BluetoothAdapter ad = getAdapter(a);
        if (ad == null) { return ""; }
        try {
            String n = ad.getName();
            return n != null ? n : "";
        } catch (Throwable t) {
            return "";
        }
    }

    public static String getBondedDevices(Activity a) {
        BluetoothAdapter ad = getAdapter(a);
        if (ad == null) { return ""; }
        StringBuilder sb = new StringBuilder();
        try {
            Set<BluetoothDevice> devs = ad.getBondedDevices();
            if (devs != null) {
                for (BluetoothDevice d : devs) {
                    String addr = d.getAddress();
                    if (addr == null || addr.length() == 0) { continue; }
                    String name = "";
                    try {
                        String n = d.getName();
                        if (n != null) { name = n.replace('\t', ' ').replace('\n', ' '); }
                    } catch (Throwable ignored) {}
                    sb.append(addr).append('\t').append(name).append("\t0\n");
                }
            }
        } catch (Throwable ignored) {}
        return sb.toString();
    }

    public static String scanBle(Activity a, int timeoutMs) {
        BluetoothAdapter ad = getAdapter(a);
        if (ad == null) { return ""; }
        int ms = timeoutMs < 500 ? 500 : (timeoutMs > 15000 ? 15000 : timeoutMs);
        final LinkedHashMap<String, String> found = new LinkedHashMap<String, String>();
        final LinkedHashMap<String, Integer> rssis = new LinkedHashMap<String, Integer>();
        BluetoothLeScanner scanner = null;
        ScanCallback cb = null;
        try {
            if (!ad.isEnabled()) { return ""; }
            scanner = ad.getBluetoothLeScanner();
            if (scanner == null) { return getBondedDevices(a); }
            cb = new ScanCallback() {
                @Override public void onScanResult(int callbackType, ScanResult result) {
                    if (result == null || result.getDevice() == null) { return; }
                    String addr = result.getDevice().getAddress();
                    if (addr == null || addr.length() == 0) { return; }
                    String name = "";
                    try {
                        String n = result.getDevice().getName();
                        if (n != null) { name = n.replace('\t', ' ').replace('\n', ' '); }
                    } catch (Throwable ignored) {}
                    synchronized (found) {
                        if (!found.containsKey(addr) || name.length() > 0) {
                            found.put(addr, name);
                        }
                        rssis.put(addr, Integer.valueOf(result.getRssi()));
                    }
                }
            };
            scanner.startScan(cb);
            Thread.sleep(ms);
        } catch (Throwable ignored) {
        } finally {
            if (scanner != null && cb != null) {
                try { scanner.stopScan(cb); } catch (Throwable ignored) {}
            }
        }
        StringBuilder sb = new StringBuilder();
        synchronized (found) {
            for (Map.Entry<String, String> e : found.entrySet()) {
                Integer rssi = rssis.get(e.getKey());
                sb.append(e.getKey()).append('\t').append(e.getValue()).append('\t')
                  .append(rssi != null ? rssi.intValue() : 0).append('\n');
            }
        }
        return sb.toString();
    }

    // ── BLE GATT Client ─────────────────────────────────────────────────────
    public static boolean gattConnect(Activity a, String address, int timeoutMs) {
        BluetoothAdapter ad = getAdapter(a);
        if (ad == null || address == null || address.length() == 0) { return false; }
        try {
            BluetoothDevice dev = ad.getRemoteDevice(address);
            if (dev == null) { return false; }
            final CountDownLatch latch = new CountDownLatch(1);
            final AtomicBoolean connected = new AtomicBoolean(false);
            BluetoothGatt gatt = dev.connectGatt(a, false, new BluetoothGattCallback() {
                @Override public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
                    if (newState == BluetoothProfile.STATE_CONNECTED) {
                        g.discoverServices();
                    } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                        latch.countDown();
                    }
                }
                @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
                    connected.set(status == BluetoothGatt.GATT_SUCCESS);
                    latch.countDown();
                }
                @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
                    sLastRead.set(status == BluetoothGatt.GATT_SUCCESS ? ch.getValue() : null);
                    sLastOpOk.set(status == BluetoothGatt.GATT_SUCCESS);
                    CountDownLatch l = sOpLatch;
                    if (l != null) { l.countDown(); }
                }
                @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic ch, int status) {
                    sLastOpOk.set(status == BluetoothGatt.GATT_SUCCESS);
                    CountDownLatch l = sOpLatch;
                    if (l != null) { l.countDown(); }
                }
            });
            if (gatt == null) { return false; }
            int waitMs = timeoutMs < 1000 ? 1000 : (timeoutMs > 30000 ? 30000 : timeoutMs);
            latch.await(waitMs, TimeUnit.MILLISECONDS);
            if (connected.get()) {
                synchronized (sGattMap) { sGattMap.put(address, gatt); }
                return true;
            }
            try { gatt.close(); } catch (Throwable ignored) {}
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    public static void gattDisconnect(String address) {
        if (address == null) { return; }
        BluetoothGatt g;
        synchronized (sGattMap) { g = sGattMap.remove(address); }
        if (g != null) {
            try { g.disconnect(); } catch (Throwable ignored) {}
            try { g.close(); } catch (Throwable ignored) {}
        }
    }

    public static String gattListServices(String address) {
        BluetoothGatt g;
        synchronized (sGattMap) { g = sGattMap.get(address); }
        if (g == null) { return ""; }
        StringBuilder sb = new StringBuilder();
        try {
            List<BluetoothGattService> svcs = g.getServices();
            if (svcs != null) {
                for (BluetoothGattService s : svcs) {
                    sb.append(s.getUuid().toString()).append('\n');
                }
            }
        } catch (Throwable ignored) {}
        return sb.toString();
    }

    public static String gattRead(String address, String serviceUuid, String charUuid) {
        BluetoothGatt g;
        synchronized (sGattMap) { g = sGattMap.get(address); }
        if (g == null || serviceUuid == null || charUuid == null) { return ""; }
        try {
            BluetoothGattService svc = g.getService(UUID.fromString(serviceUuid));
            if (svc == null) { return ""; }
            BluetoothGattCharacteristic ch = svc.getCharacteristic(UUID.fromString(charUuid));
            if (ch == null) { return ""; }
            sLastRead.set(null);
            sLastOpOk.set(false);
            CountDownLatch l = new CountDownLatch(1);
            sOpLatch = l;
            if (!g.readCharacteristic(ch)) { return ""; }
            l.await(5, TimeUnit.SECONDS);
            byte[] data = sLastRead.get();
            return data != null ? Base64.encodeToString(data, Base64.NO_WRAP) : "";
        } catch (Throwable t) {
            return "";
        }
    }

    public static boolean gattWrite(String address, String serviceUuid, String charUuid, String dataBase64) {
        BluetoothGatt g;
        synchronized (sGattMap) { g = sGattMap.get(address); }
        if (g == null || serviceUuid == null || charUuid == null || dataBase64 == null) { return false; }
        try {
            BluetoothGattService svc = g.getService(UUID.fromString(serviceUuid));
            if (svc == null) { return false; }
            BluetoothGattCharacteristic ch = svc.getCharacteristic(UUID.fromString(charUuid));
            if (ch == null) { return false; }
            byte[] data = Base64.decode(dataBase64, Base64.NO_WRAP);
            ch.setValue(data);
            sLastOpOk.set(false);
            CountDownLatch l = new CountDownLatch(1);
            sOpLatch = l;
            if (!g.writeCharacteristic(ch)) { return false; }
            l.await(5, TimeUnit.SECONDS);
            return sLastOpOk.get();
        } catch (Throwable t) {
            return false;
        }
    }
}
