package com.fynvo.app.capture;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.pdf.PdfRenderer;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class ReceiptOcrHelper {

    public interface Callback {
        void onComplete(String normalizedText);
    }

    private static final Pattern HERO_CANDIDATE = Pattern.compile(
        "^(?:[₹?RZTFS§&£$€]|rs\\.?|inr\\.?)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern INLINE_CURRENCY = Pattern.compile(
        "(?:₹|rs\\.?|inr\\.?)\\s*([1-9][0-9,]*(?:\\.[0-9]{1,2})?|0\\.[0-9]{1,2})",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern LABELED_AMOUNT = Pattern.compile(
        "\\b(?:amount|total(?:\\s+paid)?|grand\\s+total|net\\s+payable|paid\\s+amount)\\s*[:\\-]?\\s*(?:[₹?RZTFS§]|rs\\.?|inr\\.?)?\\s*([1-9][0-9,]*(?:\\.[0-9]{1,2})?)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PURE_CURRENCY_TOKEN = Pattern.compile(
        "^(?:[₹?RZTFS§]|rs\\.?|inr\\.?)$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PURE_NUMBER_OR_DECIMAL = Pattern.compile(
        "^[0-9][0-9,]*(?:\\.[0-9]{1,2})?$"
    );
    private static final Pattern PURE_DECIMAL_TAIL = Pattern.compile("^\\.[0-9]{1,2}$");
    private static final Pattern TIME_PATTERN = Pattern.compile("\\b\\d{1,2}:\\d{2}(?:\\s*[ap]m)?\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOISE_ROW_KEYWORDS = Pattern.compile(
        "\\b(?:cashback|reward|scratch|you\\s+won|won\\s+|earn\\s+up\\s+to|get\\s+up\\s+to|offer|voucher|coupon|upi\\s*id|upi\\s*ref|utr|rrn|transaction\\s*id|txn\\s*id|order\\s*id|ref\\.?\\s*no|invoice\\s*no|gstin|ifsc|avl\\.?\\s*bal|available\\s*bal|balance)\\b|\\+91|%|kb/s|mb/s|mah\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final class LineItem {
        final Text.Line line;
        final String text;
        final Rect box;
        final int centerY;

        LineItem(Text.Line line, String text, Rect box) {
            this.line = line;
            this.text = text;
            this.box = box;
            this.centerY = box.centerY();
        }
    }

    private static final class VisualRow {
        final List<LineItem> items = new ArrayList<>();
        String mergedText = "";
        Rect bounds = new Rect();
        int maxFontHeight = 0;

        boolean overlapsVertically(LineItem candidate) {
            if (items.isEmpty()) return true;
            int minH = Math.max(8, Math.min(bounds.height(), candidate.box.height()));
            int overlapTop = Math.max(bounds.top, candidate.box.top);
            int overlapBottom = Math.min(bounds.bottom, candidate.box.bottom);
            int overlap = overlapBottom - overlapTop;
            int dy = Math.abs(bounds.centerY() - candidate.centerY);
            return overlap >= minH * 0.40f || dy <= minH * 0.55f;
        }

        void add(LineItem item) {
            if (items.isEmpty()) {
                bounds = new Rect(item.box);
            } else {
                bounds.union(item.box);
            }
            items.add(item);
            if (item.box.height() > maxFontHeight) {
                maxFontHeight = item.box.height();
            }
        }

        void finalizeRow(Bitmap bitmap) {
            items.sort(Comparator.comparingInt(a -> a.box.left));
            StringBuilder sb = new StringBuilder();
            String prevText = null;
            for (int i = 0; i < items.size(); i++) {
                LineItem item = items.get(i);
                String part = repairSplitRupeeInItem(bitmap, item);
                if (i == 0) {
                    sb.append(part);
                } else {
                    boolean prevCurrency = prevText != null && PURE_CURRENCY_TOKEN.matcher(prevText).matches();
                    boolean currNumber = PURE_NUMBER_OR_DECIMAL.matcher(part).matches();
                    boolean currDecimalTail = PURE_DECIMAL_TAIL.matcher(part).matches();
                    if (prevCurrency && currNumber) {
                        // Normalize adjacent superscript currency symbol + big number into "₹250"
                        sb.setLength(sb.length() - prevText.length());
                        sb.append("₹").append(part);
                        part = "₹" + part;
                    } else if (currDecimalTail && prevText != null && prevText.matches(".*[0-9]$")) {
                        sb.append(part);
                    } else {
                        sb.append(' ').append(part);
                    }
                }
                prevText = part;
            }
            mergedText = sb.toString().replaceAll("\\s+", " ").trim();
        }
    }

    private ReceiptOcrHelper() {}

    public static void extractReceiptText(Context ctx, Uri imageUri, Callback callback) {
        extractReceiptFromUri(ctx, imageUri, "image/*", callback);
    }

    public static void extractReceiptFromUri(Context ctx, Uri uri, String intentMime, Callback callback) {
        if (uri == null) {
            callback.onComplete("");
            return;
        }
        Bitmap bitmap = isPdfUri(ctx, uri, intentMime) ? renderPdfFirstPageBitmap(ctx, uri) : loadNormalizedBitmap(ctx, uri);
        if (bitmap == null && !isPdfUri(ctx, uri, intentMime)) {
            // If an app shared a PDF with "*/*" or "application/octet-stream", fallback to PdfRenderer
            bitmap = renderPdfFirstPageBitmap(ctx, uri);
        }
        if (bitmap == null) {
            callback.onComplete("");
            return;
        }

        final Bitmap ocrBitmap = bitmap;
        InputImage image = InputImage.fromBitmap(ocrBitmap, 0);
        TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
            .process(image)
            .addOnSuccessListener((visionText) -> {
                try {
                    String formatted = formatAndFixVisionText(ocrBitmap, visionText);
                    callback.onComplete(formatted);
                } finally {
                    if (!ocrBitmap.isRecycled()) ocrBitmap.recycle();
                }
            })
            .addOnFailureListener((err) -> {
                if (!ocrBitmap.isRecycled()) ocrBitmap.recycle();
                callback.onComplete("");
            });
    }

    private static boolean isPdfUri(Context ctx, Uri uri, String intentMime) {
        String resolved = null;
        try {
            resolved = ctx.getContentResolver().getType(uri);
        } catch (Exception ignored) {}
        if (resolved != null && resolved.toLowerCase(Locale.ROOT).contains("pdf")) return true;
        if (intentMime != null && intentMime.toLowerCase(Locale.ROOT).contains("pdf")) return true;
        String path = uri.getPath();
        return path != null && path.toLowerCase(Locale.ROOT).endsWith(".pdf");
    }

    private static Bitmap renderPdfFirstPageBitmap(Context ctx, Uri pdfUri) {
        try (
            ParcelFileDescriptor pfd = ctx.getContentResolver().openFileDescriptor(pdfUri, "r");
        ) {
            if (pfd == null) return null;
            try (PdfRenderer renderer = new PdfRenderer(pfd)) {
                if (renderer.getPageCount() <= 0) return null;
                try (PdfRenderer.Page page = renderer.openPage(0)) {
                    int pageW = Math.max(1, page.getWidth());
                    int pageH = Math.max(1, page.getHeight());
                    float scale = Math.max(2.0f, 1440f / pageW);
                    int outW = Math.min(2400, Math.round(pageW * scale));
                    int outH = Math.min(3400, Math.round(pageH * scale));
                    Bitmap bitmap = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888);
                    bitmap.eraseColor(Color.WHITE);
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    return bitmap;
                }
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private static Bitmap loadNormalizedBitmap(Context ctx, Uri uri) {
        try {
            int rotationDegrees = readExifRotationDegrees(ctx, uri);

            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream is = ctx.getContentResolver().openInputStream(uri)) {
                if (is == null) return null;
                BitmapFactory.decodeStream(is, null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            int sample = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while (maxDim / sample > 2400) {
                sample *= 2;
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap decoded;
            try (InputStream is2 = ctx.getContentResolver().openInputStream(uri)) {
                if (is2 == null) return null;
                decoded = BitmapFactory.decodeStream(is2, null, opts);
            }
            if (decoded == null) return null;

            if (rotationDegrees != 0) {
                Matrix matrix = new Matrix();
                matrix.postRotate(rotationDegrees);
                Bitmap rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), matrix, true);
                if (rotated != decoded) {
                    decoded.recycle();
                    decoded = rotated;
                }
            }

            // Upscale narrow screenshots so the two horizontal bars of '₹' separate cleanly from '7'/'3'/'2'
            if (decoded.getWidth() < 1080) {
                float scale = 1200f / decoded.getWidth();
                Bitmap scaled = Bitmap.createScaledBitmap(
                    decoded,
                    Math.round(decoded.getWidth() * scale),
                    Math.round(decoded.getHeight() * scale),
                    true
                );
                if (scaled != decoded) decoded.recycle();
                return scaled;
            }
            return decoded;
        } catch (Exception e) {
            return null;
        }
    }

    private static int readExifRotationDegrees(Context ctx, Uri uri) {
        try (InputStream is = ctx.getContentResolver().openInputStream(uri)) {
            if (is == null) return 0;
            ExifInterface exif = new ExifInterface(is);
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            switch (orientation) {
                case ExifInterface.ORIENTATION_ROTATE_90:
                    return 90;
                case ExifInterface.ORIENTATION_ROTATE_180:
                    return 180;
                case ExifInterface.ORIENTATION_ROTATE_270:
                    return 270;
                default:
                    return 0;
            }
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static String repairSplitRupeeInItem(Bitmap bitmap, LineItem item) {
        String raw = item.text;
        // Handle "7 500" or "3 250.00" where ML Kit inserted a space between misread ₹ and digits
        String compact = raw.replaceAll("\\s+", "");
        if (compact.length() >= 2 && (compact.startsWith("7") || compact.startsWith("3") || compact.startsWith("2"))) {
            String rest = compact.substring(1);
            if (PURE_NUMBER_OR_DECIMAL.matcher(rest).matches() && firstGlyphLooksLikeRupeeSymbol(bitmap, item.line, compact)) {
                return "₹" + rest;
            }
        }
        return raw;
    }

    private static String formatAndFixVisionText(Bitmap bitmap, Text visionText) {
        if (visionText == null) return "";
        int imgH = Math.max(1, bitmap.getHeight());
        float topCut = imgH * 0.042f;
        float bottomCut = imgH * 0.955f;

        List<LineItem> rawItems = new ArrayList<>();
        for (Text.TextBlock block : visionText.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                String raw = line.getText() != null ? line.getText().trim() : "";
                if (raw.isEmpty()) continue;
                Rect box = line.getBoundingBox();
                if (box == null) continue;
                if (box.top < topCut || box.bottom > bottomCut) {
                    continue; // Skip phone status bar & gesture/nav bar
                }
                rawItems.add(new LineItem(line, raw, box));
            }
        }

        if (rawItems.isEmpty()) return "";
        rawItems.sort(Comparator.comparingInt(a -> a.centerY));

        List<VisualRow> rows = new ArrayList<>();
        for (LineItem item : rawItems) {
            VisualRow target = null;
            for (int i = rows.size() - 1; i >= 0; i--) {
                VisualRow candidate = rows.get(i);
                if (candidate.overlapsVertically(item)) {
                    target = candidate;
                    break;
                }
            }
            if (target == null) {
                target = new VisualRow();
                rows.add(target);
            }
            target.add(item);
        }

        StringBuilder body = new StringBuilder();
        String bestHeroAmount = null;
        int bestHeroScore = -1;

        for (VisualRow row : rows) {
            row.finalizeRow(bitmap);
            if (row.mergedText.isEmpty()) continue;
            body.append(row.mergedText).append('\n');

            String candidateAmount = evaluateRowHeroCandidate(bitmap, row);
            if (candidateAmount != null) {
                int score = scoreHeroRow(row, imgH);
                if (score > bestHeroScore) {
                    bestHeroScore = score;
                    bestHeroAmount = candidateAmount;
                }
            }
        }

        if (bestHeroAmount != null && !bestHeroAmount.isEmpty()) {
            return "[HERO_AMOUNT] ₹" + bestHeroAmount + "\n" + body.toString().trim();
        }
        return body.toString().trim();
    }

    private static int scoreHeroRow(VisualRow row, int imgH) {
        int score = row.maxFontHeight * 3;
        float relY = (float) row.bounds.centerY() / imgH;
        // UPI apps place the hero payment amount in the upper-middle card area
        if (relY >= 0.08f && relY <= 0.58f) {
            score += 36;
        }
        String lower = row.mergedText.toLowerCase(Locale.ROOT);
        if (row.mergedText.contains("₹") || lower.contains("rs") || lower.contains("inr")) {
            score += 22;
        }
        if (HERO_CANDIDATE.matcher(row.mergedText.replaceAll("\\s+", "")).matches()) {
            score += 24;
        }
        if (LABELED_AMOUNT.matcher(row.mergedText).find()) {
            score += 32;
        }
        return score;
    }

    private static String evaluateRowHeroCandidate(Bitmap bitmap, VisualRow row) {
        String raw = row.mergedText;
        String lower = raw.toLowerCase(Locale.ROOT);

        if (NOISE_ROW_KEYWORDS.matcher(raw).find() || TIME_PATTERN.matcher(raw).find()) {
            return null;
        }

        Matcher labeled = LABELED_AMOUNT.matcher(raw);
        if (labeled.find()) {
            return sanitizeHeroNumber(labeled.group(1), true);
        }

        if (lower.contains(":")) {
            Matcher inline = INLINE_CURRENCY.matcher(raw);
            return inline.find() ? sanitizeHeroNumber(inline.group(1), true) : null;
        }

        String compact = raw.replaceAll("\\s+", "");
        Matcher m = HERO_CANDIDATE.matcher(compact);
        if (!m.matches()) {
            Matcher inline = INLINE_CURRENCY.matcher(raw);
            return inline.find() ? sanitizeHeroNumber(inline.group(1), true) : null;
        }

        String num = m.group(1);
        if (num == null) return null;

        boolean hasExplicitCurrency =
            lower.contains("₹") || lower.contains("rs") || lower.contains("inr");
        if (!hasExplicitCurrency && num.length() >= 2 && (num.startsWith("7") || num.startsWith("3") || num.startsWith("2"))) {
            if (!row.items.isEmpty() && firstGlyphLooksLikeRupeeSymbol(bitmap, row.items.get(0).line, compact)) {
                num = num.substring(1);
                hasExplicitCurrency = true;
            }
        }

        return sanitizeHeroNumber(num, hasExplicitCurrency);
    }

    private static String sanitizeHeroNumber(String num, boolean hasExplicitCurrency) {
        if (num == null || num.isEmpty()) return null;
        String digitsOnly = num.replace(",", "").replaceAll("\\..*$", "");
        if (digitsOnly.isEmpty() || digitsOnly.length() >= 8) {
            return null; // Reject phone numbers & 12-digit UPI ref numbers
        }
        try {
            long intVal = Long.parseLong(digitsOnly);
            if (intVal == 0 && !num.contains(".")) return null;
            if (!num.contains(".") && intVal >= 2020 && intVal <= 2035 && !hasExplicitCurrency) {
                return null; // Likely year "2026"
            }
        } catch (NumberFormatException ignored) {
            return null;
        }
        return num;
    }

    /**
     * Checks pixel rows in the upper half of the first character bounding box:
     * A real digit ('7'/'3'/'2') has at most 1 full top horizontal bar in rows 0..48%,
     * whereas the Indian Rupee symbol '₹' has TWO parallel horizontal bars separated by a gap.
     */
    private static boolean firstGlyphLooksLikeRupeeSymbol(Bitmap bitmap, Text.Line line, String compactText) {
        List<Text.Element> elements = line.getElements();
        if (elements.isEmpty()) return false;

        Text.Element firstElem = elements.get(0);
        Rect box = null;
        int left;
        int right;
        int top;
        int bottom;

        List<Text.Symbol> symbols = firstElem.getSymbols();
        if (!symbols.isEmpty() && symbols.get(0).getBoundingBox() != null) {
            box = symbols.get(0).getBoundingBox();
            left = Math.max(0, box.left);
            right = Math.min(bitmap.getWidth() - 1, box.right);
            top = Math.max(0, box.top);
            bottom = Math.min(bitmap.getHeight() - 1, box.bottom);
        } else {
            box = firstElem.getBoundingBox();
            if (box == null) return false;
            int elemLen = Math.max(1, firstElem.getText() != null ? firstElem.getText().trim().length() : compactText.length());
            int charWidth = elements.size() > 1 && elemLen == 1
                ? box.width()
                : Math.max(8, Math.round((float) box.width() / elemLen));
            left = Math.max(0, box.left);
            right = Math.min(bitmap.getWidth() - 1, left + Math.round(charWidth * 1.1f));
            top = Math.max(0, box.top);
            bottom = Math.min(bitmap.getHeight() - 1, box.bottom);
        }

        int w = right - left;
        int h = bottom - top;
        if (w < 6 || h < 12) return false;

        // Sample 4 corner background pixels around the glyph so dark-mode and light-mode cards work equally well
        int pad = 4;
        double bgLum = (
            luminance(bitmap.getPixel(Math.max(0, left - pad), Math.max(0, top - pad))) +
            luminance(bitmap.getPixel(Math.min(bitmap.getWidth() - 1, right + pad), Math.max(0, top - pad))) +
            luminance(bitmap.getPixel(Math.max(0, left - pad), Math.min(bitmap.getHeight() - 1, bottom + pad))) +
            luminance(bitmap.getPixel(Math.min(bitmap.getWidth() - 1, right + pad), Math.min(bitmap.getHeight() - 1, bottom + pad)))
        ) / 4.0;

        int maxUpperRow = Math.max(4, Math.round(h * 0.50f));
        int barTransitions = 0;
        boolean inBar = false;
        int gapRows = 0;

        for (int y = 0; y < maxUpperRow; y++) {
            int fgPixels = 0;
            for (int x = 0; x < w; x++) {
                double pxLum = luminance(bitmap.getPixel(left + x, top + y));
                if (Math.abs(pxLum - bgLum) > 32.0) {
                    fgPixels++;
                }
            }
            float coverage = (float) fgPixels / w;
            if (coverage >= 0.40f) {
                if (!inBar) {
                    inBar = true;
                    barTransitions++;
                }
                gapRows = 0;
            } else if (coverage <= 0.28f && inBar) {
                gapRows++;
                if (gapRows >= 1) {
                    inBar = false;
                }
            }
        }
        return barTransitions >= 2;
    }

    private static double luminance(int pixel) {
        int r = (pixel >> 16) & 0xff;
        int g = (pixel >> 8) & 0xff;
        int b = pixel & 0xff;
        return 0.299 * r + 0.587 * g + 0.114 * b;
    }
}
