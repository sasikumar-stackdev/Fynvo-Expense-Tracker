package com.fynvo.app.device;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.Window;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.documentfile.provider.DocumentFile;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "FynvoDevice")
public class FynvoDevicePlugin extends Plugin {

    private static final String BACKUP_PREFIX = "fynvo-auto-backup-";
    private static final String DEFAULT_FOLDER_SUBPATH = "Fynvo Backups";
    private static final String SECURITY_PREFS = "fynvo_device_security";
    private static final String KEY_PRIVACY_LOCK_ENABLED = "lock_enabled";

    private volatile boolean biometricPromptInFlight = false;
    private volatile boolean pendingPromptOnResume = false;

    public static boolean isPrivacyLockEnabled(Context ctx) {
        return ctx.getApplicationContext()
            .getSharedPreferences(SECURITY_PREFS, Context.MODE_PRIVATE)
            .getBoolean(KEY_PRIVACY_LOCK_ENABLED, false);
    }

    public static void applySavedWindowSecurity(Activity activity) {
        if (activity == null) return;
        applyWindowSecurity(activity, isPrivacyLockEnabled(activity));
    }

    public static void applyWindowSecurity(Activity activity, boolean enabled) {
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            if (window != null) {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                try {
                    activity.setRecentsScreenshotEnabled(!enabled);
                } catch (Exception ignored) {}
            }
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (isPrivacyLockEnabled(getContext()) && !biometricPromptInFlight) {
            pendingPromptOnResume = true;
            notifyListeners("lockRequired", new JSObject(), true);
        }
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        if (isPrivacyLockEnabled(getContext()) && !biometricPromptInFlight) {
            pendingPromptOnResume = true;
            notifyListeners("lockRequired", new JSObject(), true);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        applySavedWindowSecurity(getActivity());
        boolean shouldLock = pendingPromptOnResume && isPrivacyLockEnabled(getContext());
        pendingPromptOnResume = false;
        JSObject data = new JSObject();
        data.put("lockRequired", shouldLock);
        notifyListeners("appResumed", data, false);
    }

    @PluginMethod
    public void setPrivacyScreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        SharedPreferences sp = getContext()
            .getApplicationContext()
            .getSharedPreferences(SECURITY_PREFS, Context.MODE_PRIVATE);
        sp.edit().putBoolean(KEY_PRIVACY_LOCK_ENABLED, enabled).apply();
        if (!enabled) {
            pendingPromptOnResume = false;
        }
        applyWindowSecurity(getActivity(), enabled);
        JSObject res = new JSObject();
        res.put("enabled", enabled);
        call.resolve(res);
    }

    @PluginMethod
    public void checkBiometricSupport(PluginCall call) {
        Context ctx = getContext();
        BiometricManager bm = BiometricManager.from(ctx);
        int bioStatus = bm.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG
                | BiometricManager.Authenticators.BIOMETRIC_WEAK
        );
        boolean hasBiometric = (bioStatus == BiometricManager.BIOMETRIC_SUCCESS);

        KeyguardManager km = (KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
        boolean hasDeviceCredential = km != null && km.isDeviceSecure();

        JSObject res = new JSObject();
        res.put("available", hasBiometric || hasDeviceCredential);
        res.put("hasBiometric", hasBiometric);
        res.put("hasDeviceCredential", hasDeviceCredential);
        call.resolve(res);
    }

    @PluginMethod
    public void authenticateBiometric(PluginCall call) {
        Activity activity = getActivity();
        if (!(activity instanceof FragmentActivity)) {
            JSObject fail = new JSObject();
            fail.put("authenticated", false);
            fail.put("error", "Biometric prompt unavailable in current activity.");
            call.resolve(fail);
            return;
        }

        final String title = call.getString("title", "Unlock Fynvo");
        final String subtitle = call.getString("subtitle", "Verify with fingerprint, face, or phone screen lock");
        final boolean allowDeviceCredential = Boolean.TRUE.equals(
            call.getBoolean("allowDeviceCredential", true)
        );

        biometricPromptInFlight = true;
        pendingPromptOnResume = false;
        FragmentActivity fragmentActivity = (FragmentActivity) activity;
        fragmentActivity.runOnUiThread(() -> {
            try {
                AtomicBoolean settled = new AtomicBoolean(false);
                BiometricPrompt prompt = new BiometricPrompt(
                    fragmentActivity,
                    ContextCompat.getMainExecutor(fragmentActivity),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(
                            @NonNull BiometricPrompt.AuthenticationResult result
                        ) {
                            biometricPromptInFlight = false;
                            if (settled.compareAndSet(false, true)) {
                                JSObject ok = new JSObject();
                                ok.put("authenticated", true);
                                call.resolve(ok);
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            biometricPromptInFlight = false;
                            if (settled.compareAndSet(false, true)) {
                                JSObject err = new JSObject();
                                err.put("authenticated", false);
                                err.put("error", errString.toString());
                                err.put("errorCode", errorCode);
                                call.resolve(err);
                            }
                        }
                    }
                );

                BiometricPrompt.PromptInfo.Builder builder = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title != null ? title : "Unlock Fynvo")
                    .setSubtitle(subtitle != null ? subtitle : "Verify identity");

                if (allowDeviceCredential) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        builder.setAllowedAuthenticators(
                            BiometricManager.Authenticators.BIOMETRIC_STRONG
                                | BiometricManager.Authenticators.BIOMETRIC_WEAK
                                | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                        );
                    } else {
                        //noinspection deprecation
                        builder.setDeviceCredentialAllowed(true);
                    }
                } else {
                    builder
                        .setAllowedAuthenticators(
                            BiometricManager.Authenticators.BIOMETRIC_STRONG
                                | BiometricManager.Authenticators.BIOMETRIC_WEAK
                        )
                        .setNegativeButtonText("Use PIN");
                }

                prompt.authenticate(builder.build());
            } catch (Exception ex) {
                biometricPromptInFlight = false;
                JSObject err = new JSObject();
                err.put("authenticated", false);
                err.put("error", ex.getMessage() != null ? ex.getMessage() : "Biometric failed");
                call.resolve(err);
            }
        });
    }

    @PluginMethod
    public void pickBackupFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleFolderPicked");
    }

    @ActivityCallback
    private void handleFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject out = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            out.put("picked", false);
            call.resolve(out);
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            out.put("picked", false);
            call.resolve(out);
            return;
        }

        Context ctx = getContext();
        try {
            int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            ctx.getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (Exception ignored) {
            // Some SAF providers do not require persistable flags; continue cleanly.
        }

        String label = "Selected Folder";
        try {
            DocumentFile root = DocumentFile.fromTreeUri(ctx, treeUri);
            if (root != null && root.getName() != null && !root.getName().trim().isEmpty()) {
                label = root.getName().trim();
            }
        } catch (Exception ignored) {
        }

        out.put("picked", true);
        out.put("uri", treeUri.toString());
        out.put("displayName", label);
        call.resolve(out);
    }

    @PluginMethod
    public void writeRollingBackup(PluginCall call) {
        String filename = call.getString("filename", "");
        String content = call.getString("content", "");
        String folderUri = call.getString("folderUri", "");
        int maxCopies = Math.max(1, Math.min(30, call.getInt("maxCopies", 5)));

        if (filename == null || filename.trim().isEmpty() || content == null) {
            JSObject err = new JSObject();
            err.put("saved", false);
            err.put("error", "Missing backup filename or content.");
            call.resolve(err);
            return;
        }

        Context ctx = getContext();
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);

        if (folderUri != null && !folderUri.trim().isEmpty()) {
            JSObject safRes = writeToSafFolder(ctx, Uri.parse(folderUri), filename, bytes, maxCopies);
            if (safRes != null) {
                call.resolve(safRes);
                return;
            }
        }

        JSObject defaultRes = writeToDefaultDocumentsFolder(ctx, filename, bytes, maxCopies);
        call.resolve(defaultRes);
    }

    private JSObject writeToSafFolder(
        Context ctx,
        Uri treeUri,
        String filename,
        byte[] bytes,
        int maxCopies
    ) {
        try {
            DocumentFile root = DocumentFile.fromTreeUri(ctx, treeUri);
            if (root == null || !root.canWrite()) return null;

            DocumentFile existingSameName = root.findFile(filename);
            if (existingSameName != null) {
                existingSameName.delete();
            }

            DocumentFile created = root.createFile("application/json", filename);
            if (created == null) return null;

            try (OutputStream out = ctx.getContentResolver().openOutputStream(created.getUri(), "w")) {
                if (out == null) return null;
                out.write(bytes);
                out.flush();
            }

            List<DocumentFile> backups = new ArrayList<>();
            for (DocumentFile f : root.listFiles()) {
                String n = f.getName();
                if (f.isFile() && n != null && n.startsWith(BACKUP_PREFIX) && n.endsWith(".json")) {
                    backups.add(f);
                }
            }
            Collections.sort(backups, (a, b) -> {
                String na = a.getName() != null ? a.getName() : "";
                String nb = b.getName() != null ? b.getName() : "";
                return nb.compareTo(na);
            });
            for (int i = maxCopies; i < backups.size(); i++) {
                backups.get(i).delete();
            }

            JSObject res = new JSObject();
            res.put("saved", true);
            res.put("mode", "saf");
            res.put("folderLabel", root.getName() != null ? root.getName() : "Selected Folder");
            res.put("keptCopies", Math.min(maxCopies, backups.size()));
            return res;
        } catch (Exception e) {
            return null;
        }
    }

    private JSObject writeToDefaultDocumentsFolder(
        Context ctx,
        String filename,
        byte[] bytes,
        int maxCopies
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                ContentResolver resolver = ctx.getContentResolver();
                String relativePath = Environment.DIRECTORY_DOCUMENTS + "/" + DEFAULT_FOLDER_SUBPATH;

                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                values.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri itemUri = resolver.insert(collection, values);
                if (itemUri != null) {
                    try (OutputStream out = resolver.openOutputStream(itemUri)) {
                        if (out != null) {
                            out.write(bytes);
                            out.flush();
                        }
                    }
                    values.clear();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(itemUri, values, null, null);

                    int kept = pruneMediaStoreBackups(resolver, collection, relativePath, maxCopies);
                    JSObject res = new JSObject();
                    res.put("saved", true);
                    res.put("mode", "documents");
                    res.put("folderLabel", "Documents/Fynvo Backups");
                    res.put("keptCopies", Math.max(1, kept));
                    return res;
                }
            } catch (Exception ignored) {
                // Fall back to app-private external Documents folder below.
            }
        }

        try {
            File baseDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
            if (baseDir == null) baseDir = ctx.getFilesDir();
            File folder = new File(baseDir, DEFAULT_FOLDER_SUBPATH);
            if (!folder.exists()) {
                folder.mkdirs();
            }
            File target = new File(folder, filename);
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(bytes);
                fos.flush();
            }

            File[] files = folder.listFiles((dir, name) ->
                name.startsWith(BACKUP_PREFIX) && name.endsWith(".json")
            );
            int keptCount = 1;
            if (files != null) {
                Arrays.sort(files, Comparator.comparing(File::getName).reversed());
                keptCount = Math.min(maxCopies, files.length);
                for (int i = maxCopies; i < files.length; i++) {
                    files[i].delete();
                }
            }

            JSObject res = new JSObject();
            res.put("saved", true);
            res.put("mode", "app_documents");
            res.put("folderLabel", "App Documents/Fynvo Backups");
            res.put("keptCopies", keptCount);
            return res;
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("saved", false);
            err.put("error", e.getMessage() != null ? e.getMessage() : "Backup write failed");
            return err;
        }
    }

    private int pruneMediaStoreBackups(
        ContentResolver resolver,
        Uri collection,
        String relativePath,
        int maxCopies
    ) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return 1;
        List<Long> ids = new ArrayList<>();
        String[] projection = new String[] {
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME
        };
        String selection = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND "
            + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?";
        String[] args = new String[] { relativePath + "%", BACKUP_PREFIX + "%.json" };

        try (Cursor cursor = resolver.query(
            collection,
            projection,
            selection,
            args,
            MediaStore.MediaColumns.DISPLAY_NAME + " DESC"
        )) {
            if (cursor != null) {
                int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
                while (cursor.moveToNext()) {
                    ids.add(cursor.getLong(idCol));
                }
            }
        } catch (Exception ignored) {
            return 1;
        }

        for (int i = maxCopies; i < ids.size(); i++) {
            try {
                Uri delUri = ContentUris.withAppendedId(collection, ids.get(i));
                resolver.delete(delUri, null, null);
            } catch (Exception ignored) {
            }
        }
        return Math.min(maxCopies, ids.size());
    }
}
