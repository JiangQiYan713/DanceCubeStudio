package studio.dancecube.android;

import android.app.Activity;
import android.content.ContentValues;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Receives an exported file from the page in pieces and hands it to the system's "save as" dialog. */
final class ExportBridge {
    static final int REQUEST = 11;
    private static final long MAX_BYTES = 512L << 20;

    private final Activity activity;
    private File file;
    private OutputStream stream;
    private String name;

    ExportBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public synchronized boolean begin(String title) {
        if (file != null) return false;
        try {
            name = title.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
            file = File.createTempFile("export-", ".bin", activity.getCacheDir());
            stream = new FileOutputStream(file);
            return true;
        } catch (Exception e) {
            cancel();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean chunk(String data) {
        try {
            if (stream == null || data.length() > 400000 || file.length() > MAX_BYTES)
                throw new IOException("导出文件过大");
            stream.write(Base64.decode(data, Base64.DEFAULT));
            return true;
        } catch (Exception e) {
            cancel();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized void finish() {
        try {
            stream.close();
            stream = null;
        } catch (Exception e) {
            cancel();
            return;
        }
        activity.runOnUiThread(() -> {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/octet-stream")
                    .putExtra(Intent.EXTRA_TITLE, name);
            try {
                activity.startActivityForResult(intent, REQUEST);
            } catch (Exception e) {
                cancel();
                toast("无法打开保存对话框");
            }
        });
    }

    /**
     * Ends an export of a picture by putting it in the gallery, in Pictures/DanceCube (6.6.0, score pictures).
     * Android 9 and older would need a storage permission for that, so they get the save dialog instead.
     */
    @JavascriptInterface
    public synchronized void finishImage() {
        if (Build.VERSION.SDK_INT < 29 || file == null) {
            finish();
            return;
        }
        try {
            stream.close();
            stream = null;
        } catch (Exception e) {
            cancel();
            return;
        }
        final File picture = file;
        final String title = name;
        file = null;
        new Thread(() -> {
            Uri uri = null;
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, title);
                values.put(MediaStore.Images.Media.MIME_TYPE, title.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg");
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/DanceCube");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);
                uri = activity.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IOException("相册不可用");
                try (InputStream in = new FileInputStream(picture);
                        OutputStream out = activity.getContentResolver().openOutputStream(uri)) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
                }
                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                activity.getContentResolver().update(uri, values, null, null);
                toast("已保存到相册：Pictures/DanceCube");
            } catch (Exception e) {
                if (uri != null) activity.getContentResolver().delete(uri, null, null);
                toast("保存到相册失败：" + e.getMessage());
            } finally {
                picture.delete();
            }
        }).start();
    }

    @JavascriptInterface
    public synchronized void cancel() {
        try {
            if (stream != null) stream.close();
        } catch (IOException ignored) {
            // The temporary file is deleted anyway.
        }
        stream = null;
        if (file != null) file.delete();
        file = null;
    }

    /** Runs on a background thread after the user picked a place. */
    void save(Uri target) {
        try {
            try (InputStream in = new FileInputStream(file);
                    OutputStream out = activity.getContentResolver().openOutputStream(target)) {
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
            }
            toast("导出完成");
        } catch (Exception e) {
            toast("导出失败：" + e.getMessage());
        } finally {
            cancel();
        }
    }

    private void toast(String message) {
        activity.runOnUiThread(() -> Toast.makeText(activity, message, Toast.LENGTH_LONG).show());
    }
}
