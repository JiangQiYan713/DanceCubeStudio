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
    private SharedPreferences prefs;

    /*
     * 6.20.0: nothing here may touch the Activity's Context. MainActivity makes this bridge as a field, before
     * the Activity is attached; 6.19.0 read SharedPreferences in this constructor and the app crashed at start
     * (NullPointerException in ContextWrapper). The preferences are opened on first use.
     */
    IconBridge(Activity activity) {
        this.activity = activity;
    }

    private SharedPreferences prefs() {
        if (prefs == null) prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return prefs;
    }

    private static boolean known(String id) {
        for (String t : THEMES) if (t.equals(id)) return true;
        return false;
    }

    /** The theme whose icon the launcher should show (applied when the app goes to the background). */
    @JavascriptInterface
    public void set(String id) {
        if (id == null || !known(id)) id = "neon";
        try {
            prefs().edit().putString("want", id).apply();
        } catch (RuntimeException ignored) {
            // (the icon is only decoration: never let it break the page)
        }
    }

    /** The theme whose icon the launcher shows now. */
    @JavascriptInterface
    public String current() {
        try {
            return prefs().getString("now", "neon");
        } catch (RuntimeException e) {
            return "neon";
        }
    }

    /** Called from onStop: enables the wanted launcher entry and disables the others. */
    void applyPending() {
        try {
            SharedPreferences prefs = prefs();
            String want = prefs.getString("want", null), now = prefs.getString("now", "neon");
            if (want == null || want.equals(now)) return;
            PackageManager pm = activity.getPackageManager();
            String pkg = activity.getPackageName();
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
        } catch (Throwable ignored) {
            // A launcher entry is missing (an older build): keep the icon as it is.
        }
    }
}
