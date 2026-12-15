package com.fynvo.app.capture;

import android.content.Context;
import android.os.Build;
import android.provider.Settings;
import com.fynvo.app.widget.WidgetDataStore;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

public final class CapturePipeline {

    private CapturePipeline() {}

    public static void handleIncomingText(
        Context ctx,
        String sourcePackage,
        String title,
        String combinedText,
        long postTimeMs
    ) {
        Context appCtx = ctx.getApplicationContext();
        if (!CaptureConfigStore.isEnabled(appCtx)) {
            return;
        }
        if (combinedText == null || combinedText.trim().isEmpty()) {
            return;
        }

        String currencySymbol = CaptureConfigStore.getCurrencySymbol(appCtx);
        int decimalPlaces = CaptureConfigStore.getDecimalPlaces(appCtx);
        JSONArray categories = CaptureConfigStore.getCategories(appCtx);

        NativeAlertParser.ParsedAlert parsed = NativeAlertParser.parse(
            combinedText,
            currencySymbol,
            decimalPlaces,
            categories
        );
        if (parsed == null) {
            return;
        }

        if (CaptureConfigStore.isRecentDuplicate(appCtx, sourcePackage, parsed.type, parsed.amountMinor, combinedText)) {
            return;
        }

        try {
            String merchant = parsed.merchant;
            String categoryId = parsed.categoryId;
            String categoryName = parsed.categoryName;
            String accountId = "";

            String ruleHaystack = (title != null ? title : "") + " " + combinedText + " " + (merchant != null ? merchant : "");
            JSONObject matchedRule = CaptureConfigStore.matchMerchantRule(appCtx, ruleHaystack);
            if (matchedRule != null) {
                String cleanName = matchedRule.optString("cleanName", "").trim();
                if (!cleanName.isEmpty()) {
                    merchant = cleanName;
                }
                String ruleCatId = matchedRule.optString("categoryId", "").trim();
                if (!ruleCatId.isEmpty() && categories != null) {
                    for (int i = 0; i < categories.length(); i++) {
                        JSONObject cat = categories.optJSONObject(i);
                        if (cat != null && ruleCatId.equals(cat.optString("id")) && parsed.type.equals(cat.optString("type"))) {
                            categoryId = ruleCatId;
                            categoryName = cat.optString("name", categoryName);
                            break;
                        }
                    }
                }
                String ruleAccId = matchedRule.optString("accountId", "").trim();
                if (!ruleAccId.isEmpty()) {
                    accountId = ruleAccId;
                }
            }

            long ts = postTimeMs > 0 ? postTimeMs : System.currentTimeMillis();
            String itemId = UUID.randomUUID().toString();
            JSONObject entry = new JSONObject();
            entry.put("id", itemId);
            entry.put("packageName", sourcePackage != null ? sourcePackage : "");
            entry.put("title", title != null ? title : "");
            entry.put("text", combinedText);
            entry.put("timestamp", ts);
            entry.put("amountMinor", parsed.amountMinor);
            entry.put("amountDisplay", parsed.amountDisplay);
            entry.put("type", parsed.type);
            entry.put("merchant", merchant);
            entry.put("categoryId", categoryId);
            entry.put("categoryName", categoryName);
            if (!accountId.isEmpty()) {
                entry.put("accountId", accountId);
            }
            entry.put("resolution", "pending");

            CaptureConfigStore.enqueueItem(appCtx, entry);

            if (AutoCapturePlugin.emitLiveCapture(entry)) {
                return;
            }

            if (CaptureConfigStore.isAutoPost(appCtx)) {
                WidgetDataStore.applyOptimisticCapture(appCtx, parsed.type, parsed.amountMinor, 0);
                return;
            }

            WidgetDataStore.adjustPendingCount(appCtx, 1);

            if (CaptureConfigStore.isPopupEnabled(appCtx)) {
                boolean canOverlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(appCtx);
                if (canOverlay) {
                    CaptureOverlayService.show(appCtx, itemId, entry);
                } else {
                    CaptureNotificationHelper.showConfirmationNotification(appCtx, entry);
                }
            }
        } catch (Exception ignored) {
            // Keep capture pipeline fault-tolerant.
        }
    }
}
