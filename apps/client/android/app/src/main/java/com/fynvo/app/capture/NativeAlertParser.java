package com.fynvo.app.capture;

import java.text.NumberFormat;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class NativeAlertParser {

    private static final Pattern AMOUNT_PREFIX = Pattern.compile(
        "(?:₹|\\brs\\.?|\\binr\\.?)\\s*([1-9][\\d,]*(?:\\.\\d{1,2})?|0\\.\\d{1,2})",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern AMOUNT_SUFFIX = Pattern.compile(
        "([1-9][\\d,]*(?:\\.\\d{1,2})?)\\s*(?:rs\\.?|inr\\.?)(?!\\w)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern AMOUNT_AFTER_VERB = Pattern.compile(
        "\\b(?:debited|credited|paid|spent|withdrawn|deducted)\\s+(?:by|of|for|amt)?\\s*([1-9][\\d,]*(?:\\.\\d{1,2})?)(?!\\s*(?:%|gb|mb|kb|tb|items?|days?|hrs?|min|sec|msgs?|messages?|photos?|files?|km|x|\\/|:|am|pm|st|nd|rd|th)\\b)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern STRICT_IGNORE = Pattern.compile(
        "(?:^|\\s)[A-Z]{2}-[A-Z0-9]{2,12}-P\\b|\\botp\\b|one[\\s-]*time[\\s-]*password|verification[\\s-]*code|\\bdo\\s+not\\s+share\\b|"
            + "\\brequest(?:ed)?\\s+money\\b|\\bcollect\\s+request\\b|"
            + "\\bwill\\s+be\\s+debited\\b|\\btotal\\s+(?:amount\\s+)?due\\b|\\bminimum\\s+(?:amount\\s+)?due\\b|"
            + "\\bstatement\\s+(?:is\\s+)?generated\\b|\\binsufficient\\s+bal|"
            + "\\b(?:transaction|payment|txn)\\s+(?:has\\s+)?(?:failed|declined|unsuccessful)\\b|"
            + "\\b(?:out\\s+for\\s+delivery|arriving\\s+today|order\\s+(?:shipped|dispatched|delivered)|track\\s+(?:your\\s+)?(?:package|order))\\b|"
            + "\\b(?:payment\\s+reminder|pay\\s+before|due\\s+(?:on|today|tomorrow)|upcoming\\s+(?:emi|bill|autopay)|mandate\\s+(?:created|active)|autopay\\s+(?:scheduled|paused))\\b|"
            + "\\b(?:battery\\s+(?:charged|low|full)|fully\\s+charged|\\d+\\s*%\\s*charged|charging\\s+\\d+\\s*%)\\b|"
            + "\\b(?:processing\\s+payment|initiating\\s+payment|\\d+\\s+(?:new|unread)\\s+messages?)\\b|"
            + "\\b(?:price(?:s)?\\s+(?:just\\s+)?drop(?:ped)?|price(?:s)?\\s+start(?:ing)?|shop\\s+now|buy\\s+now|order\\s+now|grab\\s+(?:it\\s+)?now|apply\\s+now|pre[\\s-]*approved|win\\s+up\\s+to|earn\\s+up\\s+to|avail\\s+(?:a\\s+)?loan|flash\\s+sale|limited\\s+time\\s+offer)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern BALANCE_SEGMENT = Pattern.compile(
        "\\b(?:avl\\.?|available|curr\\.?|closing|clear)\\s+(?:bal(?:ance)?|lmt|limit)[^.]*",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern NOISE_NUMBER_SEGMENT = Pattern.compile(
        "(?:\\b(?:upi\\s*ref|ref\\.?\\s*(?:no|id|#)?|utr|rrn|txn\\s*(?:id|no|#)?|order\\s*(?:id|no|#)?|invoice\\s*(?:no|#)?|card\\s*(?:ending|no)|a\\/c|acct)\\s*[:#-]?\\s*[a-z0-9*x-]{3,}|\\b\\d{1,2}[\\/-]\\d{1,2}[\\/-]\\d{2,4}\\b|\\b\\d{1,3}(?:\\.\\d+)?\\s*%)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern CARD_OR_LIMIT_LABEL = Pattern.compile(
        "\\b(?:credit|debit)\\s+(?:card|limit|score)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern EXPENSE_VERBS = Pattern.compile(
        "\\b(?:debited|debit|spent|paid|sent|withdrawn|purchase|charged|deducted|payment\\s+of|auto-?debit)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern INCOME_VERBS = Pattern.compile(
        "\\b(?:credited|credit|received|refund(?:ed)?|cashback|salary|deposited|added\\s+to)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern WRAPPER_NOISE_SEGMENT = Pattern.compile(
        "\\b(?:verified\\s+(?:business|merchant|caller)|verified\\s+by\\s+truecaller|spam\\s+protection|not\\s+you\\?\\s*call[^.]*|sms\\s+block\\s+upi[^.]*|call\\s+1800[\\d-]+[^.]*)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final List<Pattern> ORDERED_MERCHANT_PATTERNS = Arrays.asList(
        Pattern.compile("(?:paid\\s+to|sent\\s+to|trf\\s+to|\\bto)\\s+([A-Za-z0-9@&._\\- ]{2,40}?)(?=\\s+(?:via|using|from|on|for|ref|refno|upi|a\\/c|acct|avl|not\\s+you|\\.)|$)", Pattern.CASE_INSENSITIVE),
        Pattern.compile("(?:info\\s*:?\\s*(?:upi|imps|neft)\\/(?:[0-9]+\\/)?([A-Za-z0-9@&._\\- ]{2,40}?)(?=\\/|$))", Pattern.CASE_INSENSITIVE),
        Pattern.compile("\\bvpa\\s+([A-Za-z0-9._-]+@[A-Za-z0-9]+)", Pattern.CASE_INSENSITIVE),
        Pattern.compile("(?:\\bat\\b|\\bmerchant\\b)\\s+([A-Za-z0-9@&._\\- ]{2,40}?)(?=\\s+(?:via|using|from|on|for|ref|refno|upi|a\\/c|acct|avl|\\.)|$)", Pattern.CASE_INSENSITIVE),
        Pattern.compile("(?:\\bfrom\\b)\\s+([A-Za-z0-9@&._\\- ]{2,40}?)(?=\\s+(?:via|using|into|on|for|ref|refno|upi|a\\/c|acct|avl|\\.)|$)", Pattern.CASE_INSENSITIVE)
    );

    private static final Pattern NOISE_MERCHANT_CANDIDATE = Pattern.compile(
        "^(?:bank|a/c|acct|x+\\d+|xxxx|\\*+\\d+|your|account|card|upi|truecaller|messages?|sms\\s*organizer|verified\\s*(?:business|merchant|caller)|block\\s*upi|1?800[\\d-]+)$|\\b(?:bank|a\\/c|acct|account)\\b|\\d{1,2}:\\d{2}(?:\\s*(?:am|pm))?",
        Pattern.CASE_INSENSITIVE
    );

    private static final List<String[]> KEYWORD_HINTS = Arrays.asList(
        new String[] { "swiggy", "food" },
        new String[] { "zomato", "food" },
        new String[] { "restaurant", "food" },
        new String[] { "cafe", "food" },
        new String[] { "coffee", "food" },
        new String[] { "blinkit", "grocer" },
        new String[] { "zepto", "grocer" },
        new String[] { "bigbasket", "grocer" },
        new String[] { "uber", "transport" },
        new String[] { "ola", "transport" },
        new String[] { "rapido", "transport" },
        new String[] { "metro", "transport" },
        new String[] { "petrol", "transport" },
        new String[] { "fuel", "transport" },
        new String[] { "amazon", "shopping" },
        new String[] { "flipkart", "shopping" },
        new String[] { "myntra", "shopping" },
        new String[] { "electric", "bills" },
        new String[] { "airtel", "bills" },
        new String[] { "jio", "bills" },
        new String[] { "recharge", "bills" },
        new String[] { "rent", "home" },
        new String[] { "netflix", "entertainment" },
        new String[] { "spotify", "entertainment" },
        new String[] { "pharmacy", "health" },
        new String[] { "apollo", "health" },
        new String[] { "salary", "salary" },
        new String[] { "refund", "refund" },
        new String[] { "cashback", "awards" }
    );

    private NativeAlertParser() {}

    public static ParsedAlert parse(String text, String currencySymbol, int decimalPlaces, JSONArray categories) {
        if (text == null) return null;
        String cleanText = text.replaceAll("\\s+", " ").trim();
        if (cleanText.isEmpty() || STRICT_IGNORE.matcher(cleanText).find()) {
            return null;
        }

        // Mask "Credit Card" / "Debit Card" labels so "Credit Card spent Rs 500" isn't treated as income.
        String textForVerbs = CARD_OR_LIMIT_LABEL.matcher(cleanText).replaceAll(" ");
        Matcher expMatcher = EXPENSE_VERBS.matcher(textForVerbs);
        Matcher incMatcher = INCOME_VERBS.matcher(textForVerbs);
        boolean hasExpense = expMatcher.find();
        boolean hasIncome = incMatcher.find();

        // Always require an explicit financial verb so non-transaction alerts never turn into dummy records.
        if (!hasExpense && !hasIncome) {
            return null;
        }

        String textForAmount = BALANCE_SEGMENT.matcher(cleanText).replaceAll(" ");
        textForAmount = NOISE_NUMBER_SEGMENT.matcher(textForAmount).replaceAll(" ").trim();
        double major = extractAmount(textForAmount);
        if (major <= 0) {
            String fallbackNoBal = BALANCE_SEGMENT.matcher(cleanText).replaceAll(" ").trim();
            major = extractAmount(fallbackNoBal);
        }
        if (major <= 0 || major >= 10_000_000d) return null;

        long factor = Math.round(Math.pow(10, decimalPlaces));
        long amountMinor = Math.round(major * factor);

        String type = "expense";
        if (hasIncome && !hasExpense) {
            type = "income";
        } else if (hasIncome && hasExpense) {
            int expIdx = expMatcher.start();
            int incIdx = incMatcher.start();
            if (incIdx >= 0 && (expIdx < 0 || incIdx < expIdx)) {
                type = "income";
            }
        }

        String lower = cleanText.toLowerCase(Locale.ROOT);
        String merchant = extractMerchant(cleanText);
        String matchedCategoryId = "";
        String matchedCategoryName = "income".equals(type) ? "Income" : "General";

        String hint = "";
        for (String[] pair : KEYWORD_HINTS) {
            if (Pattern.compile("\\b" + Pattern.quote(pair[0]) + "\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                hint = pair[1];
                break;
            }
        }

        if (categories != null) {
            String firstOfTypeId = "";
            String firstOfTypeName = matchedCategoryName;
            for (int i = 0; i < categories.length(); i++) {
                JSONObject cat = categories.optJSONObject(i);
                if (cat == null) continue;
                String catType = cat.optString("type", "expense");
                if (!type.equals(catType)) continue;
                String catId = cat.optString("id", "");
                String catName = cat.optString("name", "");
                if (firstOfTypeId.isEmpty()) {
                    firstOfTypeId = catId;
                    firstOfTypeName = catName;
                }
                String catLower = catName.toLowerCase(Locale.ROOT);
                if (!hint.isEmpty() && catLower.contains(hint)) {
                    matchedCategoryId = catId;
                    matchedCategoryName = catName;
                    break;
                }
                if (Pattern.compile("\\b" + Pattern.quote(catLower) + "\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                    matchedCategoryId = catId;
                    matchedCategoryName = catName;
                    break;
                }
            }
            if (matchedCategoryId.isEmpty() && !firstOfTypeId.isEmpty()) {
                matchedCategoryId = firstOfTypeId;
                matchedCategoryName = firstOfTypeName;
            }
        }

        NumberFormat nf = NumberFormat.getNumberInstance(Locale.getDefault());
        nf.setMinimumFractionDigits(major == Math.rint(major) ? 0 : Math.min(2, decimalPlaces));
        nf.setMaximumFractionDigits(Math.min(2, decimalPlaces));
        String amountDisplay = (currencySymbol != null ? currencySymbol : "₹") + nf.format(major);

        return new ParsedAlert(amountMinor, amountDisplay, type, merchant, matchedCategoryId, matchedCategoryName);
    }

    private static double extractAmount(String text) {
        if (text == null || text.isEmpty()) return 0;
        Matcher m = AMOUNT_PREFIX.matcher(text);
        boolean usedVerbFallback = false;
        if (!m.find()) {
            m = AMOUNT_SUFFIX.matcher(text);
            if (!m.find()) {
                m = AMOUNT_AFTER_VERB.matcher(text);
                if (!m.find()) return 0;
                usedVerbFallback = true;
            }
        }
        try {
            String raw = m.group(1);
            // Unformatted 6+ digit integers without decimals/commas after verbs are typically Ref/OTP IDs.
            if (usedVerbFallback && !raw.contains(".") && !raw.contains(",") && raw.length() >= 6) {
                return 0;
            }
            return Double.parseDouble(raw.replace(",", ""));
        } catch (Exception e) {
            return 0;
        }
    }

    private static String extractMerchant(String text) {
        String cleaned = WRAPPER_NOISE_SEGMENT.matcher(text).replaceAll(" ").replaceAll("\\s+", " ").trim();
        for (Pattern rx : ORDERED_MERCHANT_PATTERNS) {
            Matcher m = rx.matcher(cleaned);
            while (m.find()) {
                String candidate = m.group(1).replaceAll("(?i)\\s+(?:on|via|using|from|for|ref|refno|upi|a/c|acct|avl|not\\s+you).*$", "").trim();
                if (candidate.length() >= 2 && !NOISE_MERCHANT_CANDIDATE.matcher(candidate).find()) {
                    return candidate;
                }
            }
        }
        return text.length() > 36 ? text.substring(0, 36) + "..." : text;
    }

    public static final class ParsedAlert {
        public final long amountMinor;
        public final String amountDisplay;
        public final String type;
        public final String merchant;
        public final String categoryId;
        public final String categoryName;

        public ParsedAlert(
            long amountMinor,
            String amountDisplay,
            String type,
            String merchant,
            String categoryId,
            String categoryName
        ) {
            this.amountMinor = amountMinor;
            this.amountDisplay = amountDisplay;
            this.type = type;
            this.merchant = merchant;
            this.categoryId = categoryId;
            this.categoryName = categoryName;
        }
    }
}
