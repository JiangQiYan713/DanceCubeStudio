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
    private static final String VERSION = "/VERSION", APP = "/android/release.json", HISTORY = "/android/history.json";
    /** Versions that can be installed again are tagged like v6.7.0-android (or v6.9.0 for code-only ones). */
    static final Pattern TAG = Pattern.compile("v\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}(?:-android)?");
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

    /**
     * A transfer slower than this, after {@link #SLOW_AFTER_MS}, is given up and the next node is asked.
     * Some nodes answer at once and then trickle; without a floor a 3 MB update could take many minutes.
     */
    static final long SLOW_BYTES_PER_SECOND = 24 << 10;
    static final long SLOW_AFTER_MS = 6000;

    /** Receives every piece that arrives, from any download thread: for the transfer speed. */
    interface Meter {
        void add(long bytes);
    }

    /** One node measured before a download: three small requests, then one real file. */
    static final class Probe {
        final String node;
        int lost;
        long latency = Long.MAX_VALUE, speed;

        Probe(String node) {
            this.node = node;
        }

        /** Higher is better. A node that dropped a request comes after every one that did not. */
        double value() {
            if (latency == Long.MAX_VALUE) return -1e18;
            double rate = Math.max(1, speed) / 1024.0;
            return (lost > 0 ? -1e9 : 0) + rate / (1 + latency / 400.0);
        }

        String describe() {
            return host(node.isEmpty() ? "https://github.com/" : node) + " · "
                    + (latency == Long.MAX_VALUE ? "无响应" : "延迟 " + latency + " ms") + " · 丢包 " + lost + "/3"
                    + (speed > 0 ? " · " + (speed >> 10) + " KB/s" : "");
        }
    }

    volatile Meter meter;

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
        return listing(null);
    }

    /** The files of the branch, or of one tagged version (rolling back, 6.8.0). */
    Listing listing(String tag) throws IOException {
        if (tag != null && !TAG.matcher(tag).matches()) throw new IOException("版本标签无效");
        String ref = tag == null ? resolve() : tag;
        List<Entry> files = entries(ref);
        take(files, HISTORY);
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

    /** What the update page shows: the newest code and app, and every version that can be installed again. */
    static final class Updates {
        final String site;
        final AppRelease app;
        final JSONArray history;

        Updates(String site, AppRelease app, JSONArray history) {
            this.site = site;
            this.app = app;
            this.history = history;
        }

        /**
         * True while the newest entry of android/history.json is a prerelease: the code on main is then a
         * preview. Automatic checks leave it alone (6.8.0); asking by hand still offers it.
         */
        boolean prerelease() {
            JSONObject top = history.optJSONObject(0);
            return top != null && top.optBoolean("prerelease");
        }

        /** The newest version that is not a prerelease, or null. */
        JSONObject stable() {
            for (int i = 0; i < history.length(); i++) {
                JSONObject item = history.optJSONObject(i);
                if (item != null && !item.optBoolean("prerelease")) return item;
            }
            return null;
        }

        /**
         * The newest app anywhere: release.json holds the stable one; a prerelease app is only in the history.
         * Offered when asked by hand.
         */
        AppRelease newestApp() {
            AppRelease best = app;
            for (int i = 0; i < history.length(); i++) {
                JSONObject item = history.optJSONObject(i), json = item == null ? null : item.optJSONObject("app");
                if (json == null || !item.optBoolean("client")) continue;
                try {
                    JSONObject shaped = new JSONObject()
                            .put("version", json.optString("version"))
                            .put("versionCode", json.optLong("code"))
                            .put("size", json.optLong("size"))
                            .put("file", json.optString("file"))
                            .put("sha256", json.optString("sha256"));
                    AppRelease found = new AppRelease(shaped);
                    if (best == null || found.code > best.code) best = found;
                } catch (IOException | JSONException ignored) {
                    // An entry without a complete app is skipped.
                }
            }
            return best;
        }
    }

    /** One file list for all three answers; each file is checked against it like any other. */
    Updates updates() throws IOException {
        return updates(null);
    }

    /** 6.12.0: with `log`, each step is told as it starts; an interrupted thread stops between steps. */
    Updates updates(SiteInstaller.Progress log) throws IOException {
        say(log, "确定最新提交…");
        String ref = resolve();
        say(log, "提交 " + (ref.length() > 7 ? ref.substring(0, 7) : ref) + " · 读取文件清单…");
        List<Entry> files = entries(ref);
        Entry version = take(files, VERSION), app = take(files, APP), history = take(files, HISTORY);
        if (version == null) throw new IOException("仓库根目录没有 VERSION");
        say(log, files.size() + " 个文件 · 校验版本号…");
        String site = verifiedVersion(ref, version);
        AppRelease release = null;
        JSONArray list = new JSONArray();
        try {
            say(log, "最新代码 " + site + " · 读取客户端与历史版本…");
            if (app != null) release = new AppRelease(new JSONObject(verifiedText(ref, app)));
            if (history != null) {
                JSONArray all = new JSONObject(verifiedText(ref, history)).optJSONArray("releases");
                for (int i = 0; all != null && i < all.length() && list.length() < 60; i++) {
                    JSONObject item = all.optJSONObject(i);
                    if (item != null && VersionPolicy.clean(item.optString("version")) != null
                            && TAG.matcher(item.optString("ref")).matches())
                        list.put(item);
                }
            }
        } catch (JSONException e) {
            throw new IOException("更新信息无效");
        }
        return new Updates(site, release, list);
    }

    private static void say(SiteInstaller.Progress log, String text) throws IOException {
        if (Thread.currentThread().isInterrupted()) throw new java.io.InterruptedIOException("已停止");
        if (log != null) log.show(text);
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
        final String path = "https://github.com/" + REPOSITORY + "/releases/download/" + app.file;
        List<String> order = appOrder(path, progress);
        for (int i = 0; i < order.size(); i++) {
            if (Thread.currentThread().isInterrupted()) throw new IOException("已取消");
            final String url = order.get(i) + path;
            progress.node(i + 1, order.size(), host(url));
            final long started = System.currentTimeMillis();
            final long[] got = {0, 0};
            meter = n -> {
                got[0] += n;
                long now = System.currentTimeMillis();
                if (now - got[1] < 200 && got[0] < app.size) return;
                got[1] = now;
                progress.percent((int) (got[0] * 100 / app.size), "已下载 " + SiteInstaller.size(got[0]) + " / "
                        + SiteInstaller.size(app.size) + "\n速度 "
                        + SiteInstaller.rate(got[0] * 1000.0 / Math.max(1, now - started)) + " · " + host(url));
            };
            try {
                save(open(url, null), target, app.size, host(url));
                if (matches(target, entry)) return;
                throw new IOException("校验不一致 · " + host(url));
            } catch (IOException e) {
                target.delete();
                last = e;
            } finally {
                meter = null;
            }
        }
        throw new IOException("安装包下载失败：" + last.getMessage(), last);
    }

    /** The three first nodes for the APK, measured at the same time; the others follow in their order. */
    private List<String> appOrder(final String path, SiteInstaller.Progress progress) {
        final List<Probe> probes = new ArrayList<>();
        for (int i = 0; i < Math.min(3, APP_NODES.length); i++) probes.add(new Probe(APP_NODES[i]));
        progress.show("正在测速：" + probes.size() + " 个节点同时测试延迟与丢包");
        List<Thread> threads = new ArrayList<>();
        for (final Probe probe : probes) {
            Thread thread = new Thread(() -> latency(probe, probe.node + path));
            threads.add(thread);
            thread.start();
        }
        try {
            for (Thread thread : threads) thread.join(30000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        Collections.sort(probes, (a, b) -> Double.compare(b.value(), a.value()));
        List<String> order = new ArrayList<>();
        for (Probe probe : probes) order.add(probe.node);
        for (String node : APP_NODES) if (!order.contains(node)) order.add(node);
        StringBuilder text = new StringBuilder();
        for (Probe probe : probes) text.append(text.length() > 0 ? "\n" : "").append(probe.describe());
        progress.show(text.toString());
        return order;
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

    /**
     * Keeps the website only. The installers offered for download are not part of the app, and neither are
     * the optional components under dist/optional/ (6.15.0): the page fetches those itself when they are
     * first used and keeps them apart, so an update does not bring them along.
     */
    private static void add(List<Entry> files, String path, long size, String algorithm, String hash) {
        if (("/" + path).equals(VERSION) || ("/" + path).equals(APP) || ("/" + path).equals(HISTORY))
            files.add(new Entry("/" + path, size, algorithm, hash));
        if (path.startsWith("dist/") && !path.startsWith("dist/downloads/") && !path.startsWith("dist/optional/")
                && !path.contains(".."))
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
                    save(open(address(node, ref, path), null), target, entry.size, host(node));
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

    private void save(InputStream in, File target, long size, String host) throws IOException {
        long started = System.currentTimeMillis();
        try (InputStream source = in; OutputStream out = new FileOutputStream(target)) {
            byte[] buffer = new byte[65536];
            long total = 0;
            for (int n; (n = source.read(buffer)) != -1; ) {
                total += n;
                if (total > size) throw new IOException("文件大小不符");
                out.write(buffer, 0, n);
                Meter shown = meter;
                if (shown != null) shown.add(n);
                long spent = System.currentTimeMillis() - started;
                if (spent > SLOW_AFTER_MS && total * 1000 / spent < SLOW_BYTES_PER_SECOND)
                    throw new IOException("传输过慢（" + (total * 1000 / spent >> 10) + " KB/s）· " + host);
            }
            if (total != size) throw new IOException("文件不完整");
        }
    }

    /** Time to the first byte of a small request, or -1. */
    private long ping(String url) {
        long started = System.currentTimeMillis();
        try (InputStream in = open(url, null)) {
            in.read();
            return System.currentTimeMillis() - started;
        } catch (IOException e) {
            return -1;
        }
    }

    /** Three requests in a row; the average of those that answered, and how many did not. */
    private void latency(Probe probe, String url) {
        long sum = 0;
        int answered = 0;
        for (int i = 0; i < 3; i++) {
            long time = ping(url);
            if (time < 0) probe.lost++;
            else {
                sum += time;
                answered++;
            }
        }
        if (answered > 0) probe.latency = sum / answered;
    }

    /**
     * Measures the three nodes that would be asked first, at the same time, and puts the best one in front:
     * no lost request, then the highest speed for the least delay. The speed comes from downloading
     * `sample`, a real file of this update, so the test is not wasted.
     */
    List<Probe> choose(final String ref, final Entry sample, final File sampleTarget, SiteInstaller.Progress progress)
            throws InterruptedException {
        List<String> order = ranked();
        final List<Probe> probes = new ArrayList<>();
        for (String node : order.subList(0, Math.min(3, order.size()))) probes.add(new Probe(node));
        progress.show("正在测速：" + probes.size() + " 个节点同时测试延迟、丢包与速度");
        List<Thread> threads = new ArrayList<>();
        final boolean[] kept = new boolean[1];
        for (final Probe probe : probes) {
            Thread thread = new Thread(() -> {
                try {
                    latency(probe, address(probe.node, ref, "VERSION"));
                    if (probe.lost == 3 || sample == null) return;
                    File file = new File(sampleTarget.getPath() + "." + probes.indexOf(probe));
                    long started = System.currentTimeMillis();
                    try {
                        String path = sample.path.startsWith("/") ? sample.path.substring(1) : "dist/" + sample.path;
                        save(open(address(probe.node, ref, path), null), file, sample.size, host(probe.node));
                        if (!matches(file, sample)) throw new IOException("校验不一致");
                        probe.speed = sample.size * 1000 / Math.max(1, System.currentTimeMillis() - started);
                        synchronized (kept) {
                            if (!kept[0] && file.renameTo(sampleTarget)) kept[0] = true;
                        }
                    } catch (IOException e) {
                        probe.lost++;
                    } finally {
                        file.delete();
                    }
                } catch (IOException ignored) {
                    probe.lost = 3;
                }
            });
            threads.add(thread);
            thread.start();
        }
        for (Thread thread : threads) thread.join(40000);
        Collections.sort(probes, (a, b) -> Double.compare(b.value(), a.value()));
        for (int i = 0; i < probes.size(); i++) {
            Probe probe = probes.get(i);
            score.put(probe.node, probe.value() < 0 ? 30000L : (long) i);
            progress.show((i == 0 && probe.value() >= 0 ? "选用  " : "      ") + probe.describe());
        }
        return probes;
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

    /**
     * 6.15.0: the node that served the last update is asked once more for VERSION; true when it answers
     * within `ms`. Then the update goes straight to it and the three-node speed test is skipped.
     */
    boolean quick(final String node, final String ref, long ms) {
        if (!Arrays.asList(NODES).contains(node)) return false;
        final long[] time = {-1};
        Thread thread = new Thread(() -> {
            try {
                time[0] = ping(address(node, ref, "VERSION"));
            } catch (IOException e) {
                time[0] = -1;
            }
        });
        thread.setDaemon(true);
        thread.start();
        try {
            thread.join(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        if (thread.isAlive()) {
            thread.interrupt();
            return false;
        }
        return time[0] >= 0 && time[0] <= ms;
    }

    /** Puts `node` in front of the others for the downloads that follow. */
    void prefer(String node) {
        score.put(node, -1L);
    }

    /** The node that would be asked first now: after an update, the one that served it. */
    String best() {
        return ranked().get(0);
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
