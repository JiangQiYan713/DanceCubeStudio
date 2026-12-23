package studio.dancecube.android;

import android.content.res.AssetManager;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Serves the installed site on 127.0.0.1 only. The fixed port keeps the origin, and with it the user's
 * songs and settings, the same across updates.
 */
final class LocalServer {
    static final int PORT = 18964;
    private static final Map<String, String> TYPES = new HashMap<>();

    static {
        String[][] types = {
            {"js", "text/javascript; charset=utf-8"}, {"html", "text/html; charset=utf-8"},
            {"css", "text/css; charset=utf-8"}, {"md", "text/markdown; charset=utf-8"},
            {"json", "application/json"}, {"svg", "image/svg+xml"}, {"png", "image/png"},
            {"jpg", "image/jpeg"}, {"jpeg", "image/jpeg"}, {"gif", "image/gif"}, {"webp", "image/webp"},
            {"ogg", "audio/ogg"}, {"mp3", "audio/mpeg"}, {"wav", "audio/wav"}, {"m4a", "audio/mp4"},
            {"flac", "audio/flac"}, {"mp4", "video/mp4"}, {"webm", "video/webm"}, {"woff2", "font/woff2"},
        };
        for (String[] type : types) TYPES.put(type[0], type[1]);
    }

    private final File root;
    private final ServerSocket server;
    private final AssetManager assets;
    private final ExecutorService pool = Executors.newFixedThreadPool(6);
    private volatile boolean closed;

    LocalServer(File root, AssetManager assets) throws IOException {
        this.root = root.getCanonicalFile();
        this.assets = assets;
        server = new ServerSocket();
        server.setReuseAddress(true);
        server.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT));
    }

    void start() {
        Thread thread = new Thread(() -> {
            while (!closed)
                try {
                    final Socket socket = server.accept();
                    pool.execute(() -> serve(socket));
                } catch (Exception e) {
                    if (!closed) close();
                }
        }, "DanceCube-local");
        thread.setDaemon(true);
        thread.start();
    }

    void close() {
        closed = true;
        try {
            server.close();
        } catch (IOException ignored) {
            // Already closed.
        }
        pool.shutdownNow();
    }

    static byte[] read(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] data = new byte[16384];
            for (int n; (n = in.read(data)) != -1; ) out.write(data, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int c; (c = in.read()) != -1 && c != '\n'; ) {
            if (out.size() >= 8192) throw new IOException("header");
            if (c != '\r') out.write(c);
        }
        return out.toString("US-ASCII");
    }

    private static String mime(String name) {
        String type = TYPES.get(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
        return type == null ? "application/octet-stream" : type;
    }

    private void serve(Socket accepted) {
        try (Socket socket = accepted) {
            socket.setSoTimeout(10000);
            InputStream in = socket.getInputStream();
            String[] request = line(in).split(" ");
            Map<String, String> headers = new HashMap<>();
            for (int i = 0; i < 80; i++) {
                String header = line(in);
                if (header.isEmpty()) break;
                int colon = header.indexOf(':');
                if (colon > 0)
                    headers.put(header.substring(0, colon).toLowerCase(Locale.ROOT), header.substring(colon + 1).trim());
            }
            boolean head = request[0].equals("HEAD");
            // Checking Host keeps other websites from reaching this server through DNS tricks.
            if (request.length < 2 || !head && !request[0].equals("GET")) return;
            if (!("127.0.0.1:" + PORT).equals(headers.get("host"))) return;
            String path = URLDecoder.decode(request[1].split("\\?", 2)[0].replace("+", "%2B"), "UTF-8");
            respond(socket.getOutputStream(), path.equals("/") ? "/index.html" : path, headers.get("range"), head);
        } catch (Exception ignored) {
            // The page cancelled the request.
        }
    }

    private void respond(OutputStream out, String path, String range, boolean head) throws IOException {
        File file = new File(root, path.substring(1)).getCanonicalFile();
        if (!file.getPath().startsWith(root.getPath() + File.separator)) return;
        String status = "200 OK", type = mime(path), extra = "";
        byte[] body = null;
        if (path.equals("/__android.js")) body = read(assets.open("android.js"));
        else if (!file.isFile()) {
            status = "404 Not Found";
            type = "text/plain; charset=utf-8";
            body = "Not found".getBytes("UTF-8");
        } else if (path.equals("/index.html")) {
            // The only change to the site: a script that marks the app and bridges file exports.
            String page = new String(read(new FileInputStream(file)), "UTF-8");
            body = page.replaceFirst("<head>", "<head><script src=\"/__android.js\"></script>").getBytes("UTF-8");
        }
        long full = body == null ? file.length() : body.length, start = 0, length = full;
        if (range != null && body == null) {
            long[] part = part(range, full);
            if (part == null) {
                status = "416 Range Not Satisfiable";
                extra = "Content-Range: bytes */" + full + "\r\n";
                length = 0;
            } else {
                status = "206 Partial Content";
                start = part[0];
                length = part[1] - part[0] + 1;
                extra = "Content-Range: bytes " + part[0] + "-" + part[1] + "/" + full + "\r\n";
            }
        }
        out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + length
                + "\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff"
                + "\r\nConnection: close\r\n" + extra + "\r\n").getBytes("US-ASCII"));
        if (!head && body != null) out.write(body);
        else if (!head) send(file, start, length, out);
        out.flush();
    }

    /** First and last byte of a Range header, or null when it cannot be satisfied. */
    private static long[] part(String range, long full) {
        if (!range.matches("bytes=[0-9]{0,18}-[0-9]{0,18}")) return null;
        String[] ends = range.substring(6).split("-", -1);
        if (ends[0].isEmpty() && ends[1].isEmpty()) return null;
        long first = ends[0].isEmpty() ? Math.max(0, full - Long.parseLong(ends[1])) : Long.parseLong(ends[0]);
        long last = ends[0].isEmpty() || ends[1].isEmpty() ? full - 1 : Math.min(full - 1, Long.parseLong(ends[1]));
        return first >= full || last < first ? null : new long[] {first, last};
    }

    private static void send(File file, long start, long length, OutputStream out) throws IOException {
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            in.seek(start);
            byte[] buffer = new byte[65536];
            while (length > 0) {
                int n = in.read(buffer, 0, (int) Math.min(length, buffer.length));
                if (n < 0) break;
                out.write(buffer, 0, n);
                length -= n;
            }
        }
    }
}
