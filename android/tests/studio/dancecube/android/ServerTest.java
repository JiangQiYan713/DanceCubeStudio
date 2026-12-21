package studio.dancecube.android;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Desktop tests of the parts without Android classes. Run from the repository root: see android/README.md. */
public class ServerTest {
    private static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
        System.out.println("PASS " + name);
    }

    private static String request(String path, String extra) throws Exception {
        try (Socket socket = new Socket("127.0.0.1", LocalServer.PORT)) {
            String text = "GET " + path + " HTTP/1.1\r\nHost: 127.0.0.1:" + LocalServer.PORT + "\r\n" + extra + "\r\n";
            socket.getOutputStream().write(text.getBytes("US-ASCII"));
            return new String(LocalServer.read(socket.getInputStream()), "UTF-8");
        }
    }

    private static void server() throws Exception {
        LocalServer server = new LocalServer(new File("dist"), new android.content.res.AssetManager());
        server.start();
        try {
            check(request("/", "").contains("<script src=\"/__android.js\"></script>"), "early Android script");
            check(request("/analysis-worker.js", "").contains("text/javascript"), "worker MIME type");
            check(request("/DEVELOPMENT.md", "").contains("text/markdown"), "document MIME type");
            check(request("/assets/1738076956.ogg", "Range: bytes=0-31\r\n").contains("206 Partial Content\r\n"), "range");
            check(request("/assets/1738076956.ogg", "Range: bytes=-32\r\n").contains("Content-Length: 32\r\n"), "last bytes");
            check(request("/assets/1738076956.ogg", "Range: bytes=999999999-\r\n").contains("416 Range"), "invalid range");
            check(request("/%2e%2e/README.md", "").isEmpty(), "directory traversal blocked");
            check(request("/__android.js", "").contains("DCAndroid.chunk"), "export bridge served");
        } finally {
            server.close();
        }
    }

    private static void versions() {
        check(VersionPolicy.newer("6.2.0", "6.1.0"), "newer version");
        check(VersionPolicy.newer("6.10.0", "6.9.9"), "numbers, not letters");
        check(VersionPolicy.newer("6.2.0", "6.2.0-beta"), "release after preview");
        check(!VersionPolicy.newer("6.2.0", "6.2.0") && !VersionPolicy.newer("6.1.9", "6.2.0"), "no downgrade");
        check(VersionPolicy.newer("6.2.0", null) && !VersionPolicy.newer("<html>", "6.1.0"), "unknown versions");
    }

    /** A pretend internet: which hosts work, and what the repository contains. */
    private static final class Net extends GitHubSource {
        final Map<String, byte[]> files = new TreeMap<>();
        final List<String> requests = new ArrayList<>();
        String down = "", corrupt = "", stale = "", liar = "-";
        static final String COMMIT = "0123456789012345678901234567890123456789";

        void put(String path, String text) {
            files.put(path, text.getBytes(StandardCharsets.UTF_8));
        }

        private String list(boolean official) throws Exception {
            StringBuilder out = new StringBuilder(official ? "{\"truncated\":false,\"tree\":[" : "{\"files\":[");
            String comma = "";
            for (Map.Entry<String, byte[]> file : files.entrySet()) {
                MessageDigest digest = MessageDigest.getInstance(official ? "SHA-1" : "SHA-256");
                if (official) digest.update(("blob " + file.getValue().length + "\0").getBytes("US-ASCII"));
                byte[] hash = digest.digest(file.getValue());
                StringBuilder hex = new StringBuilder();
                for (byte b : hash) hex.append(String.format("%02x", b));
                out.append(comma).append(official
                        ? "{\"type\":\"blob\",\"path\":\"" + file.getKey() + "\",\"sha\":\"" + hex
                        : "{\"name\":\"/" + file.getKey() + "\",\"hash\":\"" + Base64.getEncoder().encodeToString(hash));
                out.append("\",\"size\":").append(file.getValue().length).append("}");
                comma = ",";
            }
            return out.append("]}").toString();
        }

        @Override
        protected synchronized InputStream open(String url, String accept) throws IOException {
            requests.add(url);
            String host = host(url);
            if (down.contains(host)) throw new IOException("offline " + host);
            byte[] body;
            try {
                if (url.contains("/commits/")) body = COMMIT.getBytes("US-ASCII");
                else if (url.contains("/info/refs"))
                    body = ("003d" + (liar.contains(host) ? COMMIT.replace('0', 'f') : COMMIT)
                            + " refs/heads/main\n").getBytes("US-ASCII");
                else if (url.contains("/git/trees/")) body = list(true).getBytes("UTF-8");
                else if (url.contains("/releases/download/")) body = files.get("APK");
                else if (url.contains("data.jsdelivr.com")) body = list(false).getBytes("UTF-8");
                else {
                    String path = URLDecoder.decode(url.replaceFirst(".*DanceCubeStudio[@/][^/]+/", ""), "UTF-8");
                    body = files.get(path);
                    if (body == null) throw new IOException("404 " + path);
                }
            } catch (IOException e) {
                throw e;
            } catch (Exception e) {
                throw new IOException(e);
            }
            // A node that still has yesterday's VERSION.
            if (stale.contains(host) && url.endsWith("/VERSION")) body = "1.0.0".getBytes("US-ASCII");
            if (corrupt.contains(host)) {
                body = body.clone();
                body[0] ^= 1;
            }
            return new ByteArrayInputStream(body);
        }

        long count(String part) {
            return requests.stream().filter(url -> url.contains(part)).count();
        }
    }

    private static String text(File root, String path) throws IOException {
        return new String(Files.readAllBytes(new File(root, path).toPath()), StandardCharsets.UTF_8);
    }

    private static void updates() throws Exception {
        Path base = Files.createTempDirectory("dancecube-android-");
        try {
            Net net = new Net();
            net.put("VERSION", "6.2.0\n");
            net.put("README.md", "not part of the site");
            net.put("dist/index.html", "<head>");
            net.put("dist/app.js", "one");
            net.put("dist/assets/Crush BETA(VIP).txt", "space and brackets");
            net.put("dist/downloads/app.apk", "not wanted");
            SiteInstaller installer = new SiteInstaller(base.toFile(), net);
            check(installer.installed() == null, "nothing installed at first");
            File site = installer.update(message -> {});
            check(text(site, "assets/Crush BETA(VIP).txt").startsWith("space"), "first installation");
            check(!new File(site, "downloads").exists() && !new File(site, "README.md").exists(), "website files only");
            check("6.2.0".equals(installer.installedVersion()) && installer.available() == null, "version recorded");

            net.put("VERSION", "6.3.0");
            net.put("dist/app.js", "two");
            net.requests.clear();
            check("6.3.0".equals(installer.available()), "update offered");
            installer.update(message -> {});
            check(text(site, "app.js").equals("two"), "changed file replaced");
            check(net.count("/dist/") == 1, "unchanged files are not downloaded again");

            // GitHub fully blocked: list and files come from other nodes.
            net.down = "api.github.com raw.githubusercontent.com cdn.jsdelivr.net";
            net.put("VERSION", "6.4.0");
            net.put("dist/app.js", "three");
            installer.update(message -> {});
            check(text(site, "app.js").equals("three"), "works through acceleration nodes");

            // The commit is still known without GitHub, but not on the word of a single node.
            check(Net.COMMIT.equals(net.resolve()), "commit confirmed by two nodes");
            net.liar = "gh-proxy.com";
            check(Net.COMMIT.equals(net.resolve()), "one false commit is outvoted");
            net.liar = "gh-proxy.com gh.monlor.com ghproxy.imciel.com";
            net.down += " fastgit.cc gh.monlor.com ghproxy.imciel.com";
            check("main".equals(net.resolve()), "a single answer is not trusted");
            net.liar = "-";

            // Only the last node left: every other one is passed over.
            String last = GitHubSource.NODES[GitHubSource.NODES.length - 1];
            net.down = "api.github.com github.com " + String.join(" ", GitHubSource.NODES).replace(last, "");
            net.put("dist/app.js", "three again");
            net.requests.clear();
            installer.update(message -> {});
            check(text(site, "app.js").equals("three again"), "one working node is enough");
            check(net.count("/dist/app.js") == 1, "a node that failed is not asked again first");

            net.down = "";
            net.stale = "raw.githubusercontent.com cdn.jsdelivr.net";
            installer.update(message -> {});
            check("6.4.0".equals(installer.installedVersion()), "outdated VERSION of a node is not recorded");
            net.stale = "";

            // The app itself: described in the repository, downloaded from the release, checked by its hash.
            check(net.appRelease() == null, "no app release named");
            byte[] apk = "pretend apk".getBytes("US-ASCII");
            StringBuilder hash = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(apk)) hash.append(String.format("%02x", b));
            net.files.put("APK", apk);
            net.put("android/release.json", "{\"version\":\"6.4.0\",\"versionCode\":60400,\"file\":\"v6.4.0/app.apk\",\"size\":"
                    + apk.length + ",\"sha256\":\"" + hash + "\"}");
            GitHubSource.AppRelease app = net.appRelease();
            check(app.code == 60400 && app.version.equals("6.4.0"), "app release found");
            File saved = new File(base.toFile(), "app.apk");
            net.down = "api.github.com github.com";
            net.corrupt = "gh-proxy.com";
            net.fetchApp(app, saved, message -> {});
            check(Files.readAllBytes(saved.toPath()).length == apk.length && net.count("/releases/") == 3,
                    "app downloaded past a blocked and an altering node");
            net.corrupt = String.join(" ", GitHubSource.APP_NODES);
            boolean refused = false;
            try {
                net.fetchApp(app, saved, message -> {});
            } catch (IOException e) {
                refused = !saved.exists();
            }
            check(refused, "altered app is never kept");
            net.corrupt = "";
            net.put("android/release.json", "{\"version\":\"6.4.0\",\"versionCode\":60400,\"file\":\"../x.apk\",\"size\":1,\"sha256\":\"" + hash + "\"}");
            refused = false;
            try {
                net.appRelease();
            } catch (IOException e) {
                refused = true;
            }
            check(refused, "invalid app release rejected");
            installer.update(message -> {});
            check(!new File(site, "android").exists(), "app release is not part of the site");

            // A node that alters files is noticed and passed over.
            net.down = "";
            net.corrupt = "fastly.jsdelivr.net gcore.jsdelivr.net";
            net.put("dist/app.js", "four");
            installer.update(message -> {});
            check(text(site, "app.js").equals("four"), "altered download rejected");

            net.corrupt = String.join(" ", GitHubSource.NODES);
            net.put("dist/app.js", "five");
            boolean failed = false;
            try {
                installer.update(message -> {});
            } catch (IOException e) {
                failed = true;
            }
            check(failed && text(site, "app.js").equals("four"), "failed update keeps the installed site");

            check(site.renameTo(new File(base.toFile(), "site-old")), "interrupted swap prepared");
            check(installer.installed() != null && text(site, "app.js").equals("four"), "interrupted swap repaired");
        } finally {
            SiteInstaller.remove(base.toFile());
        }
    }

    /** With "online": the real repository, first normally, then with GitHub's own hosts blocked. */
    private static void online() throws Exception {
        for (final String blocked : new String[] {"", "api.github.com raw.githubusercontent.com github.com"}) {
            Path base = Files.createTempDirectory("dancecube-online-");
            try {
                long started = System.currentTimeMillis();
                SiteInstaller installer = new SiteInstaller(base.toFile(), new GitHubSource() {
                    @Override
                    protected InputStream open(String url, String accept) throws IOException {
                        if (blocked.contains(host(url))) throw new IOException("blocked");
                        return super.open(url, accept);
                    }
                });
                File site = installer.update(message -> {});
                check(new File(site, "app.js").isFile(), "real download " + installer.installedVersion()
                        + (blocked.isEmpty() ? "" : " with GitHub blocked") + " in "
                        + (System.currentTimeMillis() - started) / 1000 + " s");
            } finally {
                SiteInstaller.remove(base.toFile());
            }
        }
    }

    public static void main(String[] args) throws Exception {
        if (args.length > 0 && args[0].equals("online")) {
            online();
            return;
        }
        versions();
        updates();
        server();
    }
}
