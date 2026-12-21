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
import java.util.regex.Pattern;
import org.json.JSONArray;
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
    private static final int CONNECT_MS = 8000, READ_MS = 20000;
    /** Marks the VERSION file of the repository root in a list; it cannot clash with a file of the site. */
    private static final String VERSION = "/VERSION";
    private static final Pattern COMMIT = Pattern.compile("[0-9a-f]{40}");

    /** {ref} and {path} are filled in. The order is only the starting order: see {@link #ranked()}. */
    static final String[] NODES = {
        "https://raw.githubusercontent.com/" + REPOSITORY + "/{ref}/{path}",
        "https://cdn.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://fastly.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://gcore.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://testingcf.jsdelivr.net/gh/" + REPOSITORY + "@{ref}/{path}",
        "https://gh-proxy.com/https://raw.githubusercontent.com/" + REPOSITORY + "/{ref}/{path}",
    };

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

    /** Current commit of the branch from GitHub, or the branch name when GitHub's API is unreachable. */
    String resolve() {
        try {
            String url = "https://api.github.com/repos/" + REPOSITORY + "/commits/" + BRANCH;
            String sha = text(url, "application/vnd.github.sha", 200).trim();
            if (COMMIT.matcher(sha).matches()) return sha;
        } catch (IOException ignored) {
            // The nodes accept a branch name as well.
        }
        return BRANCH;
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
        List<Entry> files;
        try {
            files = official(ref);
        } catch (Exception first) {
            try {
                files = delivered(ref);
            } catch (Exception second) {
                throw new IOException("无法取得文件清单：" + first.getMessage() + "；" + second.getMessage());
            }
        }
        // Nodes cache a branch for hours, each on its own. The version must belong to this very list,
        // or old files could be recorded as the new version.
        Entry version = null;
        for (Entry entry : files) if (entry.path.equals(VERSION)) version = entry;
        if (version == null) throw new IOException("仓库根目录没有 VERSION");
        files.remove(version);
        return new Listing(ref, verifiedVersion(ref, version), files);
    }

    private String verifiedVersion(String ref, Entry entry) throws IOException {
        File file = File.createTempFile("dancecube-version-", null);
        try {
            fetch(ref, entry, file);
            String value = VersionPolicy.clean(new String(readAll(new FileInputStream(file), 200), "UTF-8"));
            if (value == null) throw new IOException("VERSION 内容无效");
            return value;
        } finally {
            file.delete();
        }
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
        if (path.equals("VERSION")) files.add(new Entry(VERSION, size, algorithm, hash));
        if (path.startsWith("dist/") && !path.startsWith("dist/downloads/") && !path.contains(".."))
            files.add(new Entry(path.substring(5), size, algorithm, hash));
    }

    /** Downloads one file and checks it, trying every node before giving up. */
    void fetch(String ref, Entry entry, File target) throws IOException {
        IOException last = null;
        for (int round = 0; round < 2; round++)
            for (String node : ranked()) {
                if (Thread.currentThread().isInterrupted()) throw new IOException("已取消");
                long started = System.currentTimeMillis();
                try {
                    String path = entry.path.equals(VERSION) ? "VERSION" : "dist/" + entry.path;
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
            return (git ? hex(value) : base64(value)).equals(entry.hash);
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
