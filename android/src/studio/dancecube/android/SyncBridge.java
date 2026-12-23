package studio.dancecube.android;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 曲库同步到外部存储 (6.12.0, Android only). The user chooses a folder in the system dialog, which grants
 * this app that folder and nothing else (no "all files" permission). The page then writes the library
 * there as group folder / song folder / files, one file at a time in base64 pieces. Paths are relative to
 * the chosen folder; ".." and empty names are refused. Calls come on a binder thread.
 */
final class SyncBridge {
    static final int REQUEST = 14;
    private static final String PREFS = "library-sync", ENABLED = "enabled", TREE = "tree";
    private static final long MAX_BYTES = 256L << 20;

    private final Activity activity;
    private final Callback page;
    private final Map<String, String> ids = new HashMap<>();
    private OutputStream stream;
    private long written;

    interface Callback {
        void tell(String function, String json);
    }

    SyncBridge(Activity activity, Callback page) {
        this.activity = activity;
        this.page = page;
    }

    private SharedPreferences prefs() {
        return activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
    }

    private Uri tree() {
        String text = prefs().getString(TREE, null);
        return text == null ? null : Uri.parse(text);
    }

    private boolean granted(Uri tree) {
        if (tree == null) return false;
        for (UriPermission p : activity.getContentResolver().getPersistedUriPermissions())
            if (p.getUri().equals(tree) && p.isWritePermission() && p.isReadPermission()) return true;
        return false;
    }

    @JavascriptInterface
    public String status() {
        JSONObject out = new JSONObject();
        try {
            Uri tree = tree();
            out.put("bridge", 1);
            out.put("enabled", prefs().getBoolean(ENABLED, false));
            out.put("chosen", tree != null);
            out.put("granted", granted(tree));
            out.put("name", tree == null ? "" : label(tree));
        } catch (JSONException ignored) {
            // Plain values only.
        }
        return out.toString();
    }

    @JavascriptInterface
    public void setEnabled(boolean on) {
        prefs().edit().putBoolean(ENABLED, on).apply();
    }

    /** Step 2/3: the system folder dialog. The answer comes as window.DCSyncResult(status). */
    @JavascriptInterface
    public void choose() {
        activity.runOnUiThread(() -> {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
            try {
                activity.startActivityForResult(intent, REQUEST);
            } catch (Exception e) {
                page.tell("DCSyncResult", status());
            }
        });
    }

    /** From MainActivity.onActivityResult. */
    void chosen(Uri tree) {
        if (tree != null) {
            try {
                ContentResolver resolver = activity.getContentResolver();
                Uri old = tree();
                if (old != null && !old.equals(tree))
                    try {
                        resolver.releasePersistableUriPermission(old, Intent.FLAG_GRANT_READ_URI_PERMISSION
                                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    } catch (Exception ignored) {
                        // Already gone.
                    }
                resolver.takePersistableUriPermission(tree,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                prefs().edit().putString(TREE, tree.toString()).apply();
                synchronized (this) {
                    ids.clear();
                }
            } catch (Exception ignored) {
                // The status tells the page that nothing was granted.
            }
        }
        page.tell("DCSyncResult", status());
    }

    /** Writes and removes a small file: proves that the folder can be written now. */
    @JavascriptInterface
    public synchronized boolean check() {
        Uri tree = tree();
        if (!granted(tree)) return false;
        try {
            String id = find(tree, "", true);
            Uri probe = DocumentsContract.createDocument(activity.getContentResolver(),
                    DocumentsContract.buildDocumentUriUsingTree(tree, id), "text/plain", ".dancecube-check");
            if (probe == null) return false;
            try (OutputStream out = activity.getContentResolver().openOutputStream(probe, "wt")) {
                out.write('1');
            }
            DocumentsContract.deleteDocument(activity.getContentResolver(), probe);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean begin(String path) {
        close();
        Uri tree = tree();
        if (!granted(tree) || !valid(path)) return false;
        try {
            int slash = path.lastIndexOf('/');
            String folder = slash < 0 ? "" : path.substring(0, slash), name = path.substring(slash + 1);
            String parent = find(tree, folder, true);
            String id = child(tree, parent, name);
            Uri file = id != null ? DocumentsContract.buildDocumentUriUsingTree(tree, id)
                    : DocumentsContract.createDocument(activity.getContentResolver(),
                            DocumentsContract.buildDocumentUriUsingTree(tree, parent), "application/octet-stream", name);
            if (file == null) return false;
            stream = activity.getContentResolver().openOutputStream(file, "wt");
            written = 0;
            return stream != null;
        } catch (Exception e) {
            synchronized (this) {
                ids.clear();
            }
            close();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean chunk(String data) {
        try {
            if (stream == null || data.length() > 1_400_000) throw new IOException("piece");
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            written += bytes.length;
            if (written > MAX_BYTES) throw new IOException("too large");
            stream.write(bytes);
            return true;
        } catch (Exception e) {
            close();
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean finish() {
        if (stream == null) return false;
        try {
            stream.close();
            stream = null;
            return true;
        } catch (Exception e) {
            stream = null;
            return false;
        }
    }

    /** Removes a file or a folder this app wrote (the page keeps the list of what it wrote). */
    @JavascriptInterface
    public synchronized boolean remove(String path) {
        Uri tree = tree();
        if (!granted(tree) || !valid(path)) return false;
        try {
            String id = find(tree, path, false);
            if (id == null) return true;
            boolean gone = DocumentsContract.deleteDocument(activity.getContentResolver(),
                    DocumentsContract.buildDocumentUriUsingTree(tree, id));
            ids.keySet().removeIf((k) -> k.equals(path) || k.startsWith(path + "/"));
            return gone;
        } catch (Exception e) {
            ids.clear();
            return false;
        }
    }

    private void close() {
        if (stream != null)
            try {
                stream.close();
            } catch (IOException ignored) {
                // Nothing more to do.
            }
        stream = null;
    }

    private static boolean valid(String path) {
        if (path == null || path.isEmpty() || path.length() > 1000) return false;
        for (String part : path.split("/", -1))
            if (part.isEmpty() || part.equals(".") || part.equals("..") || part.matches(".*[\\\\:*?\"<>|\\p{Cntrl}].*"))
                return false;
        return true;
    }

    /** The document id of a folder or file under the tree, made (as folders) when `make`; null if absent. */
    private String find(Uri tree, String path, boolean make) throws Exception {
        String id = DocumentsContract.getTreeDocumentId(tree);
        if (path.isEmpty()) return id;
        StringBuilder sofar = new StringBuilder();
        for (String part : path.split("/")) {
            sofar.append(sofar.length() > 0 ? "/" : "").append(part);
            String known = ids.get(sofar.toString());
            if (known != null) {
                id = known;
                continue;
            }
            String next = child(tree, id, part);
            if (next == null) {
                if (!make) return null;
                Uri made = DocumentsContract.createDocument(activity.getContentResolver(),
                        DocumentsContract.buildDocumentUriUsingTree(tree, id), Document.MIME_TYPE_DIR, part);
                if (made == null) throw new IOException("无法创建文件夹 " + part);
                next = DocumentsContract.getDocumentId(made);
            }
            ids.put(sofar.toString(), next);
            id = next;
        }
        return id;
    }

    private String child(Uri tree, String parent, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent);
        try (Cursor c = activity.getContentResolver().query(children,
                new String[] {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            while (c != null && c.moveToNext())
                if (name.equals(c.getString(1))) return c.getString(0);
        } catch (Exception ignored) {
            // Treated as absent.
        }
        return null;
    }

    /** "主存储/Documents/DanceCube" from a tree id such as "primary:Documents/DanceCube". */
    private static String label(Uri tree) {
        try {
            String id = DocumentsContract.getTreeDocumentId(tree);
            int colon = id.indexOf(':');
            String volume = colon < 0 ? id : id.substring(0, colon), rest = colon < 0 ? "" : id.substring(colon + 1);
            return ("primary".equals(volume) ? "主存储" : volume) + (rest.isEmpty() ? "" : "/" + rest);
        } catch (Exception e) {
            return tree.toString();
        }
    }
}
