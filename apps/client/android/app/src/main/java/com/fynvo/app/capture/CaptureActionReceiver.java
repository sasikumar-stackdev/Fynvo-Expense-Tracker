package com.fynvo.app.capture;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import com.fynvo.app.widget.WidgetDataStore;
import org.json.JSONObject;

public class CaptureActionReceiver extends BroadcastReceiver {

    public static final String ACTION_SAVE = "com.fynvo.app.ACTION_CAPTURE_SAVE";
    public static final String ACTION_DISMISS = "com.fynvo.app.ACTION_CAPTURE_DISMISS";
    public static final String EXTRA_CAPTURE_ID = "capture_id";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String id = intent.getStringExtra(EXTRA_CAPTURE_ID);
        if (id == null || id.isEmpty()) return;

        if (ACTION_SAVE.equals(intent.getAction())) {
            JSONObject saved = CaptureConfigStore.updateItemResolution(context, id, "approved", null);
            AutoCapturePlugin.emitResolutionApplied(id, "approved", null);
            CaptureOverlayService.dismissIfShowing(id);
            if (saved != null) {
                WidgetDataStore.applyOptimisticCapture(
                    context,
                    saved.optString("type", "expense"),
                    saved.optLong("amountMinor", 0L),
                    -1
                );
                String amt = saved.optString("amountDisplay", "transaction");
                android.widget.Toast.makeText(
                    context.getApplicationContext(),
                    "Saved " + amt + " to Fynvo",
                    android.widget.Toast.LENGTH_SHORT
                ).show();
            }
            CaptureNotificationHelper.cancelNotification(context, id);
        } else if (ACTION_DISMISS.equals(intent.getAction())) {
            CaptureConfigStore.updateItemResolution(context, id, "dismissed", null);
            AutoCapturePlugin.emitResolutionApplied(id, "dismissed", null);
            CaptureOverlayService.dismissIfShowing(id);
            WidgetDataStore.adjustPendingCount(context, -1);
            CaptureNotificationHelper.cancelNotification(context, id);
        }
    }
}
