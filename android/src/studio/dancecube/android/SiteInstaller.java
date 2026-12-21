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
    }

    private static final long LIMIT_MS = 15 * 60 * 1000;
    private static final long MAX_BYTES = 512L << 20;
    private static final String VERSION_FILE = ".site-version";

    private final File live, old, stage;
    private final GitHubSource source;

    SiteInstaller(File base, GitHubSource source) {
        live = new File(base, "site");
        old = new File(base, "site-old");
        stage = new File(base, "site-staging");
        this.source = source;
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
        progress.show("正在连接 GitHub 与加速节点…");
        source.watcher = progress;
        final GitHubSource.Listing listing;
        try {
            listing = source.listing();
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
        final AtomicLong done = new AtomicLong();
        final AtomicInteger files = new AtomicInteger();
        progress.show("网站 " + listing.version + "：需要下载 " + wanted.size() + " / " + listing.files.size() + " 个文件");
        ExecutorService pool = Executors.newFixedThreadPool(4);
        long deadline = System.currentTimeMillis() + LIMIT_MS;
        try {
            List<Future<?>> jobs = new ArrayList<>();
            for (final GitHubSource.Entry entry : wanted)
                jobs.add(pool.submit(() -> {
                    source.fetch(listing.ref, entry, inside(stage, entry.path));
                    long ready = done.addAndGet(entry.size);
                    progress.percent((int) (ready * 100 / total), files.incrementAndGet() + " / " + wanted.size()
                            + " 个文件 · " + (ready >> 10) + " / " + (total >> 10) + " KB");
                    return null;
                }));
            for (Future<?> job : jobs)
                job.get(Math.max(1, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS);
        } catch (ExecutionException e) {
            remove(stage);
            throw e.getCause() instanceof Exception ? (Exception) e.getCause() : e;
        } catch (TimeoutException e) {
            remove(stage);
            throw new IOException("下载超时，请检查网络后重试");
        } finally {
            pool.shutdownNow();
        }
        try (OutputStream out = new FileOutputStream(new File(stage, VERSION_FILE))) {
            out.write(listing.version.getBytes("UTF-8"));
        }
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
