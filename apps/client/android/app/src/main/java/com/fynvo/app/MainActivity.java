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

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        Intent incoming = getIntent();
        Intent normalizedTextIntent = normalizeTextShareIntent(incoming);
        if (normalizedTextIntent != null) {
            setIntent(normalizedTextIntent);
        }
        registerPlugin(AutoCapturePlugin.class);
        registerPlugin(FynvoDevicePlugin.class);
        super.onCreate(savedInstanceState);

        if (normalizedTextIntent == null && isImageShareIntent(incoming)) {
            processImageShareIntent(incoming);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        Intent normalizedTextIntent = normalizeTextShareIntent(intent);
        if (normalizedTextIntent != null) {
            super.onNewIntent(normalizedTextIntent);
            return;
        }
        super.onNewIntent(intent);
        if (isImageShareIntent(intent)) {
            processImageShareIntent(intent);
        }
    }

    private Intent normalizeTextShareIntent(Intent intent) {
        if (intent == null) return null;
        String action = intent.getAction();
        String extracted = null;

        if (Intent.ACTION_SEND.equals(action)) {
            String mime = intent.getType();
            if (mime != null && mime.startsWith("image/")) {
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

    private boolean isImageShareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        String mime = intent.getType();
        return mime != null && mime.startsWith("image/");
    }

    @SuppressWarnings("deprecation")
    private void processImageShareIntent(Intent intent) {
        Uri imageUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (imageUri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
            imageUri = intent.getClipData().getItemAt(0).getUri();
        }
        String extraCaption = extractSharedText(intent);

        if (imageUri == null) {
            if (extraCaption != null && !extraCaption.trim().isEmpty()) {
                deliverCaptureDeepLink("fynvo://capture?receipt=1&text=" + Uri.encode(extraCaption.trim()));
            }
            return;
        }

        ReceiptOcrHelper.extractReceiptText(this, imageUri, (ocrText) -> {
            String combined = ((extraCaption != null ? extraCaption.trim() : "") + "\n" + (ocrText != null ? ocrText : "")).trim();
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
                CharSequence clipText = clip.getItemAt(0).coerceToText(this);
                if (clipText != null) extracted = clipText.toString();
            }
        }
        return extracted;
    }
}
