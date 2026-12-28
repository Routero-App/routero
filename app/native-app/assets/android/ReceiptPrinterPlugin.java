package __APP_ID__;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Sends bytes to a receipt printer already paired in the phone's Bluetooth settings (Serial Port Profile).
 * It knows nothing about receipts or printer languages: js/12-direct-printing.js builds the bytes and reads the answers.
 * It never searches for devices, so it needs no "nearby devices" scan and no location.
 */
@CapacitorPlugin(
    name = "ReceiptPrinter",
    permissions = { @Permission(strings = { Manifest.permission.BLUETOOTH_CONNECT }, alias = "bluetooth") }
)
@SuppressLint("MissingPermission") // every method goes through ready(), which asks for it
public class ReceiptPrinterPlugin extends Plugin {

    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int CHUNK = 1024;

    // one at a time: the printer accepts a single connection
    private final ExecutorService jobs = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void list(PluginCall call) {
        if (ready(call)) listPaired(call);
    }

    @PluginMethod
    public void print(PluginCall call) {
        if (ready(call)) jobs.execute(() -> send(call));
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        jobs.shutdown();
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    /** Before Android 12 the permission is granted on installing; from 12 on the person is asked the first time. */
    private boolean ready(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("bluetooth") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetooth", call, "permissionAnswered");
            return false;
        }
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) {
            call.reject("Bluetooth is off", "BLUETOOTH_OFF");
            return false;
        }
        return true;
    }

    @PermissionCallback
    private void permissionAnswered(PluginCall call) {
        if (getPermissionState("bluetooth") != PermissionState.GRANTED) {
            call.reject("Bluetooth permission denied", "PERMISSION");
        } else if ("print".equals(call.getMethodName())) {
            print(call);
        } else {
            list(call);
        }
    }

    private void listPaired(PluginCall call) {
        JSArray printers = new JSArray();
        for (BluetoothDevice d : adapter().getBondedDevices()) {
            BluetoothClass c = d.getBluetoothClass();
            JSObject o = new JSObject();
            o.put("address", d.getAddress());
            o.put("name", d.getName() == null ? d.getAddress() : d.getName());
            o.put("printer", c != null && c.getMajorDeviceClass() == BluetoothClass.Device.Major.IMAGING);
            printers.put(o);
        }
        JSObject r = new JSObject();
        r.put("printers", printers);
        call.resolve(r);
    }

    /**
     * address; ask + askWaitMs: question sent first; stop: if the first byte of its answer is one of these, nothing is
     * printed; data; confirm + confirmWaitMs: question sent after the data.
     * Resolves { sent, before, after }: the first byte of each answer, or -1 without one.
     */
    private void send(PluginCall call) {
        String address = call.getString("address", "");
        if (!BluetoothAdapter.checkBluetoothAddress(address)) {
            call.reject("Not a Bluetooth address", "NOT_FOUND");
            return;
        }
        BluetoothDevice device = adapter().getRemoteDevice(address);
        if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
            call.reject("The printer is not paired", "NOT_FOUND");
            return;
        }
        BluetoothSocket socket = null;
        boolean connected = false;
        try {
            byte[] ask = bytes(call, "ask");
            byte[] data = bytes(call, "data");
            byte[] confirm = bytes(call, "confirm");
            socket = device.createRfcommSocketToServiceRecord(SERIAL_PORT);
            socket.connect();
            connected = true;
            LinkedBlockingQueue<Integer> answers = listen(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            int before = question(out, answers, ask, call.getInt("askWaitMs", 0));
            boolean send = before < 0 || !contains(bytes(call, "stop"), before);
            int after = -1;
            if (send) {
                for (int i = 0; i < data.length; i += CHUNK) out.write(data, i, Math.min(CHUNK, data.length - i));
                // closing right after writing loses what is still on its way: the wait for the answer is also what lets it finish
                after = question(out, answers, confirm, call.getInt("confirmWaitMs", 0));
            }
            JSObject r = new JSObject();
            r.put("sent", send);
            r.put("before", before);
            r.put("after", after);
            call.resolve(r);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            call.reject("Interrupted", "LOST", e);
        } catch (IOException | SecurityException | IllegalArgumentException e) {
            call.reject(String.valueOf(e.getMessage()), connected ? "LOST" : "NO_CONNECTION", e);
        } finally {
            close(socket);
        }
    }

    private static byte[] bytes(PluginCall call, String name) {
        return Base64.decode(call.getString(name, ""), Base64.DEFAULT);
    }

    private static boolean contains(byte[] list, int value) {
        for (byte b : list) if ((b & 0xff) == value) return true;
        return false;
    }

    private static int question(OutputStream out, LinkedBlockingQueue<Integer> answers, byte[] q, int waitMs)
        throws IOException, InterruptedException {
        answers.clear();
        out.write(q);
        out.flush();
        Integer b = answers.poll(waitMs, TimeUnit.MILLISECONDS);
        return b == null ? -1 : b;
    }

    /** A Bluetooth read has no time limit: it runs apart and ends when the socket is closed. */
    private static LinkedBlockingQueue<Integer> listen(InputStream in) {
        LinkedBlockingQueue<Integer> answers = new LinkedBlockingQueue<>();
        Thread t = new Thread(() -> {
            try {
                for (int b = in.read(); b >= 0; b = in.read()) answers.add(b);
            } catch (IOException e) {
                // the socket was closed
            }
        });
        t.setDaemon(true);
        t.start();
        return answers;
    }

    private static void close(BluetoothSocket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException e) {
            // already closed
        }
    }
}
