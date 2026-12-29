package studio.dancecube.android;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.webkit.JavascriptInterface;

/*
 * 6.18.24 应用图标随主题 (window.DCIcon): the page names the theme the user picked, and the launcher icon
 * follows it. Each built-in theme has its own launcher entry (an activity-alias of MainActivity, see
 * AndroidManifest.xml and tools/android-icons.cjs); exactly one is enabled. The switch is made only when the
 * app goes to the background (onStop), as switching launcher entries can close the app on some launchers.
 */
final class IconBridge {
    static final String[] THEMES = IconThemes.IDS;
    private static final String PREFS = "app-icon";
    private final Activity activity;
    private final SharedPreferences prefs;

    IconBridge(Activity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean known(String id) {
        for (String t : THEMES) if (t.equals(id)) return true;
        return false;
    }

    /** The theme whose icon the launcher should show (applied when the app goes to the background). */
    @JavascriptInterface
    public void set(String id) {
        if (id == null || !known(id)) id = "neon";
        prefs.edit().putString("want", id).apply();
    }

    /** The theme whose icon the launcher shows now. */
    @JavascriptInterface
    public String current() {
        return prefs.getString("now", "neon");
    }

    /** Called from onStop: enables the wanted launcher entry and disables the others. */
    void applyPending() {
        String want = prefs.getString("want", null), now = prefs.getString("now", "neon");
        if (want == null || want.equals(now)) return;
        PackageManager pm = activity.getPackageManager();
        String pkg = activity.getPackageName();
        try {
            // (the new one first, so there is never a moment without a launcher entry)
            pm.setComponentEnabledSetting(new ComponentName(pkg, pkg + ".Icon_" + want),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            for (String t : THEMES)
                if (!t.equals(want))
                    pm.setComponentEnabledSetting(new ComponentName(pkg, pkg + ".Icon_" + t),
                            "neon".equals(t) ? PackageManager.COMPONENT_ENABLED_STATE_DISABLED
                                    : PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
                            PackageManager.DONT_KILL_APP);
            prefs.edit().putString("now", want).apply();
        } catch (RuntimeException ignored) {
            // A launcher entry is missing (an older build): keep the icon as it is.
        }
    }
}
