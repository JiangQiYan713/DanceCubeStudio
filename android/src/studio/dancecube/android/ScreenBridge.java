package studio.dancecube.android;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.webkit.JavascriptInterface;

/**
 * Lets the page choose the screen direction. The fixed directions ignore both the system's rotation lock and
 * the gravity sensor. The choice is remembered, so that the start screen already has it at the next launch.
 */
final class ScreenBridge {
    private static final String STORE = "screen", KEY = "direction";

    private final Activity activity;
    private final SharedPreferences store;

    ScreenBridge(Activity activity) {
        this.activity = activity;
        store = activity.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    static int orientation(String direction) {
        if ("landscape".equals(direction)) return ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;
        if ("landscape-reverse".equals(direction)) return ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE;
        if ("portrait".equals(direction)) return ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
        return ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
    }

    void restore() {
        apply(store.getString(KEY, "system"));
    }

    @JavascriptInterface
    public void direction(final String direction) {
        store.edit().putString(KEY, direction).apply();
        activity.runOnUiThread(() -> apply(direction));
    }

    private void apply(String direction) {
        int wanted = orientation(direction);
        if (activity.getRequestedOrientation() != wanted) activity.setRequestedOrientation(wanted);
    }
}
