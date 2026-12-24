package studio.dancecube.android;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Keeps the website in private storage.
 * A new version is collected in "site-staging" (unchanged files are copied, the rest is downloaded and
 * checked) and only then takes the place of "site". A failed update never touches the installed copy.
 */
final class SiteInstaller {
    interface Progress {
        void show(String message);

        /** Another node is asked, because the one before did not deliver. */
        default void node(int position, int total, String host) {
            show("正在尝试节点 " + position + " / " + total + "\n" + host);
        }

        default void percent(int value, String detail) {
            show("正在下载 · " + value + "%\n" + detail);
        }

        /** One of the four steps below has begun (6.8.0). */
        default void stage(int step) {}

        /** From which version to which (6.8.0); the installed one may be unknown. */
        default void target(String from, String to) {}
    }

    static final int STAGE_CONNECT = 0, STAGE_PROBE = 1, STAGE_DOWNLOAD = 2, STAGE_INSTALL = 3;

    private static final long LIMIT_MS = 15 * 60 * 1000;
    private static final long MAX_BYTES = 512L << 20;
    private static final String VERSION_FILE = ".site-version";
    /** 6.15.0: the node of the last update and whether it worked ("node\nok" or "node\nfail"). */
    private static final String NODE_FILE = "update-node.txt";
    static final long QUICK_MS = 1000;

    private final File live, old, stage, nodeFile;
    private final GitHubSource source;

    SiteInstaller(File base, GitHubSource source) {
        live = new File(base, "site");
        old = new File(base, "site-old");
        stage = new File(base, "site-staging");
        nodeFile = new File(base, NODE_FILE);
        this.source = source;
    }

    /** The node of the last update and whether it worked; null when none is known. */
    String[] lastNode() {
        if (!nodeFile.isFile() || nodeFile.length() > 1000) return null;
        try (InputStream in = new FileInputStream(nodeFile)) {
            byte[] data = new byte[1000];
            int n = in.read(data);
            String[] parts = n < 1 ? new String[0] : new String(data, 0, n, "UTF-8").split("\n");
            return parts.length == 2 ? parts : null;
        } catch (IOException e) {
            return null;
        }
    }

    private void remember(String node, boolean ok) {
        try (OutputStream out = new FileOutputStream(nodeFile)) {
            out.write((node + "\n" + (ok ? "ok" : "fail")).getBytes("UTF-8"));
        } catch (IOException ignored) {
            // Only a hint for the next update.
        }
    }

    /** The installed site, or null. Also repairs a swap that was cut off half-way. */
    File installed() throws IOException {
        if (!complete(live) && complete(old)) {
            remove(live);
            if (!old.renameTo(live)) throw new IOException("无法恢复本地副本");
        }
        return complete(live) ? live : null;
    }

    String installedVersion() {
        File file = new File(live, VERSION_FILE);
        if (!file.isFile() || file.length() > 200) return null;
        try (InputStream in = new FileInputStream(file)) {
            byte[] data = new byte[200];
            int n = in.read(data);
            return n < 1 ? null : VersionPolicy.clean(new String(data, 0, n, "UTF-8"));
        } catch (IOException e) {
            return null;
        }
    }

    /** Version waiting in the repository when it is newer than the installed one, otherwise null. */
    String available() throws IOException {
        String remote = source.version(source.resolve());
        return VersionPolicy.newer(remote, installedVersion()) ? remote : null;
    }

    File update(final Progress progress) throws Exception {
        return update(progress, null);
    }

    /** Installs the newest code, or with a tag one earlier version (rolling back, 6.8.0). */
    File update(final Progress progress, String tag) throws Exception {
        progress.show(tag == null ? "正在连接 GitHub 与加速节点…" : "正在连接 GitHub · 回滚到 " + tag);
        progress.stage(STAGE_CONNECT);
        source.watcher = progress;
        final GitHubSource.Listing listing;
        try {
            listing = source.listing(tag);
        } finally {
            source.watcher = null;
        }
        long bytes = 0;
        boolean index = false, app = false;
        for (GitHubSource.Entry entry : listing.files) {
            bytes += entry.size;
            index |= entry.path.equals("index.html");
            app |= entry.path.equals("app.js");
        }
        if (!index || !app) throw new IOException("仓库缺少完整的 dist/index.html 和 dist/app.js");
        if (bytes > MAX_BYTES) throw new IOException("站点过大");

        remove(stage);
        if (!stage.mkdirs()) throw new IOException("无法创建下载目录");
        final List<GitHubSource.Entry> wanted = new ArrayList<>();
        long missing = 0;
        for (GitHubSource.Entry entry : listing.files) {
            File target = inside(stage, entry.path);
            File folder = target.getParentFile();
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("无法创建目录");
            File current = inside(live, entry.path);
            if (GitHubSource.matches(current, entry)) copy(current, target);
            else {
                wanted.add(entry);
                missing += entry.size;
            }
        }
        final long total = Math.max(1, missing);
        final AtomicLong done = new AtomicLong(), received = new AtomicLong();
        final AtomicInteger files = new AtomicInteger();
        final int count = wanted.size();
        progress.show("网站 " + listing.version + "：需要下载 " + count + " / " + listing.files.size() + " 个文件，共 "
                + size(total));
        progress.target(installedVersion(), listing.version);
        progress.stage(STAGE_PROBE);
        // Measure first, then download from the node that did best (6.6.0). 6.15.0: when the last update
        // worked, its node is asked once (1000 ms); if it answers in time the speed test is skipped.
        GitHubSource.Entry sample = sample(wanted);
        String[] previous = lastNode();
        boolean reuse = sample != null && previous != null && "ok".equals(previous[1])
                && source.quick(previous[0], listing.ref, QUICK_MS);
        if (reuse) {
            source.prefer(previous[0]);
            progress.show("沿用上次的节点  " + GitHubSource.host(previous[0]) + "（" + QUICK_MS + " ms 内响应），跳过测速");
        } else if (sample != null) {
            if (previous != null && "fail".equals(previous[1])) progress.show("上次下载失败，重新测速");
            File target = inside(stage, sample.path);
            source.choose(listing.ref, sample, target, progress);
            if (GitHubSource.matches(target, sample)) {
                wanted.remove(sample);
                done.addAndGet(sample.size);
                received.addAndGet(sample.size);
                files.incrementAndGet();
            }
        }
        progress.stage(STAGE_DOWNLOAD);
        source.meter = received::addAndGet;
        final long begun = System.currentTimeMillis();
        final long[] last = {begun, received.get()};
        final double[] speed = {0};
        ScheduledExecutorService ticker = Executors.newSingleThreadScheduledExecutor();
        ticker.scheduleAtFixedRate(() -> {
            long now = System.currentTimeMillis(), got = received.get();
            double recent = (got - last[1]) * 1000.0 / Math.max(1, now - last[0]);
            speed[0] = speed[0] == 0 ? recent : speed[0] * 0.6 + recent * 0.4;
            last[0] = now;
            last[1] = got;
            long shown = Math.min(total, Math.max(done.get(), got));
            progress.percent((int) (shown * 100 / total), "已下载 " + size(shown) + " / " + size(total) + " · "
                    + files.get() + " / " + count + " 个文件\n速度 " + rate(speed[0]));
        }, 500, 500, TimeUnit.MILLISECONDS);
        ExecutorService pool = Executors.newFixedThreadPool(4);
        long deadline = System.currentTimeMillis() + LIMIT_MS;
        try {
            List<Future<?>> jobs = new ArrayList<>();
            for (final GitHubSource.Entry entry : wanted)
                jobs.add(pool.submit(() -> {
                    source.fetch(listing.ref, entry, inside(stage, entry.path));
                    done.addAndGet(entry.size);
                    files.incrementAndGet();
                    return null;
                }));
            for (Future<?> job : jobs)
                job.get(Math.max(1, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS);
            long spent = Math.max(1, System.currentTimeMillis() - begun);
            progress.percent(100, "已下载 " + size(total) + " · " + count + " 个文件 · 平均 "
                    + rate(Math.max(0, received.get() - (sample == null ? 0 : sample.size)) * 1000.0 / spent));
        } catch (ExecutionException e) {
            remove(stage);
            remember(source.best(), false);
            throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
        } catch (TimeoutException e) {
            remove(stage);
            remember(source.best(), false);
            throw new IOException("下载超时，请检查网络后重试");
        } finally {
            pool.shutdownNow();
            ticker.shutdownNow();
            source.meter = null;
        }
        try (OutputStream out = new FileOutputStream(new File(stage, VERSION_FILE))) {
            out.write(listing.version.getBytes("UTF-8"));
        }
        if (!wanted.isEmpty() || sample != null) remember(source.best(), true);
        progress.stage(STAGE_INSTALL);
        progress.show("全部文件校验一致，正在安装");
        remove(old);
        if (live.exists() && !live.renameTo(old)) throw new IOException("无法备份旧副本");
        if (!stage.renameTo(live)) {
            old.renameTo(live);
            throw new IOException("无法保存站点");
        }
        remove(old);
        return live;
    }

    /** A file of about 200 KB for the speed test, or the largest smaller one. */
    static GitHubSource.Entry sample(List<GitHubSource.Entry> wanted) {
        GitHubSource.Entry best = null;
        for (GitHubSource.Entry entry : wanted) {
            if (entry.size > 1 << 20) continue;
            if (best == null || Math.abs(entry.size - (200 << 10)) < Math.abs(best.size - (200 << 10))) best = entry;
        }
        return best;
    }

    static String size(long bytes) {
        return bytes < 1 << 20 ? Math.max(1, bytes >> 10) + " KB" : String.format("%.1f MB", bytes / 1048576.0);
    }

    static String rate(double bytesPerSecond) {
        return bytesPerSecond < 1 << 20 ? Math.round(bytesPerSecond / 1024) + " KB/s"
                : String.format("%.1f MB/s", bytesPerSecond / 1048576.0);
    }

    private static boolean complete(File site) {
        return new File(site, "index.html").isFile() && new File(site, "app.js").isFile();
    }

    private static File inside(File root, String path) throws IOException {
        File file = new File(root, path);
        if (!file.getCanonicalPath().startsWith(root.getCanonicalPath() + File.separator))
            throw new IOException("非法文件路径");
        return file;
    }

    private static void copy(File from, File to) throws IOException {
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
        }
    }

    static void remove(File file) {
        File[] children = file.isDirectory() ? file.listFiles() : null;
        if (children != null) for (File child : children) remove(child);
        file.delete();
    }
}
