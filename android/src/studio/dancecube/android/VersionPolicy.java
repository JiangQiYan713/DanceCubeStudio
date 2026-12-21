package studio.dancecube.android;

import java.math.BigInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Compares the root VERSION files of the installed site and of the repository. */
final class VersionPolicy {
    private static final Pattern FORMAT =
            Pattern.compile("(\\d{1,9})\\.(\\d{1,9})\\.(\\d{1,9})(?:-([0-9A-Za-z.-]{1,40}))?");

    private VersionPolicy() {}

    /** Returns the cleaned version, or null when the text is not a version (an error page, for example). */
    static String clean(String text) {
        if (text == null || text.length() > 200) return null;
        String value = text.replace("\uFEFF", "").trim();
        return FORMAT.matcher(value).matches() ? value : null;
    }

    static boolean newer(String remote, String local) {
        String there = clean(remote), here = clean(local);
        if (there == null) return false;
        if (here == null) return true;
        Matcher a = FORMAT.matcher(there), b = FORMAT.matcher(here);
        if (!a.matches() || !b.matches()) return false;
        for (int i = 1; i <= 3; i++) {
            int order = new BigInteger(a.group(i)).compareTo(new BigInteger(b.group(i)));
            if (order != 0) return order > 0;
        }
        // 6.2.0 is newer than 6.2.0-beta; two different previews are not ordered.
        return a.group(4) == null && b.group(4) != null;
    }
}
