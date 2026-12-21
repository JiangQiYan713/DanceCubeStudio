package studio.dancecube.android;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reads the public repository through GitHub, or through acceleration nodes when GitHub is slow or blocked.
 *
 * Nodes only carry bytes. What the bytes must be comes from a file list with hashes: GitHub's own list
 * first, jsDelivr's list when GitHub's API cannot be reached. A file that does not match is thrown away
 * and fetched from the next node.
 */
class GitHubSource {
    static final String REPOSITORY = "JiangQiYan713/DanceCubeStudio";
    static final String BRANCH = "main";
    static final String AGENT = "DanceCubeStudio-Android";
    private static final int CONNECT_MS = 6000, READ_MS = 20000;
    /** Files outside dist/ keep their repository path behind a slash, so they cannot clash with the site. */
    private static final String VERSION = "/VERSION", APP = "/android/release.json";
    private static final Pattern APP_FILE = Pattern.compile("[\\w.-]+/[\\w.-]+\\.apk"), SHA256 = Pattern.compile("[0-9a-f]{64}");
    private static final long MAX_APP = 64L << 20;
    private static final Pattern COMMIT = Pattern.compile("[0-9a-f]{40}");
    private static final Pattern HEAD = Pattern.compile("([0-9a-f]{40}) refs/heads/" + BRANCH + "\n");
    /** Proxies of different operators that also pass on GitHub's git server. */
    private static final String[] REF_NODES = {
        "https://gh-proxy.com/", "https://gh.monlor.com/", "https://ghproxy.imciel.com/", "https://fastgit.cc/",
    };

    private static final String RAW = "https://raw.githubusercontent.com/" + REPOSITORY + "/{ref}/{path}";

    /**
     * Tried one after the other, from the top; {ref} and {path} are filled in. A node that fails moves to the
     * end, one that works keeps being used: see {@link #ranked()}. All of them answered from China, Japan,
     * the USA, Germany and Brazil when they were chosen. Neighbours belong to different operators.
     */
    static final String[] NODES = {
        RAW,
        "https://cdn.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://gh-proxy.com/" + RAW,
        "https://fastly.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://gh.monlor.com/" + RAW,
        "https://gcore.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://gh-proxy.org/" + RAW,
        "https://cdn.jsdmirror.com/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://ghproxy.imciel.com/" + RAW,
        "https://testingcf.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://hk.gh-proxy.org/" + RAW,
        "https://v6.gh-proxy.org/" + RAW,
        "https://edgeone.gh-proxy.org/" + RAW,
        "https://quantil.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://cdn.gh-proxy.org/" + RAW,
        "https://jsdelivr.b-cdn.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://fastgit.cc/" + RAW,
    };

    /** Where the installation file of the app comes from, in this order. All of them pass on release files. */
    static final String[] APP_NODES = {
        "", "https://gh-proxy.com/", "https://gh.monlor.com/", "https://ghproxy.imciel.com/", "https://gh-proxy.org/",
        "https://hk.gh-proxy.org/", "https://v6.gh-proxy.org/", "https://edgeone.gh-proxy.org/",
        "https://cdn.gh-proxy.org/", "https://fastgit.cc/",
    };

    /** The newest APK, as described by android/release.json in the repository. */
    static final class AppRelease {
        final String version, file, sha256;
        final long code, size;

        AppRelease(JSONObject json) throws IOException {
            version = VersionPolicy.clean(json.optString("version"));
            code = json.optLong("versionCode");
            size = json.optLong("size");
            file = json.optString("file");
            sha256 = json.optString("sha256");
            if (version == null || code <= 0 || size <= 0 || size > MAX_APP || !APP_FILE.matcher(file).matches()
                    || file.contains("..") || !SHA256.matcher(sha256).matches())
                throw new IOException("应用更新信息无效");
        }
    }

    static final class Entry {
        final String path, algorithm, hash;
        final long size;

        Entry(String path, long size, String algorithm, String hash) {
            this.path = path;
            this.size = size;
            this.algorithm = algorithm;
            this.hash = hash;
        }
    }

    static final class Listing {
        final String ref, version;
        final List<Entry> files;

        Listing(String ref, String version, List<Entry> files) {
            this.ref = ref;
            this.version = version;
            this.files = files;
        }
    }

    /** Lower is better: milliseconds of the last success, plus a penalty for every failure. */
    private final Map<String, Long> score = new ConcurrentHashMap<>();

    /** Told which node is being tried while the connection is set up, for the start screen. */
    volatile SiteInstaller.Progress watcher;

    /** Overridden by the tests. */
    protected InputStream open(String url, String accept) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(CONNECT_MS);
        connection.setReadTimeout(READ_MS);
        connection.setRequestProperty("User-Agent", AGENT);
        connection.setRequestProperty("Cache-Control", "no-cache");
        if (accept != null) connection.setRequestProperty("Accept", accept);
        int code = connection.getResponseCode();
        if (code != 200 || !"https".equals(connection.getURL().getProtocol())) {
            connection.disconnect();
            throw new IOException("HTTP " + code + " · " + new URL(url).getHost());
        }
        return connection.getInputStream();
    }

    private static byte[] readAll(InputStream in, long limit) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) != -1; ) {
                out.write(buffer, 0, n);
                if (out.size() > limit) throw new IOException("响应过大");
            }
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private String text(String url, String accept, long limit) throws IOException {
        return new String(readAll(open(url, accept), limit), "UTF-8");
    }

    /**
     * Current commit of the branch. Every node returns the same files for a commit, while each one keeps its
     * own, possibly hours old, copy of a branch. The branch name is only used when nobody tells the commit.
     */
    String resolve() {
        try {
            String url = "https://api.github.com/repos/" + REPOSITORY + "/commits/" + BRANCH;
            String sha = text(url, "application/vnd.github.sha", 200).trim();
            if (COMMIT.matcher(sha).matches()) return sha;
        } catch (IOException ignored) {
            // Ask GitHub's git server next.
        }
        String sha = head("");
        if (sha != null) return sha;
        // The hashes of the files depend on this commit, so no single node is trusted with it.
        List<String> answers = new ArrayList<>();
        for (String node : REF_NODES) {
            sha = head(node);
            if (sha == null) continue;
            if (answers.contains(sha)) return sha;
            answers.add(sha);
        }
        return BRANCH;
    }

    private String head(String node) {
        try {
            String refs = text(node + "https://github.com/" + REPOSITORY + ".git/info/refs?service=git-upload-pack",
                    null, 1 << 20);
            Matcher match = HEAD.matcher(refs);
            return match.find() ? match.group(1) : null;
        } catch (IOException e) {
            return null;
        }
    }

    /** The published version, from the first node that answers with a valid one. */
    String version(String ref) throws IOException {
        IOException last = null;
        for (String node : ranked()) {
            try {
                long started = System.currentTimeMillis();
                String value = VersionPolicy.clean(text(address(node, ref, "VERSION"), null, 200));
                if (value == null) throw new IOException("VERSION 内容无效 · " + host(node));
                score.put(node, System.currentTimeMillis() - started);
                return value;
            } catch (IOException e) {
                fail(node);
                last = e;
            }
        }
        throw last;
    }

    Listing listing() throws IOException {
        String ref = resolve();
        List<Entry> files = entries(ref);
        // Nodes cache a branch for hours, each on its own. The version must belong to this very list,
        // or old files could be recorded as the new version.
        Entry version = take(files, VERSION);
        if (version == null) throw new IOException("仓库根目录没有 VERSION");
        take(files, APP);
        return new Listing(ref, verifiedVersion(ref, version), files);
    }

    private static Entry take(List<Entry> files, String path) {
        for (Entry entry : files)
            if (entry.path.equals(path)) {
                files.remove(entry);
                return entry;
            }
        return null;
    }

    private List<Entry> entries(String ref) throws IOException {
        try {
            return official(ref);
        } catch (Exception first) {
            try {
                return delivered(ref);
            } catch (Exception second) {
                throw new IOException("无法取得文件清单：" + first.getMessage() + "；" + second.getMessage());
            }
        }
    }

    private String verifiedVersion(String ref, Entry entry) throws IOException {
        String value = VersionPolicy.clean(verifiedText(ref, entry));
        if (value == null) throw new IOException("VERSION 内容无效");
        return value;
    }

    private String verifiedText(String ref, Entry entry) throws IOException {
        File file = File.createTempFile("dancecube-text-", null);
        try {
            fetch(ref, entry, file);
            return new String(readAll(new FileInputStream(file), 1 << 16), "UTF-8");
        } finally {
            file.delete();
        }
    }

    /** The published APK, or null when the repository names none. */
    AppRelease appRelease() throws IOException {
        String ref = resolve();
        Entry entry = take(entries(ref), APP);
        if (entry == null) return null;
        try {
            return new AppRelease(new JSONObject(verifiedText(ref, entry)));
        } catch (JSONException e) {
            throw new IOException("应用更新信息无效");
        }
    }

    /** Downloads the APK from one node after the other until the file matches the published hash. */
    void fetchApp(AppRelease app, File target, SiteInstaller.Progress progress) throws IOException {
        Entry entry = new Entry(app.file, app.size, "sha256-hex", app.sha256);
        IOException last = null;
        for (int i = 0; i < APP_NODES.length; i++) {
            if (Thread.currentThread().isInterrupted()) throw new IOException("已取消");
            String url = APP_NODES[i] + "https://github.com/" + REPOSITORY + "/releases/download/" + app.file;
            progress.node(i + 1, APP_NODES.length, host(url));
            try {
                save(open(url, null), target, app.size);
                if (matches(target, entry)) return;
                throw new IOException("校验不一致 · " + host(url));
            } catch (IOException e) {
                target.delete();
                last = e;
            }
        }
        throw new IOException("安装包下载失败：" + last.getMessage(), last);
    }

    private List<Entry> official(String ref) throws Exception {
        String url = "https://api.github.com/repos/" + REPOSITORY + "/git/trees/" + ref + "?recursive=1";
        JSONObject tree = new JSONObject(text(url, "application/vnd.github+json", 8L << 20));
        if (tree.optBoolean("truncated")) throw new IOException("文件清单不完整");
        JSONArray list = tree.getJSONArray("tree");
        List<Entry> files = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            if (!"blob".equals(item.getString("type"))) continue;
            add(files, item.getString("path"), item.getLong("size"), "git", item.getString("sha"));
        }
        return files;
    }

    private List<Entry> delivered(String ref) throws Exception {
        String url = "https://data.jsdelivr.com/v1/packages/gh/" + REPOSITORY + "@" + ref + "?structure=flat";
        JSONArray list = new JSONObject(text(url, null, 8L << 20)).getJSONArray("files");
        List<Entry> files = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.getJSONObject(i);
            add(files, item.getString("name").substring(1), item.getLong("size"), "sha256", item.getString("hash"));
        }
        return files;
    }

    /** Keeps the website only. The installers offered for download are not part of the app. */
    private static void add(List<Entry> files, String path, long size, String algorithm, String hash) {
        if (("/" + path).equals(VERSION) || ("/" + path).equals(APP))
            files.add(new Entry("/" + path, size, algorithm, hash));
        if (path.startsWith("dist/") && !path.startsWith("dist/downloads/") && !path.contains(".."))
            files.add(new Entry(path.substring(5), size, algorithm, hash));
    }

    /** Downloads one file and checks it, trying every node before giving up. */
    void fetch(String ref, Entry entry, File target) throws IOException {
        IOException last = null;
        for (int round = 0; round < 2; round++) {
            int position = 0;
            for (String node : ranked()) {
                position++;
                SiteInstaller.Progress shown = watcher;
                if (shown != null) shown.node(position, NODES.length, host(node));
                if (Thread.currentThread().isInterrupted()) throw new IOException("已取消");
                long started = System.currentTimeMillis();
                try {
                    String path = entry.path.startsWith("/") ? entry.path.substring(1) : "dist/" + entry.path;
                    save(open(address(node, ref, path), null), target, entry.size);
                    if (!matches(target, entry)) throw new IOException("校验不一致 · " + host(node));
                    score.put(node, System.currentTimeMillis() - started);
                    return;
                } catch (IOException e) {
                    target.delete();
                    fail(node);
                    last = e;
                }
            }
        }
        throw new IOException(entry.path + " 下载失败：" + (last == null ? "" : last.getMessage()), last);
    }

    private static void save(InputStream in, File target, long size) throws IOException {
        try (InputStream source = in; OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[65536];
            long total = 0;
            for (int n; (n = source.read(buffer)) != -1; ) {
                total += n;
                if (total > size) throw new IOException("文件大小不符");
                out.write(buffer, 0, n);
            }
            if (total != size) throw new IOException("文件不完整");
        }
    }

    static boolean matches(File file, Entry entry) {
        if (!file.isFile() || file.length() != entry.size) return false;
        try (InputStream in = new FileInputStream(file)) {
            boolean git = entry.algorithm.equals("git");
            MessageDigest digest = MessageDigest.getInstance(git ? "SHA-1" : "SHA-256");
            // Git hashes a short header together with the content.
            if (git) digest.update(("blob " + entry.size + "\0").getBytes("US-ASCII"));
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) != -1; ) digest.update(buffer, 0, n);
            byte[] value = digest.digest();
            return (entry.algorithm.equals("sha256") ? base64(value) : hex(value)).equals(entry.hash);
        } catch (Exception e) {
            return false;
        }
    }

    private static String hex(byte[] value) {
        StringBuilder out = new StringBuilder();
        for (byte b : value) out.append(String.format("%02x", b & 255));
        return out.toString();
    }

    /** java.util.Base64 needs Android 8, android.util.Base64 is missing in desktop tests. */
    private static String base64(byte[] value) {
        String letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < value.length; i += 3) {
            int left = value.length - i;
            int bits = (value[i] & 255) << 16
                    | (left > 1 ? (value[i + 1] & 255) << 8 : 0)
                    | (left > 2 ? value[i + 2] & 255 : 0);
            out.append(letters.charAt(bits >> 18 & 63)).append(letters.charAt(bits >> 12 & 63));
            out.append(left > 1 ? letters.charAt(bits >> 6 & 63) : '=');
            out.append(left > 2 ? letters.charAt(bits & 63) : '=');
        }
        return out.toString();
    }

    private void fail(String node) {
        Long before = score.get(node);
        score.put(node, (before == null ? 0 : before) + 30000);
    }

    private List<String> ranked() {
        final Map<String, Long> now = new java.util.HashMap<>(score);
        List<String> nodes = new ArrayList<>(Arrays.asList(NODES));
        Collections.sort(nodes, (a, b) -> Long.compare(value(now, a), value(now, b)));
        return nodes;
    }

    private static long value(Map<String, Long> scores, String node) {
        Long value = scores.get(node);
        return value == null ? 1500 : value;
    }

    static String host(String url) {
        return url.split("/")[2];
    }

    static String address(String node, String ref, String path) throws IOException {
        StringBuilder encoded = new StringBuilder();
        for (String part : path.split("/"))
            encoded.append(encoded.length() > 0 ? "/" : "").append(URLEncoder.encode(part, "UTF-8").replace("+", "%20"));
        return node.replace("{ref}", ref).replace("{path}", encoded);
    }
}
