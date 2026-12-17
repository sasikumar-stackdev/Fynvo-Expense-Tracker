package com.fynvo.app.capture;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.pdf.PdfRenderer;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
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
        "^(?:[₹?RZTFS§&£$€¥*]|rs\\.?|inr\\.?)?\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern INLINE_CURRENCY = Pattern.compile(
        "(?:[₹?§¥*]|rs\\.?|inr\\.?|\\$|€|£)\\s*([1-9][0-9,]*(?:\\.[0-9]{1,2})?|0\\.[0-9]{1,2})",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern LABELED_AMOUNT = Pattern.compile(
        "(?:\\b(?:grand\\s+total|total\\s+bill|bill\\s+total|total\\s+paid|paid\\s+amount|amount\\s+paid|net\\s+payable|payable\\s+amount|net\\s+total|bill\\s+amount|invoice\\s+total|total\\s+fare|ride\\s+total|to\\s+pay|total\\s+amount|total|amount)\\b|^\\s*paid\\b)\\s*[:\\-]?\\s*(?:[₹?RZTFS§¥*$€£]|rs\\.?|inr\\.?)?\\s*([1-9][0-9,]*(?:\\.[0-9]{1,2})?)",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern SUBTOTAL_OR_FEE_ROW_KEYWORDS = Pattern.compile(
        "\\b(?:item\\s+total|sub\\s*total|subtotal|total\\s+(?:savings|discount|tax|mrp|items?|qty|quantity)|delivery(?:\\s+partner)?\\s+fee|handling\\s+(?:fee|charge)|packaging(?:\\s+charges?)?|platform\\s+fee|subscription\\s+fee|small\\s+cart\\s+fee|surge\\s+fee|convenience\\s+fee|service\\s+charge|tip|cgst|sgst|igst|gst|tax(?:es)?|mrp)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PURE_CURRENCY_TOKEN = Pattern.compile(
        "^(?:[₹?RZTFS§¥*]|rs\\.?|inr\\.?)$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PURE_NUMBER_OR_DECIMAL = Pattern.compile(
        "^[0-9][0-9,]*(?:\\.[0-9]{1,2})?$"
    );
    private static final Pattern PRICE_LIKE_ELEMENT = Pattern.compile(
        "^(?:[₹?RZTFS§]|rs\\.?|inr\\.?)?\\s*[0-9][0-9,]*(?:\\.[0-9]{1,2})?$",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PURE_DECIMAL_TAIL = Pattern.compile("^\\.[0-9]{1,2}$");
    private static final Pattern TIME_PATTERN = Pattern.compile("\\b\\d{1,2}:\\d{2}(?:\\s*[ap]m)?\\b", Pattern.CASE_INSENSITIVE);
    private static final Pattern STATUS_BAR_NOISE = Pattern.compile(
        "^(?:\\d{1,2}:\\d{2}|\\d{1,3}%)$|\\b(?:kb/s|mb/s|volte|vo\\s*lte|5g\\+{0,2}|4g\\+?)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern PRECEDING_PROMO_NOISE = Pattern.compile(
        "\\b(?:up\\s+to|fingerprint|safer\\s+payments|enjoy\\s+seamless|activate\\s+now|check\\s+balance|you\\s+saved|scratch|cashback|reward|offer|voucher|coupon)\\b",
        Pattern.CASE_INSENSITIVE
    );
    private static final Pattern NOISE_ROW_KEYWORDS = Pattern.compile(
        "\\b(?:you\\s+saved|saved|savings|discount|up\\s+to|fingerprint|safer\\s+payments|enjoy\\s+seamless|activate\\s+now|check\\s+balance|get\\s+help|order\\s+again|review\\s*&\\s*earn|contact\\s+support|download\\s+invoice|still\\s+having\\s+trouble|cashback|reward|scratch|you\\s+won|won\\s+|earn\\s+up\\s+to|get\\s+up\\s+to|offer|voucher|coupon|upi\\s*id|upi\\s*ref|utr|rrn|transaction\\s*id|txn\\s*id|order\\s*id|ref\\.?\\s*no|invoice\\s*no|gstin|ifsc|avl\\.?\\s*bal|available\\s*bal|balance)\\b|\\+91|%|kb/s|mb/s|mah\\b",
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
            List<String> cleanedParts = new ArrayList<>();
            String prevPart = null;

            for (LineItem item : items) {
                String cleaned = stripStrikethroughElements(bitmap, item);
                if (cleaned.isEmpty()) continue;
                cleaned = repairSplitRupeeInText(bitmap, item, cleaned);
                boolean prevCurrency = prevPart != null && PURE_CURRENCY_TOKEN.matcher(prevPart).matches();
                boolean currNumber = PURE_NUMBER_OR_DECIMAL.matcher(cleaned).matches();
                boolean currDecimalTail = PURE_DECIMAL_TAIL.matcher(cleaned).matches();

                if (prevCurrency && currNumber && !cleanedParts.isEmpty()) {
                    cleanedParts.set(cleanedParts.size() - 1, "₹" + cleaned);
                    prevPart = "₹" + cleaned;
                } else if (currDecimalTail && !cleanedParts.isEmpty() && prevPart != null && prevPart.matches(".*[0-9]$")) {
                    cleanedParts.set(cleanedParts.size() - 1, cleanedParts.get(cleanedParts.size() - 1) + cleaned);
                    prevPart = cleanedParts.get(cleanedParts.size() - 1);
                } else {
                    cleanedParts.add(cleaned);
                    prevPart = cleaned;
                }
            }
            mergedText = String.join(" ", cleanedParts).replaceAll("\\s+", " ").trim();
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
        final TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        InputImage image = InputImage.fromBitmap(ocrBitmap, 0);
        recognizer
            .process(image)
            .addOnSuccessListener((visionText) -> {
                String pass1;
                try {
                    pass1 = formatAndFixVisionText(ocrBitmap, visionText);
                } catch (Exception ignored) {
                    pass1 = "";
                }

                if (pass1.contains("[HERO_AMOUNT]")) {
                    if (!ocrBitmap.isRecycled()) ocrBitmap.recycle();
                    callback.onComplete(pass1);
                    return;
                }

                // 2nd-pass high-contrast grayscale OCR fallback for faint thermal bills / low-contrast captures
                Bitmap enhancedBitmap = null;
                try {
                    enhancedBitmap = createHighContrastGrayscaleBitmap(ocrBitmap);
                } finally {
                    if (!ocrBitmap.isRecycled()) ocrBitmap.recycle();
                }
                if (enhancedBitmap == null) {
                    callback.onComplete(pass1);
                    return;
                }

                final Bitmap pass2Bitmap = enhancedBitmap;
                final String pass1Fallback = pass1;
                recognizer
                    .process(InputImage.fromBitmap(pass2Bitmap, 0))
                    .addOnSuccessListener((visionText2) -> {
                        String best = pass1Fallback;
                        try {
                            String pass2 = formatAndFixVisionText(pass2Bitmap, visionText2);
                            if (pass2.contains("[HERO_AMOUNT]") || (!pass1Fallback.contains("[HERO_AMOUNT]") && pass2.length() > pass1Fallback.length())) {
                                best = pass2;
                            }
                        } catch (Exception ignored) {
                            best = pass1Fallback;
                        } finally {
                            if (!pass2Bitmap.isRecycled()) pass2Bitmap.recycle();
                        }
                        callback.onComplete(best);
                    })
                    .addOnFailureListener((err2) -> {
                        if (!pass2Bitmap.isRecycled()) pass2Bitmap.recycle();
                        callback.onComplete(pass1Fallback);
                    });
            })
            .addOnFailureListener((err) -> {
                if (!ocrBitmap.isRecycled()) ocrBitmap.recycle();
                callback.onComplete("");
            });
    }

    private static Bitmap createHighContrastGrayscaleBitmap(Bitmap source) {
        try {
            Bitmap out = Bitmap.createBitmap(source.getWidth(), source.getHeight(), Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(out);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            ColorMatrix sat = new ColorMatrix();
            sat.setSaturation(0f);
            float contrast = 2.1f;
            float translate = (-0.5f * contrast + 0.5f) * 255f;
            ColorMatrix contrastMatrix = new ColorMatrix(new float[] {
                contrast, 0f, 0f, 0f, translate,
                0f, contrast, 0f, 0f, translate,
                0f, 0f, contrast, 0f, translate,
                0f, 0f, 0f, 1f, 0f
            });
            sat.postConcat(contrastMatrix);
            paint.setColorFilter(new ColorMatrixColorFilter(sat));
            canvas.drawBitmap(source, 0f, 0f, paint);
            return out;
        } catch (Exception ignored) {
            return null;
        }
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

    private static byte[] readUriBytes(Context ctx, Uri uri) {
        try (InputStream is = ctx.getContentResolver().openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[16384];
            int n;
            int total = 0;
            // Guard at 24 MB so huge raw camera files cannot OOM
            while ((n = is.read(chunk)) != -1 && total < 24 * 1024 * 1024) {
                buffer.write(chunk, 0, n);
                total += n;
            }
            return buffer.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static Bitmap loadNormalizedBitmap(Context ctx, Uri uri) {
        try {
            byte[] rawBytes = readUriBytes(ctx, uri);
            Bitmap decoded = null;
            int rotationDegrees = 0;

            if (rawBytes != null && rawBytes.length > 0) {
                rotationDegrees = readExifRotationDegrees(rawBytes);

                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, bounds);
                if (bounds.outWidth > 0 && bounds.outHeight > 0) {
                    int sample = 1;
                    int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                    while (maxDim / sample > 2400) {
                        sample *= 2;
                    }
                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = sample;
                    opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                    decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, opts);
                }
            }

            // Fallback for Android 9+ ContentProvider / HEIC / Photo Picker streams
            if (decoded == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                ImageDecoder.Source src = ImageDecoder.createSource(ctx.getContentResolver(), uri);
                decoded = ImageDecoder.decodeBitmap(src, (decoder, info, s) -> {
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                });
                rotationDegrees = 0;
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

    private static int readExifRotationDegrees(byte[] rawBytes) {
        try (InputStream is = new ByteArrayInputStream(rawBytes)) {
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

    private static String stripStrikethroughElements(Bitmap bitmap, LineItem item) {
        List<Text.Element> elements = item.line.getElements();
        if (elements.isEmpty()) return item.text;

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < elements.size(); i++) {
            Text.Element el = elements.get(i);
            String elText = el.getText() != null ? el.getText().trim() : "";
            if (elText.isEmpty()) continue;

            // Detect strikethrough price tokens like "₹469", "₹421", "₹35", "₹50", "42.00"
            String compactEl = elText.replaceAll("\\s+", "");
            if (compactEl.length() >= 3 && PRICE_LIKE_ELEMENT.matcher(compactEl).matches()) {
                Rect box = el.getBoundingBox();
                if (box != null && hasHorizontalStrikethrough(bitmap, box)) {
                    continue;
                }
            }

            if (sb.length() > 0) sb.append(' ');
            sb.append(elText);
        }
        return sb.toString().trim();
    }

    /**
     * Checks whether a multi-character price bounding box has a continuous horizontal strikethrough stroke
     * across 36%..66% of its height (covering both digits and inter-digit spaces).
     */
    private static boolean hasHorizontalStrikethrough(Bitmap bitmap, Rect rawBox) {
        int left = Math.max(0, rawBox.left);
        int right = Math.min(bitmap.getWidth() - 1, rawBox.right);
        int top = Math.max(0, rawBox.top);
        int bottom = Math.min(bitmap.getHeight() - 1, rawBox.bottom);
        int w = right - left;
        int h = bottom - top;
        // Only treat small/medium price tags (< 56px tall) as strikethrough candidates so hero totals are never dropped
        if (w < 20 || h < 10 || h >= 56) return false;

        int pad = 4;
        double bgLum = (
            luminance(bitmap.getPixel(Math.max(0, left - pad), Math.max(0, top - pad))) +
            luminance(bitmap.getPixel(Math.min(bitmap.getWidth() - 1, right + pad), Math.max(0, top - pad))) +
            luminance(bitmap.getPixel(Math.max(0, left - pad), Math.min(bitmap.getHeight() - 1, bottom + pad))) +
            luminance(bitmap.getPixel(Math.min(bitmap.getWidth() - 1, right + pad), Math.min(bitmap.getHeight() - 1, bottom + pad)))
        ) / 4.0;

        int startY = Math.max(0, Math.round(h * 0.36f));
        int endY = Math.min(h - 1, Math.round(h * 0.64f));
        for (int y = startY; y <= endY; y++) {
            int fgPixels = 0;
            for (int x = 0; x < w; x++) {
                double pxLum = luminance(bitmap.getPixel(left + x, top + y));
                if (Math.abs(pxLum - bgLum) > 22.0) {
                    fgPixels++;
                }
            }
            if ((float) fgPixels / w >= 0.88f) {
                return true;
            }
        }
        return false;
    }

    private static String repairSplitRupeeInText(Bitmap bitmap, LineItem item, String raw) {
        String trimmed = raw.trim();
        // Handle ML Kit Latin misreads of '₹' such as "?272", "¥272", "*272", "R272", "F272", "Z272", "7 500", "3250.00"
        String compact = trimmed.replaceAll("\\s+", "");
        if (compact.length() >= 2) {
            char first = compact.charAt(0);
            String rest = compact.substring(1);
            if (PURE_NUMBER_OR_DECIMAL.matcher(rest).matches()) {
                if (first == '?' || first == '§' || first == '¥' || first == '*') {
                    return "₹" + rest;
                }
                if ((first == '7' || first == '3' || first == '2' || first == 'R' || first == 'r'
                        || first == 'F' || first == 'f' || first == 'Z' || first == 'z'
                        || first == 'T' || first == 't' || first == 'S' || first == 'E')
                    && firstGlyphLooksLikeRupeeSymbol(bitmap, item.line, compact)) {
                    return "₹" + rest;
                }
            }
        }
        return raw;
    }

    private static String formatAndFixVisionText(Bitmap bitmap, Text visionText) {
        if (visionText == null) return "";
        int imgH = Math.max(1, bitmap.getHeight());
        float topCut = imgH * 0.042f;
        float topStatusLeakCut = imgH * 0.068f;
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
                if (box.top < topStatusLeakCut && STATUS_BAR_NOISE.matcher(raw).find()) {
                    continue;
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
        List<VisualRow> nonEmptyRows = new ArrayList<>();
        for (VisualRow row : rows) {
            row.finalizeRow(bitmap);
            if (row.mergedText.isEmpty()) continue;
            nonEmptyRows.add(row);
            body.append(row.mergedText).append('\n');
        }

        String bestHeroAmount = null;
        int bestHeroScore = -1;
        int bestHeroRowIndex = -1;

        int imgW = Math.max(1, bitmap.getWidth());
        for (int i = 0; i < nonEmptyRows.size(); i++) {
            VisualRow row = nonEmptyRows.get(i);
            String prevRowText = i > 0 ? nonEmptyRows.get(i - 1).mergedText : "";
            String candidateAmount = evaluateRowHeroCandidate(bitmap, row, prevRowText, imgW);
            if (candidateAmount != null) {
                int score = scoreHeroRow(row, imgH);
                if (score > bestHeroScore) {
                    bestHeroScore = score;
                    bestHeroAmount = candidateAmount;
                    bestHeroRowIndex = i;
                }
            }
        }

        String heroMerchant = detectSpatialMerchant(nonEmptyRows, bestHeroRowIndex);
        StringBuilder prefix = new StringBuilder();
        if (bestHeroAmount != null && !bestHeroAmount.isEmpty()) {
            prefix.append("[HERO_AMOUNT] ₹").append(bestHeroAmount).append('\n');
        }
        if (heroMerchant != null && !heroMerchant.isEmpty()) {
            prefix.append("[HERO_MERCHANT] ").append(heroMerchant).append('\n');
        }
        return (prefix.toString() + body.toString()).trim();
    }

    private static String detectSpatialMerchant(List<VisualRow> rows, int heroRowIdx) {
        // 1. CRED / UPI receipt pattern: standalone merchant name immediately above the hero amount row
        if (heroRowIdx > 0 && heroRowIdx < rows.size()) {
            String heroText = rows.get(heroRowIdx).mergedText.toLowerCase(Locale.ROOT);
            boolean hasCredOrDirectCard =
                heroText.contains("successful") || HERO_CANDIDATE.matcher(heroText.replaceAll("\\s+", "")).matches();
            if (hasCredOrDirectCard) {
                String above = rows.get(heroRowIdx - 1).mergedText.trim();
                if (isCleanSpatialMerchantLine(above) && !above.contains("₹")) {
                    return above;
                }
            }
        }

        // 2. Delivery app Order Details pattern: "Order Details" -> optional "Order was delivered" -> Merchant Name
        for (int i = 0; i < rows.size() - 1; i++) {
            String line = rows.get(i).mergedText.toLowerCase(Locale.ROOT);
            if (line.contains("order details")) {
                for (int j = i + 1; j < Math.min(rows.size(), i + 4); j++) {
                    String cand = rows.get(j).mergedText.trim();
                    String low = cand.toLowerCase(Locale.ROOT);
                    if (low.contains("delivered") || low.contains("arrived") || low.contains("support")) continue;
                    if (low.startsWith("order ") || low.startsWith("order#") || low.contains("items in order")) break;
                    if (isCleanSpatialMerchantLine(cand)) {
                        return cand;
                    }
                    break;
                }
            }
        }
        return null;
    }

    private static boolean isCleanSpatialMerchantLine(String line) {
        if (line == null) return false;
        String clean = line.trim();
        if (clean.length() < 2 || clean.length() > 44) return false;
        String lower = clean.toLowerCase(Locale.ROOT);
        if (NOISE_ROW_KEYWORDS.matcher(clean).find() || LABELED_AMOUNT.matcher(clean).find() || SUBTOTAL_OR_FEE_ROW_KEYWORDS.matcher(clean).find()) {
            return false;
        }
        if (lower.matches("^(?:to|from|paid\\s+to|sent\\s+to|transaction\\s+successful|payment\\s+successful|completed|successful|cred|upi|bill\\s+summary|order\\s+details).*$")) {
            return false;
        }
        return !clean.matches("^[0-9₹.,\\s:/\\-]+$") && !clean.contains("@");
    }

    private static int scoreHeroRow(VisualRow row, int imgH) {
        int maxAmountGlyphH = row.maxFontHeight;
        for (LineItem item : row.items) {
            if (INLINE_CURRENCY.matcher(item.text).find() || PURE_NUMBER_OR_DECIMAL.matcher(item.text.trim()).matches()) {
                maxAmountGlyphH = Math.max(maxAmountGlyphH, item.box.height());
            }
        }
        int score = maxAmountGlyphH * 3;
        float relY = (float) row.bounds.centerY() / imgH;
        // UPI apps place the hero payment amount in the upper-middle card area
        if (relY >= 0.08f && relY <= 0.58f) {
            score += 36;
        }
        if (row.mergedText.contains("₹") || row.mergedText.toLowerCase(Locale.ROOT).contains("rs") || row.mergedText.toLowerCase(Locale.ROOT).contains("inr")) {
            score += 22;
        }
        if (HERO_CANDIDATE.matcher(row.mergedText.replaceAll("\\s+", "")).matches()) {
            score += 24;
        }
        if (LABELED_AMOUNT.matcher(row.mergedText).find()) {
            // Explicit final total rows (e.g. "Total Bill ₹272", "Paid ₹462.44") beat small per-item amounts
            score += 140;
        }
        return score;
    }

    private static String evaluateRowHeroCandidate(Bitmap bitmap, VisualRow row, String prevRowText, int imgW) {
        String raw = row.mergedText;
        String lower = raw.toLowerCase(Locale.ROOT);

        if (NOISE_ROW_KEYWORDS.matcher(raw).find() || TIME_PATTERN.matcher(raw).find()) {
            return null;
        }
        if (prevRowText != null && PRECEDING_PROMO_NOISE.matcher(prevRowText).find()) {
            return null;
        }

        // Do not let itemized bill lines ("Item total ₹380.00", "Subtotal 420.00", "CGST 7.50") match LABELED_AMOUNT
        if (SUBTOTAL_OR_FEE_ROW_KEYWORDS.matcher(raw).find()) {
            return null;
        }

        Matcher labeled = LABELED_AMOUNT.matcher(raw);
        if (labeled.find()) {
            // Prefer rightmost currency/decimal on labeled total rows (handles "Total Bill ₹469 ₹272" and printed "Total 315.00")
            String lastCurrency = extractLastCurrencyAmount(raw);
            if (lastCurrency != null) {
                return sanitizeHeroNumber(lastCurrency, true);
            }
            return sanitizeHeroNumber(extractLastLabeledNumber(raw, labeled.group(1)), true);
        }

        if (lower.contains(":")) {
            Matcher inline = INLINE_CURRENCY.matcher(raw);
            return inline.find() ? sanitizeHeroNumber(inline.group(1), true) : null;
        }

        String compact = raw.replaceAll("\\s+", "");
        Matcher m = HERO_CANDIDATE.matcher(compact);
        if (!m.matches()) {
            Matcher inline = INLINE_CURRENCY.matcher(raw);
            if (inline.find()) {
                return sanitizeHeroNumber(inline.group(1), true);
            }
            // If ML Kit completely dropped '₹', still recover hero amounts on "272 SUCCESSFUL" or right-aligned rows ("TAJA CAKE HOUSE 120")
            if (lower.contains("successful") || lower.contains("completed") || lower.contains("paid")) {
                String bare = extractLastLabeledNumber(raw, null);
                String safe = sanitizeHeroNumber(bare, true);
                if (safe != null) return safe;
            }
            if (row.items.size() >= 2 && row.items.size() <= 4) {
                LineItem lastItem = row.items.get(row.items.size() - 1);
                String tailCompact = lastItem.text.replaceAll("\\s+", "");
                if (lastItem.box.left >= imgW * 0.50f && HERO_CANDIDATE.matcher(tailCompact).matches()) {
                    Matcher tm = HERO_CANDIDATE.matcher(tailCompact);
                    if (tm.matches()) {
                        return sanitizeHeroNumber(tm.group(1), tailCompact.contains("₹"));
                    }
                }
            }
            return null;
        }

        String num = m.group(1);
        if (num == null) return null;

        boolean hasExplicitCurrency =
            lower.contains("₹") || lower.contains("rs") || lower.contains("inr")
                || lower.contains("?") || lower.contains("¥") || lower.contains("§");
        if (!hasExplicitCurrency && num.length() >= 2 && (num.startsWith("7") || num.startsWith("3") || num.startsWith("2"))) {
            if (!row.items.isEmpty() && firstGlyphLooksLikeRupeeSymbol(bitmap, row.items.get(0).line, compact)) {
                num = num.substring(1);
                hasExplicitCurrency = true;
            }
        }

        return sanitizeHeroNumber(num, hasExplicitCurrency);
    }

    private static String extractLastCurrencyAmount(String raw) {
        Matcher inline = INLINE_CURRENCY.matcher(raw);
        String last = null;
        while (inline.find()) {
            last = inline.group(1);
        }
        return last;
    }

    private static String extractLastLabeledNumber(String raw, String fallback) {
        Matcher numMatcher = Pattern.compile("\\b([1-9][0-9,]*(?:\\.[0-9]{1,2})?)\\b").matcher(raw);
        String last = null;
        while (numMatcher.find()) {
            last = numMatcher.group(1);
        }
        return last != null ? last : fallback;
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
                if (Math.abs(pxLum - bgLum) > 22.0) {
                    fgPixels++;
                }
            }
            float coverage = (float) fgPixels / w;
            if (coverage >= 0.30f) {
                if (!inBar) {
                    inBar = true;
                    barTransitions++;
                }
                gapRows = 0;
            } else if (coverage <= 0.24f && inBar) {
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
