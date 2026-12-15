package com.fynvo.app.capture;

import android.app.Notification;
import android.content.ComponentName;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

public class FynvoNotificationListener extends NotificationListenerService {

    public static final String PREFS_NAME = CaptureConfigStore.PREFS_NAME;
    public static final String KEY_ENABLED = CaptureConfigStore.KEY_ENABLED;
    public static final String KEY_QUEUE = CaptureConfigStore.KEY_QUEUE;

    private static final Set<String> IGNORED_PACKAGES = new HashSet<>(Arrays.asList(
        "com.fynvo.tracker",
        "android",
        "com.android.systemui",
        "com.android.providers.downloads",
        "com.android.providers.media",
        "com.android.vending",
        "com.android.settings",
        "com.google.android.dialer",
        "com.google.android.deskclock",
        // Chat, social, browser & media apps produce false positives ("sent 500", "paid?", price ads)
        "com.whatsapp",
        "com.whatsapp.w4b",
        "org.telegram.messenger",
        "org.thoughtcrime.securesms",
        "com.instagram.android",
        "com.facebook.orca",
        "com.facebook.katana",
        "com.snapchat.android",
        "com.twitter.android",
        "com.linkedin.android",
        "com.discord",
        "com.Slack",
        "com.microsoft.teams",
        "com.android.chrome",
        "org.mozilla.firefox",
        "com.sec.android.app.sbrowser",
        "com.opera.browser",
        "com.brave.browser",
        "com.google.android.youtube",
        "com.spotify.music",
        "com.netflix.mediaclient"
    ));

    private static final Set<String> UPI_AND_BANK_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.apps.nbu.paisa.user", // Google Pay (India)
        "com.phonepe.app",                       // PhonePe
        "net.one97.paytm",                       // Paytm
        "in.org.npci.upiapp",                    // BHIM
        "com.dreamplug.androidapp",              // CRED
        "in.amazon.mShop.android.shopping",      // Amazon Pay
        "com.mobikwik_new",                      // MobiKwik
        "com.freecharge.android",                // Freecharge
        "com.bajajfinserv.app",                  // Bajaj Finserv
        "money.super.payments",                  // Super.money
        "com.naviapp",                           // Navi UPI
        "com.snapwork.hdfc",                     // HDFC Bank
        "com.csam.icici.bank.imobile",           // ICICI iMobile
        "com.sbi.lotusintouch",                  // SBI YONO
        "com.axis.mobile",                       // Axis Mobile
        "com.msf.kbank.mobile",                  // Kotak
        "com.rblbank.mobank",                    // RBL MoBank
        "com.idfcfirstbank.optimus",             // IDFC First
        "com.indusind.indusmobile",              // IndusInd
        "com.federalbank.fedmobile",             // FedMobile
        "com.bankofbaroda.mconnect",             // Bank of Baroda
        "com.money2me.jupiter",                  // Jupiter
        "com.epifi.paisa",                       // Fi Money
        "indwin.c3.shareapp"                     // Slice
    ));

    private static final Set<String> SMS_APP_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging",     // Google Messages
        "com.samsung.android.messaging",         // Samsung Messages
        "com.oplus.mms",                         // OnePlus / ColorOS Messages
        "com.coloros.mms",                       // ColorOS Messages
        "com.miui.mms",                          // Xiaomi / MIUI Messages
        "com.xiaomi.mms",                        // Xiaomi Messages
        "com.android.mms",                       // Stock / AOSP SMS
        "com.truecaller",                        // Truecaller SMS
        "com.truecaller.tc",                     // Truecaller variant
        "com.microsoft.android.smsorganizer",    // Microsoft SMS Organizer
        "com.textra",                            // Textra SMS
        "org.smssecure.smssecure",               // Silence SMS
        "com.sonyericsson.conversations",        // Sony Messages
        "com.motorola.messaging"                 // Motorola Messages
    ));

    private static final Set<String> IGNORED_CATEGORIES = new HashSet<>(Arrays.asList(
        Notification.CATEGORY_PROMO,
        Notification.CATEGORY_RECOMMENDATION,
        Notification.CATEGORY_SOCIAL,
        Notification.CATEGORY_PROGRESS,
        Notification.CATEGORY_CALL,
        Notification.CATEGORY_ALARM,
        Notification.CATEGORY_TRANSPORT,
        Notification.CATEGORY_STATUS,
        Notification.CATEGORY_ERROR,
        Notification.CATEGORY_SERVICE
    ));

    private static final Pattern PROMO_SENDER_PATTERN = Pattern.compile("^[A-Z]{2}-[A-Z0-9]{2,12}-P$");
    private static final Pattern SUMMARY_COUNT_PATTERN = Pattern.compile(
        "^\\d+\\s+(?:new\\s+|unread\\s+)?messages?(?:\\s+from.*)?$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern CURRENCY_PATTERN = Pattern.compile("(?:₹|\\brs\\.?|\\binr\\b)", Pattern.CASE_INSENSITIVE);
    private static final Pattern TXN_VERB_PATTERN = Pattern.compile(
        "\\b(?:debited|credited|paid|spent|received|withdrawn|deducted|deposited|refund(?:ed)?|cashback|sent)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern FINANCIAL_CONTEXT_PATTERN = Pattern.compile(
        "\\b(?:a/c|acct|account|upi|utr|rrn|neft|imps|rtgs|vpa|debited|credited|withdrawn|payment\\s+of|spent\\s+on|balance|to\\s+[a-z0-9]|from\\s+[a-z0-9]|via\\s+[a-z0-9])\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern WRAPPER_PREFIX_NOISE = Pattern.compile(
        "(?:\\bverified\\s+(?:business|merchant|caller)\\b|\\bverified\\s+by\\s+truecaller\\b|\\bspam\\s+protection\\b|\\[\\s*truecaller\\s*\\]|\\btruecaller\\b\\s*[:\\-•|]?)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern GENERIC_SMS_APP_TITLE = Pattern.compile(
        "^(?:truecaller|messages?|sms\\s+organizer|spam\\s+protection|verified\\s+business)$",
        Pattern.CASE_INSENSITIVE
    );

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            requestRebind(new ComponentName(this, FynvoNotificationListener.class));
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        if (!CaptureConfigStore.isEnabled(this)) return;

        String pkg = sbn.getPackageName();
        if (pkg == null || getPackageName().equals(pkg) || IGNORED_PACKAGES.contains(pkg)) {
            return;
        }

        Notification notification = sbn.getNotification();
        if (notification == null || notification.extras == null) {
            return;
        }
        if ((notification.flags & Notification.FLAG_ONGOING_EVENT) != 0) {
            return;
        }
        if ((notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0) {
            return;
        }
        if (notification.category != null && IGNORED_CATEGORIES.contains(notification.category)) {
            return;
        }

        Bundle extras = notification.extras;
        if (extras.getInt(Notification.EXTRA_PROGRESS_MAX, 0) > 0) {
            return;
        }

        String title = readCharSequence(extras, Notification.EXTRA_TITLE);
        String titleBig = readCharSequence(extras, Notification.EXTRA_TITLE_BIG);
        if (!titleBig.isEmpty() && titleBig.length() > title.length()) {
            title = titleBig;
        }
        String bigText = readCharSequence(extras, Notification.EXTRA_BIG_TEXT);
        String bodyText = readCharSequence(extras, Notification.EXTRA_TEXT);
        String joinedLinesText = readJoinedTextLines(extras);
        String messagingText = readJoinedMessagingStyleText(extras);
        String subText = readCharSequence(extras, Notification.EXTRA_SUB_TEXT);
        String tickerText = notification.tickerText != null ? notification.tickerText.toString().trim() : "";

        // Pick the richest body candidate across MessagingStyle, BigText, InboxStyle textLines, Text, and tickerText
        String mainBody = pickBestBody(messagingText, bigText, joinedLinesText, bodyText, tickerText);
        mainBody = WRAPPER_PREFIX_NOISE.matcher(mainBody).replaceAll(" ").replaceAll("\\s+", " ").trim();
        String cleanTitle = WRAPPER_PREFIX_NOISE.matcher(title).replaceAll(" ").replaceAll("\\s+", " ").trim();

        if (mainBody.isEmpty() || SUMMARY_COUNT_PATTERN.matcher(mainBody).matches()) {
            return;
        }
        if (PROMO_SENDER_PATTERN.matcher(cleanTitle.toUpperCase(Locale.ROOT)).matches()) {
            return;
        }

        boolean skipTitlePrefix = cleanTitle.isEmpty()
            || GENERIC_SMS_APP_TITLE.matcher(cleanTitle).matches()
            || mainBody.toLowerCase(Locale.ROOT).startsWith(cleanTitle.toLowerCase(Locale.ROOT));
        String combinedRaw = skipTitlePrefix ? mainBody : (cleanTitle + " " + mainBody);
        if (combinedRaw.length() < 12 && !subText.isEmpty()) {
            combinedRaw = combinedRaw + " " + subText;
        }
        String combined = combinedRaw.replaceAll("\\s+", " ").trim();
        if (combined.length() < 8) {
            return;
        }

        boolean hasCurrency = CURRENCY_PATTERN.matcher(combined).find();
        boolean hasTxnVerb = TXN_VERB_PATTERN.matcher(combined).find();

        if (!hasTxnVerb) {
            return;
        }

        if (UPI_AND_BANK_PACKAGES.contains(pkg)) {
            // Known UPI/banking apps: allow either explicit currency OR financial verb like "Paid 250 to Merchant"
        } else if (SMS_APP_PACKAGES.contains(pkg)) {
            // SMS notifications must contain a currency symbol/code and bank/txn verb to avoid conversational dummy numbers
            if (!hasCurrency) {
                return;
            }
        } else {
            // Other third-party apps must include currency AND explicit banking/UPI/payee context
            if (!hasCurrency || !FINANCIAL_CONTEXT_PATTERN.matcher(combined).find()) {
                return;
            }
        }

        CapturePipeline.handleIncomingText(this, pkg, cleanTitle, combined, sbn.getPostTime());
    }

    private static String pickBestBody(String... candidates) {
        String best = "";
        int bestScore = -1;
        for (String cand : candidates) {
            if (cand == null) continue;
            String trimmed = cand.trim();
            if (trimmed.isEmpty() || SUMMARY_COUNT_PATTERN.matcher(trimmed).matches()) continue;
            int score = Math.min(trimmed.length(), 400);
            if (CURRENCY_PATTERN.matcher(trimmed).find()) score += 500;
            if (TXN_VERB_PATTERN.matcher(trimmed).find()) score += 500;
            if (score > bestScore) {
                bestScore = score;
                best = trimmed;
            }
        }
        return best;
    }

    private static String readCharSequence(Bundle extras, String key) {
        CharSequence cs = extras.getCharSequence(key);
        return cs != null ? cs.toString().trim() : "";
    }

    private static String readJoinedTextLines(Bundle extras) {
        CharSequence[] textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (textLines == null || textLines.length == 0) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (CharSequence line : textLines) {
            if (line == null) continue;
            String s = line.toString().trim();
            if (s.isEmpty() || SUMMARY_COUNT_PATTERN.matcher(s).matches()) continue;
            if (sb.length() > 0) sb.append('\n');
            sb.append(s);
        }
        return sb.toString().trim();
    }

    @SuppressWarnings("deprecation")
    private static String readJoinedMessagingStyleText(Bundle extras) {
        Parcelable[] messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
        if (messages == null || messages.length == 0) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (Parcelable p : messages) {
            if (!(p instanceof Bundle)) continue;
            Bundle msgBundle = (Bundle) p;
            CharSequence text = msgBundle.getCharSequence("text");
            if (text == null) continue;
            String s = text.toString().trim();
            if (s.isEmpty()) continue;
            if (sb.length() > 0) sb.append('\n');
            sb.append(s);
        }
        return sb.toString().trim();
    }
}
