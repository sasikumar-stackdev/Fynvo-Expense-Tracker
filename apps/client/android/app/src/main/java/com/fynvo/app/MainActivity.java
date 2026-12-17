package com.fynvo.app;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import com.fynvo.app.capture.AutoCapturePlugin;
import com.fynvo.app.capture.CaptureConfigStore;
import com.fynvo.app.capture.ReceiptOcrHelper;
import com.fynvo.app.device.FynvoDevicePlugin;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        Intent incoming = getIntent();
        boolean hasStreamAttachment = extractFirstShareUri(incoming) != null;
        Intent normalizedTextIntent = hasStreamAttachment ? null : normalizeTextShareIntent(incoming);
        if (normalizedTextIntent != null) {
            setIntent(normalizedTextIntent);
        }
        registerPlugin(AutoCapturePlugin.class);
        registerPlugin(FynvoDevicePlugin.class);
        super.onCreate(savedInstanceState);
        FynvoDevicePlugin.applySavedWindowSecurity(this);

        if (normalizedTextIntent == null && isAttachmentShareIntent(incoming)) {
            processAttachmentShareIntent(incoming);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        FynvoDevicePlugin.applySavedWindowSecurity(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        boolean hasStreamAttachment = extractFirstShareUri(intent) != null;
        Intent normalizedTextIntent = hasStreamAttachment ? null : normalizeTextShareIntent(intent);
        if (normalizedTextIntent != null) {
            super.onNewIntent(normalizedTextIntent);
            return;
        }
        super.onNewIntent(intent);
        if (isAttachmentShareIntent(intent)) {
            processAttachmentShareIntent(intent);
        }
    }

    private Intent normalizeTextShareIntent(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        String extracted = null;

        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            String mime = intent.getType();
            if (mime != null && (mime.startsWith("image/") || mime.contains("pdf"))) {
                return null;
            }
            extracted = extractSharedText(intent);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Intent.ACTION_PROCESS_TEXT.equals(action)) {
            CharSequence selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            if (selected != null) extracted = selected.toString();
        } else {
            return null;
        }

        if (extracted == null || extracted.trim().isEmpty()) return null;

        Intent deepLinkIntent = new Intent(intent);
        deepLinkIntent.setAction(Intent.ACTION_VIEW);
        deepLinkIntent.setData(Uri.parse("fynvo://capture?text=" + Uri.encode(extracted.trim())));
        return deepLinkIntent;
    }

    private boolean isAttachmentShareIntent(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return false;
        }
        if (extractFirstShareUri(intent) != null) {
            return true;
        }
        String mime = intent.getType();
        return mime != null && (mime.startsWith("image/") || mime.contains("pdf"));
    }

    @SuppressWarnings("deprecation")
    private Uri extractFirstShareUri(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return null;
        }

        Uri single = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (single != null) return single;

        if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> multi = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (multi != null && !multi.isEmpty() && multi.get(0) != null) {
                return multi.get(0);
            }
        }

        if (intent.getClipData() != null) {
            ClipData clip = intent.getClipData();
            for (int i = 0; i < clip.getItemCount(); i++) {
                ClipData.Item item = clip.getItemAt(i);
                if (item != null && item.getUri() != null) {
                    return item.getUri();
                }
            }
        }
        return null;
    }

    private void processAttachmentShareIntent(Intent intent) {
        Uri attachmentUri = extractFirstShareUri(intent);
        String extraCaption = extractSharedText(intent);

        if (attachmentUri == null) {
            if (extraCaption != null && !extraCaption.trim().isEmpty()) {
                deliverCaptureDeepLink("fynvo://capture?receipt=1&text=" + Uri.encode(extraCaption.trim()));
            }
            return;
        }

        ReceiptOcrHelper.extractReceiptFromUri(this, attachmentUri, intent.getType(), (ocrText) -> {
            String caption = extraCaption != null ? extraCaption.trim() : "";
            String scanned = ocrText != null ? ocrText.trim() : "";
            String combined = (caption + "\n" + scanned).trim();
            deliverCaptureDeepLink("fynvo://capture?receipt=1&text=" + Uri.encode(combined));
        });
    }

    private void deliverCaptureDeepLink(String url) {
        CaptureConfigStore.setPendingShareUrl(this, url);
        runOnUiThread(() -> AutoCapturePlugin.notifyShareCapture(url));
    }

    private String extractSharedText(Intent intent) {
        String extracted = null;
        CharSequence cs = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (cs != null) extracted = cs.toString();
        if ((extracted == null || extracted.trim().isEmpty()) && Build.VERSION.SDK_INT >= 16) {
            extracted = intent.getStringExtra(Intent.EXTRA_HTML_TEXT);
        }
        if (extracted == null || extracted.trim().isEmpty()) {
            extracted = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        }
        if ((extracted == null || extracted.trim().isEmpty()) && intent.getClipData() != null) {
            ClipData clip = intent.getClipData();
            if (clip.getItemCount() > 0 && clip.getItemAt(0) != null) {
                ClipData.Item item = clip.getItemAt(0);
                // Only use ClipData text when it isn't a raw content:// URI string from an image/file attachment
                if (item.getText() != null) {
                    extracted = item.getText().toString();
                }
            }
        }
        return extracted;
    }
}
