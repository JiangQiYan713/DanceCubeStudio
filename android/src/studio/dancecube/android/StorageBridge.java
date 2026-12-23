package studio.dancecube.android;

import android.app.Activity;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.IOException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 存储明细 on Android (6.11.1): what the app keeps on the device beyond what the page can see itself
 * (the installed website, the WebView's own cache), and a way to empty that cache.
 * Calls come on a binder thread; folders are walked without following links.
 */
final class StorageBridge {
    private final Activity activity;
    private final Runnable clearWebCache;

    StorageBridge(Activity activity, Runnable clearWebCache) {
        this.activity = activity;
        this.clearWebCache = clearWebCache;
    }

    @JavascriptInterface
    public String info() {
        JSONObject out = new JSONObject();
        try {
            File data = new File(activity.getApplicationInfo().dataDir), files = activity.getFilesDir(),
                    webview = new File(data, "app_webview");
            long total = size(data),
                    site = size(new File(files, "site")) + size(new File(files, "site-old"))
                            + size(new File(files, "site-staging")),
                    cache = size(activity.getCacheDir()) + size(activity.getCodeCacheDir()),
                    web = size(webview),
                    indexedDB = size(new File(webview, "Default/IndexedDB"));
            out.put("bridge", 1);
            out.put("total", total);
            out.put("site", site);
            out.put("cache", cache);
            out.put("webview", web);
            out.put("indexedDB", indexedDB);
            out.put("other", Math.max(0, total - site - cache - web));
        } catch (JSONException ignored) {
            // Plain values only.
        }
        return out.toString();
    }

    /** Empties the WebView cache and the app's cache folder (a downloaded update APK is kept). */
    @JavascriptInterface
    public void clearCache() {
        activity.runOnUiThread(clearWebCache);
        File[] list = activity.getCacheDir().listFiles();
        if (list != null)
            for (File f : list)
                if (!ApkProvider.NAME.equals(f.getName())) remove(f);
    }

    static long size(File f) {
        if (f == null || !f.exists() || linked(f)) return 0;
        if (f.isFile()) return f.length();
        long sum = 0;
        File[] list = f.listFiles();
        if (list != null) for (File child : list) sum += size(child);
        return sum;
    }

    /** A link to elsewhere: its real path is not its own name in its folder's real path. */
    private static boolean linked(File f) {
        try {
            File parent = f.getAbsoluteFile().getParentFile();
            return parent != null
                    && !f.getCanonicalPath().equals(new File(parent.getCanonicalPath(), f.getName()).getPath());
        } catch (IOException e) {
            return true;
        }
    }

    private static void remove(File f) {
        if (linked(f)) return;
        File[] list = f.isDirectory() ? f.listFiles() : null;
        if (list != null) for (File child : list) remove(child);
        f.delete();
    }
}
