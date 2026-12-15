package com.fynvo.app.capture;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public final class CaptureConfigStore {

    public static final String PREFS_NAME = "fynvo_auto_capture";
    public static final String KEY_ENABLED = "enabled";
    public static final String KEY_AUTO_POST = "auto_post";
    public static final String KEY_POPUP_ENABLED = "popup_enabled";
    public static final String KEY_CURRENCY_SYMBOL = "currency_symbol";
    public static final String KEY_DECIMAL_PLACES = "decimal_places";
    public static final String KEY_CATEGORIES = "categories_json";
    public static final String KEY_ACCOUNTS = "accounts_json";
    public static final String KEY_MERCHANT_RULES = "merchant_rules_json";
    public static final String KEY_DEFAULT_ACCOUNT_ID = "default_account_id";
    public static final String KEY_QUEUE = "queue";
    public static final String KEY_RESOLVED_MAP = "resolved_resolutions";
    public static final String KEY_PENDING_EDIT_ID = "pending_edit_id";
    public static final String KEY_PENDING_SPLIT_ID = "pending_split_id";
    public static final String KEY_PENDING_SHARE_URL = "pending_share_url";
    private static final String KEY_RECENT_DEDUPE = "recent_dedupe_map";
    private static final String KEY_RECENT_AMOUNT_DEDUPE = "recent_amount_dedupe_map";

    private static final int MAX_QUEUE_SIZE = 100;
    private static final long DEDUPE_WINDOW_MS = 45_000L;
    private static final long SAME_SOURCE_AMOUNT_DEDUPE_MS = 15_000L;
    private static final long CROSS_SOURCE_DEDUPE_MS = 120_000L;
    private static final long RESOLUTION_TTL_MS = 72L * 60L * 60L * 1000L;
    private static final Object LOCK = new Object();

    private CaptureConfigStore() {}

    public static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, false);
    }

    public static void setEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    public static boolean isAutoPost(Context ctx) {
        return prefs(ctx).getBoolean(KEY_AUTO_POST, false);
    }

    public static boolean isPopupEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_POPUP_ENABLED, true);
    }

    public static String getCurrencySymbol(Context ctx) {
        return prefs(ctx).getString(KEY_CURRENCY_SYMBOL, "₹");
    }

    public static int getDecimalPlaces(Context ctx) {
        return Math.max(0, prefs(ctx).getInt(KEY_DECIMAL_PLACES, 2));
    }

    public static JSONArray getCategories(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_CATEGORIES, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static JSONArray getAccounts(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_ACCOUNTS, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static String getDefaultAccountId(Context ctx) {
        return prefs(ctx).getString(KEY_DEFAULT_ACCOUNT_ID, "");
    }

    public static JSONArray getMerchantRules(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_MERCHANT_RULES, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static JSONObject matchMerchantRule(Context ctx, String haystackText) {
        if (haystackText == null || haystackText.trim().isEmpty()) return null;
        String lower = haystackText.replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
        String compactHaystack = lower.replaceAll("[^a-z0-9]", "");
        JSONArray rules = getMerchantRules(ctx);
        JSONObject bestRule = null;
        int bestLen = -1;
        int bestHits = -1;

        for (int i = 0; i < rules.length(); i++) {
            JSONObject rule = rules.optJSONObject(i);
            if (rule == null) continue;
            String pattern = rule.optString("matchPattern", "").replaceAll("\\s+", " ").trim().toLowerCase(Locale.ROOT);
            if (pattern.length() < 2) continue;
            String compactPattern = pattern.replaceAll("[^a-z0-9]", "");
            boolean matches = lower.contains(pattern)
                || (compactPattern.length() >= 4 && compactHaystack.contains(compactPattern));
            if (!matches) continue;

            int specificity = pattern.length();
            int hits = rule.optInt("hitCount", 0);
            if (specificity > bestLen || (specificity == bestLen && hits > bestHits)) {
                bestLen = specificity;
                bestHits = hits;
                bestRule = rule;
            }
        }
        return bestRule;
    }

    public static void saveConfig(
        Context ctx,
        boolean enabled,
        boolean autoPost,
        boolean popupEnabled,
        String currencySymbol,
        int decimalPlaces,
        String categoriesJson,
        String accountsJson,
        String defaultAccountId
    ) {
        saveConfig(ctx, enabled, autoPost, popupEnabled, currencySymbol, decimalPlaces, categoriesJson, accountsJson, defaultAccountId, null);
    }

    public static void saveConfig(
        Context ctx,
        boolean enabled,
        boolean autoPost,
        boolean popupEnabled,
        String currencySymbol,
        int decimalPlaces,
        String categoriesJson,
        String accountsJson,
        String defaultAccountId,
        String merchantRulesJson
    ) {
        SharedPreferences.Editor ed = prefs(ctx)
            .edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putBoolean(KEY_AUTO_POST, autoPost)
            .putBoolean(KEY_POPUP_ENABLED, popupEnabled)
            .putString(KEY_CURRENCY_SYMBOL, currencySymbol != null && !currencySymbol.isEmpty() ? currencySymbol : "₹")
            .putInt(KEY_DECIMAL_PLACES, Math.max(0, decimalPlaces))
            .putString(KEY_CATEGORIES, categoriesJson != null ? categoriesJson : "[]")
            .putString(KEY_ACCOUNTS, accountsJson != null ? accountsJson : "[]")
            .putString(KEY_DEFAULT_ACCOUNT_ID, defaultAccountId != null ? defaultAccountId : "");
        if (merchantRulesJson != null) {
            ed.putString(KEY_MERCHANT_RULES, merchantRulesJson);
        }
        ed.apply();
    }

    public static void setPendingEditId(Context ctx, String id) {
        prefs(ctx).edit().putString(KEY_PENDING_EDIT_ID, id != null ? id : "").apply();
    }

    public static String consumePendingEditId(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        String id = sp.getString(KEY_PENDING_EDIT_ID, "");
        if (id != null && !id.isEmpty()) {
            sp.edit().remove(KEY_PENDING_EDIT_ID).apply();
            return id;
        }
        return "";
    }

    public static void setPendingSplitId(Context ctx, String id) {
        prefs(ctx).edit().putString(KEY_PENDING_SPLIT_ID, id != null ? id : "").apply();
    }

    public static String consumePendingSplitId(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        String id = sp.getString(KEY_PENDING_SPLIT_ID, "");
        if (id != null && !id.isEmpty()) {
            sp.edit().remove(KEY_PENDING_SPLIT_ID).apply();
            return id;
        }
        return "";
    }

    public static void setPendingShareUrl(Context ctx, String url) {
        prefs(ctx).edit().putString(KEY_PENDING_SHARE_URL, url != null ? url : "").apply();
    }

    public static String consumePendingShareUrl(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String url = sp.getString(KEY_PENDING_SHARE_URL, "");
            if (url != null && !url.isEmpty()) {
                sp.edit().remove(KEY_PENDING_SHARE_URL).apply();
                return url;
            }
            return "";
        }
    }

    /**
     * Prevents duplicate captures when the same notification updates rapidly (45s / 15s) or when
     * multiple apps (e.g. GPay + Bank SMS + Bank app) post the same payment within 2 minutes.
     */
    public static boolean isRecentDuplicate(Context ctx, String type, long amountMinor, String rawText) {
        return isRecentDuplicate(ctx, "", type, amountMinor, rawText);
    }

    public static boolean isRecentDuplicate(
        Context ctx,
        String sourcePackage,
        String type,
        long amountMinor,
        String rawText
    ) {
        String digits = rawText == null ? "" : rawText.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        if (digits.length() > 36) digits = digits.substring(0, 36);
        String key = type + "|" + amountMinor + "|" + digits.hashCode();
        String amtKey = type + "|" + amountMinor;
        String pkg = sourcePackage != null ? sourcePackage : "";
        long now = System.currentTimeMillis();

        synchronized (LOCK) {
            try {
                SharedPreferences sp = prefs(ctx);
                JSONObject map = new JSONObject(sp.getString(KEY_RECENT_DEDUPE, "{}"));
                long lastTs = map.optLong(key, 0L);
                if (lastTs > 0L && (now - lastTs) < DEDUPE_WINDOW_MS) {
                    return true;
                }

                JSONObject amtMap = new JSONObject(sp.getString(KEY_RECENT_AMOUNT_DEDUPE, "{}"));
                Object prevAmtObj = amtMap.opt(amtKey);
                if (prevAmtObj instanceof JSONObject) {
                    JSONObject prevEntry = (JSONObject) prevAmtObj;
                    long lastAmtTs = prevEntry.optLong("ts", 0L);
                    String lastPkg = prevEntry.optString("pkg", "");
                    long windowMs = (!pkg.isEmpty() && pkg.equals(lastPkg))
                        ? SAME_SOURCE_AMOUNT_DEDUPE_MS
                        : CROSS_SOURCE_DEDUPE_MS;
                    if (lastAmtTs > 0L && (now - lastAmtTs) < windowMs) {
                        return true;
                    }
                } else if (prevAmtObj instanceof Number) {
                    long lastAmtTs = ((Number) prevAmtObj).longValue();
                    if (lastAmtTs > 0L && (now - lastAmtTs) < CROSS_SOURCE_DEDUPE_MS) {
                        return true;
                    }
                }

                // Prune expired entries
                JSONObject cleaned = new JSONObject();
                JSONArray names = map.names();
                if (names != null) {
                    for (int i = 0; i < names.length(); i++) {
                        String k = names.optString(i);
                        long ts = map.optLong(k, 0L);
                        if ((now - ts) < DEDUPE_WINDOW_MS) {
                            cleaned.put(k, ts);
                        }
                    }
                }
                cleaned.put(key, now);

                JSONObject cleanedAmt = new JSONObject();
                JSONArray amtNames = amtMap.names();
                if (amtNames != null) {
                    for (int i = 0; i < amtNames.length(); i++) {
                        String k = amtNames.optString(i);
                        Object v = amtMap.opt(k);
                        long ts = v instanceof JSONObject
                            ? ((JSONObject) v).optLong("ts", 0L)
                            : (v instanceof Number ? ((Number) v).longValue() : 0L);
                        if ((now - ts) < CROSS_SOURCE_DEDUPE_MS) {
                            cleanedAmt.put(k, v);
                        }
                    }
                }
                JSONObject newAmtEntry = new JSONObject();
                newAmtEntry.put("ts", now);
                newAmtEntry.put("pkg", pkg);
                cleanedAmt.put(amtKey, newAmtEntry);

                sp.edit()
                    .putString(KEY_RECENT_DEDUPE, cleaned.toString())
                    .putString(KEY_RECENT_AMOUNT_DEDUPE, cleanedAmt.toString())
                    .apply();
                return false;
            } catch (Exception ignored) {
                return false;
            }
        }
    }

    public static void enqueueItem(Context ctx, JSONObject entry) {
        synchronized (LOCK) {
            try {
                SharedPreferences sp = prefs(ctx);
                JSONArray array = new JSONArray(sp.getString(KEY_QUEUE, "[]"));
                array.put(entry);

                if (array.length() > MAX_QUEUE_SIZE) {
                    JSONArray trimmed = new JSONArray();
                    for (int i = array.length() - MAX_QUEUE_SIZE; i < array.length(); i++) {
                        trimmed.put(array.get(i));
                    }
                    array = trimmed;
                }

                sp.edit().putString(KEY_QUEUE, array.toString()).apply();
            } catch (Exception ignored) {
                // Keep service safe on corrupt queue state.
            }
        }
    }

    public static JSONObject findItem(Context ctx, String id) {
        if (id == null || id.isEmpty()) return null;
        synchronized (LOCK) {
            try {
                JSONArray array = new JSONArray(prefs(ctx).getString(KEY_QUEUE, "[]"));
                for (int i = array.length() - 1; i >= 0; i--) {
                    JSONObject obj = array.optJSONObject(i);
                    if (obj != null && id.equals(obj.optString("id"))) {
                        return obj;
                    }
                }
            } catch (Exception ignored) {}
        }
        return null;
    }

    public static JSONObject updateItemResolution(Context ctx, String id, String resolution, String categoryId) {
        return updateItemResolution(ctx, id, resolution, categoryId, null, null, null);
    }

    public static JSONObject updateItemResolution(
        Context ctx,
        String id,
        String resolution,
        String categoryId,
        String accountId,
        String type,
        String note
    ) {
        if (id == null || id.isEmpty()) return null;
        synchronized (LOCK) {
            try {
                SharedPreferences sp = prefs(ctx);
                JSONArray array = new JSONArray(sp.getString(KEY_QUEUE, "[]"));
                JSONObject updated = null;
                boolean foundInQueue = false;
                for (int i = array.length() - 1; i >= 0; i--) {
                    JSONObject obj = array.optJSONObject(i);
                    if (obj != null && id.equals(obj.optString("id"))) {
                        if (resolution != null && !resolution.isEmpty()) {
                            obj.put("resolution", resolution);
                        }
                        if (categoryId != null && !categoryId.isEmpty()) {
                            obj.put("categoryId", categoryId);
                        }
                        if (accountId != null && !accountId.isEmpty()) {
                            obj.put("accountId", accountId);
                        }
                        if (type != null && !type.isEmpty()) {
                            obj.put("type", type);
                        }
                        if (note != null && !note.trim().isEmpty()) {
                            obj.put("note", note.trim());
                            obj.put("merchant", note.trim());
                        }
                        array.put(i, obj);
                        updated = obj;
                        foundInQueue = true;
                        break;
                    }
                }

                // Always persist a resolution record even if the queue was already drained into WebView,
                // so pending drafts in the app still reflect Save / Dismiss from overlays or notifications.
                long now = System.currentTimeMillis();
                JSONObject resMap = new JSONObject(sp.getString(KEY_RESOLVED_MAP, "{}"));
                if (!foundInQueue && resolution != null && !resolution.isEmpty()) {
                    JSONObject entry = new JSONObject();
                    entry.put("id", id);
                    entry.put("resolution", resolution);
                    if (categoryId != null && !categoryId.isEmpty()) entry.put("categoryId", categoryId);
                    if (accountId != null && !accountId.isEmpty()) entry.put("accountId", accountId);
                    if (type != null && !type.isEmpty()) entry.put("type", type);
                    if (note != null && !note.trim().isEmpty()) entry.put("note", note.trim());
                    entry.put("ts", now);
                    resMap.put(id, entry);
                }

                sp.edit()
                    .putString(KEY_QUEUE, array.toString())
                    .putString(KEY_RESOLVED_MAP, pruneResolutionMap(resMap, now).toString())
                    .apply();
                return updated;
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    public static JSONArray consumeResolutions(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String raw = sp.getString(KEY_RESOLVED_MAP, "{}");
            sp.edit().remove(KEY_RESOLVED_MAP).apply();
            JSONArray out = new JSONArray();
            try {
                JSONObject map = new JSONObject(raw);
                JSONArray keys = map.names();
                if (keys != null) {
                    for (int i = 0; i < keys.length(); i++) {
                        JSONObject val = map.optJSONObject(keys.optString(i));
                        if (val != null) {
                            out.put(val);
                        }
                    }
                }
            } catch (Exception ignored) {}
            return out;
        }
    }

    private static JSONObject pruneResolutionMap(JSONObject map, long now) {
        JSONObject out = new JSONObject();
        try {
            JSONArray names = map.names();
            if (names != null) {
                for (int i = 0; i < names.length(); i++) {
                    String k = names.optString(i);
                    JSONObject v = map.optJSONObject(k);
                    if (v != null && (now - v.optLong("ts", now)) < RESOLUTION_TTL_MS) {
                        out.put(k, v);
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    public static JSONArray drainQueue(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences sp = prefs(ctx);
            String raw = sp.getString(KEY_QUEUE, "[]");
            sp.edit().putString(KEY_QUEUE, "[]").apply();
            try {
                return new JSONArray(raw);
            } catch (Exception e) {
                return new JSONArray();
            }
        }
    }
}
