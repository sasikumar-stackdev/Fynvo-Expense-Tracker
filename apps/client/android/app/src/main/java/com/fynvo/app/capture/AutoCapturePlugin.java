package com.fynvo.app.capture;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.fynvo.app.widget.WidgetDataStore;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "AutoCapture",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class AutoCapturePlugin extends Plugin {

    private static WeakReference<AutoCapturePlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean appForegrounded = false;

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        appForegrounded = true;
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        activeInstance = new WeakReference<>(this);
        appForegrounded = true;
    }

    @Override
    protected void handleOnPause() {
        appForegrounded = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnStop() {
        appForegrounded = false;
        super.handleOnStop();
    }

    @Override
    protected void handleOnDestroy() {
        appForegrounded = false;
        activeInstance = new WeakReference<>(null);
        super.handleOnDestroy();
    }

    public static boolean isAppForegrounded() {
        return appForegrounded;
    }

    public static boolean emitLiveCapture(JSONObject item) {
        AutoCapturePlugin plugin = activeInstance.get();
        if (plugin == null || !appForegrounded) {
            return false;
        }
        try {
            Activity activity = plugin.getActivity();
            // Only treat as live in-app capture when Fynvo's window actually has focus;
            // if user switched to WhatsApp, notification shade, or split-screen, show the popup.
            if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
                return false;
            }
            JSObject payload = JSObject.fromJSONObject(item);
            plugin.notifyListeners("captureReceived", payload);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static void emitResolutionApplied(String id, String resolution, String categoryId) {
        emitResolutionApplied(id, resolution, categoryId, null, null, null);
    }

    public static void emitResolutionApplied(
        String id,
        String resolution,
        String categoryId,
        String accountId,
        String type,
        String note
    ) {
        AutoCapturePlugin plugin = activeInstance.get();
        if (plugin == null || id == null || id.isEmpty()) {
            return;
        }
        try {
            JSObject payload = new JSObject();
            payload.put("id", id);
            payload.put("resolution", resolution);
            if (categoryId != null && !categoryId.isEmpty()) payload.put("categoryId", categoryId);
            if (accountId != null && !accountId.isEmpty()) payload.put("accountId", accountId);
            if (type != null && !type.isEmpty()) payload.put("type", type);
            if (note != null && !note.trim().isEmpty()) payload.put("note", note.trim());
            plugin.notifyListeners("resolutionApplied", payload);
        } catch (Exception ignored) {}
    }

    public static boolean notifyShareCapture(String url) {
        AutoCapturePlugin plugin = activeInstance.get();
        if (plugin == null || !appForegrounded || url == null || url.isEmpty()) {
            return false;
        }
        JSObject payload = new JSObject();
        payload.put("url", url);
        plugin.notifyListeners("shareCapture", payload);
        return true;
    }

    @PluginMethod
    public void consumePendingShareUrl(PluginCall call) {
        String url = CaptureConfigStore.consumePendingShareUrl(getContext());
        JSObject res = new JSObject();
        res.put("url", url != null ? url : "");
        call.resolve(res);
    }

    @PluginMethod
    public void isAccessEnabled(PluginCall call) {
        Context ctx = getContext();
        JSObject result = buildPermissionStatus(ctx);
        result.put("enabled", CaptureConfigStore.isEnabled(ctx));
        call.resolve(result);
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        call.resolve(buildPermissionStatus(getContext()));
    }

    private JSObject buildPermissionStatus(Context ctx) {
        String enabledListeners = Settings.Secure.getString(
            ctx.getContentResolver(),
            "enabled_notification_listeners"
        );
        ComponentName componentName = new ComponentName(ctx, FynvoNotificationListener.class);
        boolean granted = enabledListeners != null && (
            enabledListeners.contains(componentName.flattenToString()) ||
            enabledListeners.contains(componentName.flattenToShortString())
        );

        boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx);
        boolean notifGranted = CaptureNotificationHelper.hasNotificationPermission(ctx);

        JSObject result = new JSObject();
        result.put("nativeSupported", true);
        result.put("granted", granted);
        result.put("overlayGranted", overlayGranted);
        result.put("notificationsGranted", notifGranted);
        result.put("smsGranted", false);
        result.put("batteryIgnored", true);
        return result;
    }

    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + ctx.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppDetailsSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + ctx.getPackageName())
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("notificationsGranted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        JSObject res = new JSObject();
        res.put("notificationsGranted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(res);
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        CaptureConfigStore.setEnabled(getContext(), enabled);

        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        boolean autoPost = Boolean.TRUE.equals(call.getBoolean("autoPost", false));
        boolean popupEnabled = Boolean.TRUE.equals(call.getBoolean("popupEnabled", true));
        String currencySymbol = call.getString("currencySymbol", "₹");
        int decimalPlaces = call.getInt("decimalPlaces", 2);
        JSArray categories = call.getArray("categories", new JSArray());
        JSArray accounts = call.getArray("accounts", new JSArray());
        JSArray merchantRules = call.getArray("merchantRules", new JSArray());
        String defaultAccountId = call.getString("defaultAccountId", "");

        CaptureConfigStore.saveConfig(
            getContext(),
            enabled,
            autoPost,
            popupEnabled,
            currencySymbol,
            decimalPlaces,
            categories != null ? categories.toString() : "[]",
            accounts != null ? accounts.toString() : "[]",
            defaultAccountId,
            merchantRules != null ? merchantRules.toString() : "[]"
        );
        call.resolve();
    }

    @PluginMethod
    public void drainQueue(PluginCall call) {
        Context ctx = getContext();
        JSONArray jsonArray = CaptureConfigStore.drainQueue(ctx);
        JSONArray resArray = CaptureConfigStore.consumeResolutions(ctx);
        String pendingEditId = CaptureConfigStore.consumePendingEditId(ctx);
        String pendingSplitId = CaptureConfigStore.consumePendingSplitId(ctx);

        JSArray items = new JSArray();
        for (int i = 0; i < jsonArray.length(); i++) {
            Object obj = jsonArray.opt(i);
            if (obj != null) {
                items.put(obj);
            }
        }

        JSArray resolutions = new JSArray();
        for (int i = 0; i < resArray.length(); i++) {
            Object obj = resArray.opt(i);
            if (obj != null) {
                resolutions.put(obj);
            }
        }

        JSObject result = new JSObject();
        result.put("items", items);
        result.put("resolutions", resolutions);
        if (pendingEditId != null && !pendingEditId.isEmpty()) {
            result.put("pendingEditId", pendingEditId);
        }
        if (pendingSplitId != null && !pendingSplitId.isEmpty()) {
            result.put("pendingSplitId", pendingSplitId);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void updateWidgetData(PluginCall call) {
        JSObject data = call.getData();
        WidgetDataStore.saveSnapshot(
            getContext(),
            data.getString("todayExpenseFormatted", "₹0"),
            data.getString("monthExpenseFormatted", "₹0"),
            data.getString("monthIncomeFormatted", "₹0"),
            data.getString("netWorthFormatted", "₹0"),
            data.getString("monthLabel", "This Month"),
            data.getInteger("pendingCount", 0),
            data.getString("currencySymbol", "₹"),
            data.getInteger("decimalPlaces", 2),
            data.optLong("todayExpenseMinor", 0L),
            data.optLong("monthExpenseMinor", 0L),
            data.optLong("monthIncomeMinor", 0L)
        );
        call.resolve();
    }
}
