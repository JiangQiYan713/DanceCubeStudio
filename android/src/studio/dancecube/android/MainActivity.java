package studio.dancecube.android;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONException;
import org.json.JSONObject;

/** One full-screen WebView showing the locally installed site. Its direction is the page's choice (ScreenBridge). */
public class MainActivity extends Activity {
    private static final String ORIGIN = "http://127.0.0.1:" + LocalServer.PORT + "/";
    private static final String PAUSE = "if(typeof pause==='function')pause();";
    private static final String SAVE = PAUSE + "if(typeof flushSave==='function')flushSave();";
    private static final String BACK = "!!(window.DCBack&&window.DCBack())";
    private static final int CHOOSE_FILES = 10, ASK_CAMERA = 12, ALLOW_INSTALL = 13;

    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ExportBridge exports = new ExportBridge(this);
    private final IconBridge icons = new IconBridge(this); // 6.18.24 应用图标随主题
    private ScreenBridge direction;
    private final GitHubSource source = new GitHubSource();
    private SiteInstaller installer;
    private GitHubSource.AppRelease waitingApp;
    private LocalServer server;
    private WebView web;
    private StartScreen screen;
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest camera;
    private boolean busy, checked;
    /** 6.12.0: the page runs the start-up check itself (DCStartup) and says so; then the app does not. */
    private volatile boolean pageChecks;
    private volatile Future<?> pageCheck, siteJob;
    private SyncBridge sync;
    /** The last answer of the update page's check; installing again is only offered from it (6.8.0). */
    private volatile GitHubSource.Updates lastUpdates;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        direction = new ScreenBridge(this);
        direction.restore();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        immersive();
        screen = new StartScreen(this, appVersion());
        setContentView(screen);
        installer = new SiteInstaller(getFilesDir(), source);
        // An update handed to another installer on an earlier start.
        ApkProvider.file(this).delete();
        start(false);
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    private String appVersion() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    /* ---- Installing and updating the site ---- */

    private void start(final boolean update) {
        start(update, null);
    }

    /** With a tag: installs that earlier version of the code instead of the newest one (6.8.0). */
    private void start(final boolean update, final String tag) {
        if (busy) return;
        busy = true;
        if (web != null) {
            web.evaluateJavascript(SAVE, null);
            setContentView(screen);
        }
        screen.restart();
        screen.show(update ? "检查网站更新" : "检查本地副本");
        // 6.12.0: an update can be stopped; the installed copy is only replaced once the new one is complete.
        screen.stoppable(update ? () -> {
            Future<?> job = siteJob;
            if (job != null) job.cancel(true);
        } : null);
        siteJob = io.submit(() -> {
            try {
                File site = installer.installed();
                // The old copy keeps being served until a complete new one is in place.
                if (update || site == null)
                    site = installer.update(screen, tag);
                if (server != null) server.close();
                server = new LocalServer(site, getAssets());
                server.start();
                runOnUiThread(() -> {
                    busy = false;
                    openWeb();
                    // An older page does not check by itself: the app checks once it has had time to say so.
                    if (web != null)
                        web.postDelayed(() -> {
                            if (!pageChecks && !checked && autoCheck()) check(false);
                        }, 5000);
                });
            } catch (Exception e) {
                final boolean stopped = Thread.interrupted() || e instanceof java.io.InterruptedIOException
                        || e instanceof InterruptedException;
                runOnUiThread(() -> {
                    busy = false;
                    if (stopped && update) {
                        screen.show("已停止更新，继续使用已安装的版本");
                        start(false);
                    } else failed(update, e);
                });
            }
        });
    }

    private void failed(boolean update, Exception reason) {
        if (isFinishing()) return;
        screen.fail(String.valueOf(reason.getMessage()));
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle(update ? "更新未完成" : "无法加载站点")
                .setMessage("已尝试 GitHub 与内置加速节点。已有的本地副本没有改动。\n\n" + reason.getMessage())
                .setCancelable(false)
                .setPositiveButton("重试", (d, w) -> start(update));
        if (update) dialog.setNegativeButton("继续使用本地版本", (d, w) -> start(false));
        else dialog.setNegativeButton("退出", (d, w) -> finish());
        dialog.show();
    }

    /**
     * Looks for a newer version in the background. Stays silent at start-up when there is none.
     * Automatic checks skip prereleases (6.8.0): while the newest version is one, they only offer the newest
     * stable version and the app of release.json. Asking by hand offers the prerelease code and app too.
     */
    private void check(final boolean asked) {
        checked = true;
        io.execute(() -> {
            String found = null, foundTag = null, problem = null;
            GitHubSource.AppRelease release = null;
            boolean needsApp = false, preview = false;
            final String local = installer.installedVersion();
            try {
                GitHubSource.Updates updates = source.updates();
                lastUpdates = updates;
                if (asked || !updates.prerelease()) {
                    if (VersionPolicy.newer(updates.site, local)) found = updates.site;
                    JSONObject item = found == null ? null : entry(updates, found, null);
                    preview = item != null && item.optBoolean("prerelease");
                } else {
                    JSONObject stable = updates.stable();
                    if (stable != null && VersionPolicy.newer(stable.optString("version"), local)) {
                        found = stable.optString("version");
                        foundTag = stable.optString("ref");
                    }
                }
                GitHubSource.AppRelease newest = asked ? updates.newestApp() : updates.app;
                release = newest != null && newest.code > appCode() ? newest : null;
                needsApp = found != null && minApp(updates, found) > appCode();
            } catch (IOException e) {
                problem = e.getMessage();
            }
            final GitHubSource.AppRelease app = release;
            final String version = found, tag = foundTag, error = problem;
            final boolean appFirst = needsApp, pre = preview;
            runOnUiThread(() -> {
                if (isFinishing() || busy || customView != null) return;
                // The app first: a new site may need it. A site that needs a newer app waits for it.
                if (app != null) offerApp(app, () -> {
                    if (version != null && !appFirst) offer(local, version, tag, pre);
                });
                else if (version != null && !appFirst) offer(local, version, tag, pre);
                else if (asked)
                    new AlertDialog.Builder(this)
                            .setMessage(error == null ? "已是最新版本。网站 " + local + "，应用 " + appVersion() : "检查更新失败：" + error)
                            .setPositiveButton("确定", null)
                            .show();
            });
        });
    }

    private void offer(String local, String version, final String tag, boolean prerelease) {
        new AlertDialog.Builder(this)
                .setTitle((prerelease ? "发现预发布版本 " : "发现新版本 ") + version)
                .setMessage("当前版本 " + (local == null ? "未知" : local)
                        + "。歌曲和设置会保留，更新后页面会重新加载；只下载有变化的文件。"
                        + (prerelease ? "\n\n预发布版本仍在测试，可能有未发现的问题；自动检查不会推送它。" : ""))
                .setPositiveButton("更新", (d, w) -> start(true, tag))
                .setNegativeButton("稍后", null)
                .show();
    }

    /** The oldest app (versionCode) a version of the code runs on, from android/history.json; 0 if unknown. */
    private static long minApp(GitHubSource.Updates updates, String version) {
        JSONObject entry = entry(updates, version, null);
        return entry == null ? 0 : entry.optLong("minApp");
    }

    private static JSONObject entry(GitHubSource.Updates updates, String version, String tag) {
        if (updates == null) return null;
        for (int i = 0; i < updates.history.length(); i++) {
            JSONObject item = updates.history.optJSONObject(i);
            if (item == null) continue;
            if (version != null && version.equals(item.optString("version"))) return item;
            if (tag != null && tag.equals(item.optString("ref"))) return item;
        }
        return null;
    }

    private static final String AUTO_CHECK = "auto-check";
    private static final String CACHE_CLEARED = "cache-cleared-for";
    /* 6.13.0: why the page's process ended last time ("memory" or "crash", and when), for the page to say. */
    private static final String PAGE_GONE = "page-gone";

    private boolean autoCheck() {
        return getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(AUTO_CHECK, true);
    }

    /** Asks the page to show a result; the page defines window.DCUpdateResult (update-center.js). */
    private void tellPage(JSONObject result) {
        if (web == null) return;
        web.evaluateJavascript("window.DCUpdateResult&&window.DCUpdateResult(" + JSONObject.quote(result.toString()) + ")", null);
    }

    /** The update page of the web settings (6.8.0). Calls come on a binder thread. */
    final class UpdateBridge {
        @JavascriptInterface
        public String info() {
            JSONObject out = new JSONObject();
            try {
                out.put("bridge", 1);
                out.put("app", appVersion());
                out.put("appCode", appCode());
                out.put("site", installer.installedVersion());
                out.put("auto", autoCheck());
            } catch (JSONException ignored) {
                // Plain values only.
            }
            return out.toString();
        }

        /** Why the page was reopened by the app (6.13.0): "memory:<ms>" or "crash:<ms>", once; else "". */
        @JavascriptInterface
        public String lastExit() {
            String value = getSharedPreferences(PREFS, MODE_PRIVATE).getString(PAGE_GONE, "");
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove(PAGE_GONE).apply();
            return value;
        }

        /** 6.16.0: "online", "limited" (connected, but the system found no internet) or "offline". */
        @JavascriptInterface
        public String network() {
            return networkState();
        }

        @JavascriptInterface
        public void setAuto(boolean on) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(AUTO_CHECK, on).apply();
        }

        @JavascriptInterface
        public void pageChecks() {
            pageChecks = true;
        }

        /** Stops a check the page started; its answer is then not sent. */
        @JavascriptInterface
        public void cancel() {
            Future<?> job = pageCheck;
            if (job != null) job.cancel(true);
        }

        @JavascriptInterface
        public void check() {
            pageCheck = io.submit(() -> {
                JSONObject out = new JSONObject();
                SiteInstaller.Progress log = (text) -> runOnUiThread(() -> {
                    if (web != null)
                        web.evaluateJavascript("window.DCUpdateLog&&window.DCUpdateLog(" + JSONObject.quote(text) + ")", null);
                });
                try {
                    GitHubSource.Updates updates = source.updates(log);
                    lastUpdates = updates;
                    out.put("ok", true);
                    out.put("site", updates.site);
                    GitHubSource.AppRelease newest = updates.newestApp();
                    if (newest != null) {
                        JSONObject app = new JSONObject();
                        app.put("version", newest.version);
                        app.put("code", newest.code);
                        app.put("size", newest.size);
                        out.put("app", app);
                    }
                    out.put("history", updates.history);
                } catch (IOException | JSONException e) {
                    try {
                        out.put("ok", false);
                        out.put("error", String.valueOf(e.getMessage()));
                    } catch (JSONException ignored) {
                        // Plain values only.
                    }
                }
                if (Thread.currentThread().isInterrupted()) return;
                runOnUiThread(() -> tellPage(out));
            });
        }

        @JavascriptInterface
        public void updateSite() {
            runOnUiThread(() -> {
                GitHubSource.Updates updates = lastUpdates;
                if (updates == null) {
                    message("请先检查更新。");
                    return;
                }
                if (minApp(updates, updates.site) > appCode()) {
                    message("网站 " + updates.site + " 需要更新的安卓应用，请先更新应用。");
                    return;
                }
                start(true);
            });
        }

        @JavascriptInterface
        public void updateApp() {
            runOnUiThread(() -> {
                GitHubSource.Updates updates = lastUpdates;
                GitHubSource.AppRelease newest = updates == null ? null : updates.newestApp();
                if (newest == null || newest.code <= appCode()) {
                    message("安卓应用已是最新版本。");
                    return;
                }
                MainActivity.this.updateApp(newest);
            });
        }

        /** Rolls the code back to a version from the last check; the page has asked for confirmation. */
        @JavascriptInterface
        public void installSite(final String tag) {
            runOnUiThread(() -> {
                JSONObject item = entry(lastUpdates, null, tag);
                if (item == null || !GitHubSource.TAG.matcher(String.valueOf(tag)).matches()) {
                    message("找不到这个版本，请重新检查更新。");
                    return;
                }
                if (item.optLong("minApp") > appCode()) {
                    message("这个版本需要更新的安卓应用，不能在当前应用上安装。");
                    return;
                }
                start(true, tag);
            });
        }

        /** Opens the download of an earlier app in the browser; Android will not install an older one over this. */
        @JavascriptInterface
        public void openApp(final String tag) {
            runOnUiThread(() -> {
                JSONObject item = entry(lastUpdates, null, tag);
                JSONObject app = item == null ? null : item.optJSONObject("app");
                String file = app == null ? "" : app.optString("file");
                if (!file.matches("[\\w.-]+/[\\w.-]+\\.apk")) {
                    message("这个版本没有可下载的安装包。");
                    return;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://github.com/" + GitHubSource.REPOSITORY + "/releases/download/" + file)));
                } catch (Exception e) {
                    message("无法打开浏览器：" + e.getMessage());
                }
            });
        }
    }

    /* ---- Updating the app itself ---- */

    private long appCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return Long.MAX_VALUE;
        }
    }

    private static final String PREFS = "app-update", ASK_INSTALLER = "ask-installer";

    private boolean askInstaller() {
        return getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(ASK_INSTALLER, false);
    }

    private void offerApp(final GitHubSource.AppRelease app, final Runnable later) {
        float dp = getResources().getDisplayMetrics().density;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(Math.round(22 * dp), Math.round(4 * dp), Math.round(22 * dp), 0);
        TextView text = new TextView(this);
        text.setText("当前应用 " + appVersion() + "。下载 " + Math.max(1, app.size >> 10)
                + " KB 后覆盖安装，歌曲和设置会保留。\n\n第一次更新时，系统会询问是否允许本应用安装应用。");
        text.setTextSize(15);
        final CheckBox ask = new CheckBox(this);
        ask.setText("选择安装器（手机装有多个安装器时）");
        ask.setChecked(askInstaller());
        box.addView(text);
        box.addView(ask);
        new AlertDialog.Builder(this)
                .setTitle("安卓应用有新版本 " + app.version)
                .setView(box)
                .setPositiveButton("更新应用", (d, w) -> {
                    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(ASK_INSTALLER, ask.isChecked()).apply();
                    updateApp(app);
                })
                .setNegativeButton("稍后", (d, w) -> later.run())
                .show();
    }

    /** The update dialog: what is happening, a bar, and size and speed of the download. */
    private final class AppProgress implements SiteInstaller.Progress {
        final TextView step, detail;
        final ProgressBar bar;
        final LinearLayout view;

        AppProgress() {
            float dp = getResources().getDisplayMetrics().density;
            view = new LinearLayout(MainActivity.this);
            view.setOrientation(LinearLayout.VERTICAL);
            view.setPadding(Math.round(22 * dp), Math.round(8 * dp), Math.round(22 * dp), 0);
            step = new TextView(MainActivity.this);
            step.setText("正在准备下载…");
            bar = new ProgressBar(MainActivity.this, null, android.R.attr.progressBarStyleHorizontal);
            bar.setIndeterminate(true);
            bar.setMax(100);
            detail = new TextView(MainActivity.this);
            detail.setTextSize(13);
            view.addView(step);
            view.addView(bar);
            view.addView(detail);
        }

        @Override
        public void show(String message) {
            runOnUiThread(() -> step.setText(message));
        }

        @Override
        public void node(int position, int total, String host) {
            runOnUiThread(() -> step.setText("节点 " + position + " / " + total + " · " + host));
        }

        @Override
        public void percent(int value, String text) {
            runOnUiThread(() -> {
                bar.setIndeterminate(false);
                bar.setProgress(value);
                detail.setText(text);
            });
        }
    }

    private boolean mayInstall() {
        return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    private void updateApp(final GitHubSource.AppRelease app) {
        if (web != null) web.evaluateJavascript(SAVE, null);
        if (!mayInstall()) {
            waitingApp = app;
            try {
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())), ALLOW_INSTALL);
            } catch (Exception e) {
                message("请在系统设置中允许本应用“安装未知应用”，再重新检查更新。");
            }
            return;
        }
        final Future<?>[] job = new Future<?>[1];
        final AppProgress shown = new AppProgress();
        final boolean choose = askInstaller();
        final AlertDialog progress = new AlertDialog.Builder(this)
                .setTitle("更新应用")
                .setView(shown.view)
                .setCancelable(false)
                .setNegativeButton("取消", (d, w) -> job[0].cancel(true))
                .create();
        progress.show();
        job[0] = io.submit(() -> {
            File apk = ApkProvider.file(this);
            String problem = null;
            boolean lent = false;
            try {
                source.fetchApp(app, apk, shown);
                if (Thread.interrupted()) return;
                if (choose) {
                    final File ready = apk;
                    final Exception[] failed = new Exception[1];
                    final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
                    runOnUiThread(() -> {
                        try {
                            AppInstaller.choose(this, ready);
                        } catch (Exception e) {
                            failed[0] = e;
                        }
                        done.countDown();
                    });
                    done.await();
                    if (failed[0] != null) throw failed[0];
                    lent = true;
                } else AppInstaller.install(this, apk);
            } catch (Exception e) {
                problem = Thread.interrupted() ? null : e.getMessage();
            } finally {
                if (!lent) apk.delete();
            }
            final String error = problem;
            runOnUiThread(() -> {
                if (isFinishing()) return;
                if (progress.isShowing()) progress.dismiss();
                if (error != null) message("应用更新失败，当前版本可以继续使用。\n\n" + error);
            });
        });
    }

    private void message(String text) {
        new AlertDialog.Builder(this).setMessage(text).setPositiveButton("确定", null).show();
    }

    /* ---- The page ---- */

    private void openWeb() {
        if (web != null) web.destroy();
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setBuiltInZoomControls(false);
        settings.setUserAgentString(settings.getUserAgentString() + " DanceCubeAndroid/" + appVersion());
        web.addJavascriptInterface(exports, "DCAndroid");
        web.addJavascriptInterface(direction, "DCScreen");
        web.addJavascriptInterface(new UpdateBridge(), "DCUpdate");
        web.addJavascriptInterface(icons, "DCIcon");
        watchNetwork();
        sync = new SyncBridge(this, (function, json) -> runOnUiThread(() -> {
            if (web != null)
                web.evaluateJavascript("window." + function + "&&window." + function + "(" + JSONObject.quote(json) + ")", null);
        }));
        web.addJavascriptInterface(sync, "DCSync");
        web.addJavascriptInterface(new StorageBridge(this, () -> {
            if (web != null) web.clearCache(true);
        }), "DCStorage");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith(ORIGIN)) return false;
                Uri target = Uri.parse(url);
                try {
                    if ("https".equals(target.getScheme()) || "http".equals(target.getScheme()))
                        startActivity(new Intent(Intent.ACTION_VIEW, target));
                } catch (Exception ignored) {
                    // No browser installed.
                }
                return true;
            }

            /* 6.13.0: when the system ends the page's process (mostly for lack of memory), a WebView that
               does not answer here takes the whole app down. The page is opened again instead, and told
               why at its next start (UpdateBridge.lastExit). */
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                boolean crashed = Build.VERSION.SDK_INT >= 26 && detail.didCrash();
                getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                        .putString(PAGE_GONE, (crashed ? "crash:" : "memory:") + System.currentTimeMillis())
                        .apply();
                if (view == web) {
                    web = null;
                    view.destroy();
                    openWeb();
                } else view.destroy();
                return true;
            }
        });
        web.setWebChromeClient(new PageClient());
        setContentView(web);
        // 6.11.1: pages were sent with no-cache, which still let the WebView keep a copy of every version
        // of the site (each update has new addresses). They are no-store now; the old copies go once.
        if (!appVersion().equals(getSharedPreferences(PREFS, MODE_PRIVATE).getString(CACHE_CLEARED, ""))) {
            web.clearCache(true);
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(CACHE_CLEARED, appVersion()).apply();
        }
        web.loadUrl(ORIGIN);
        immersive();
    }

    private final class PageClient extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                callback.onCustomViewHidden();
                return;
            }
            customView = view;
            customCallback = callback;
            setContentView(view);
            immersive();
        }

        @Override
        public void onHideCustomView() {
            leaveFullscreen();
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (chooser != null) chooser.onReceiveValue(null);
            chooser = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .setType("*/*")
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try {
                startActivityForResult(intent, CHOOSE_FILES);
            } catch (Exception e) {
                chooser.onReceiveValue(null);
                chooser = null;
            }
            return true;
        }

        /** The machine login scans a QR code. Only the local site gets the camera, and never the microphone. */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean video = false;
            for (String resource : request.getResources())
                video |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource);
            if (!video || !ORIGIN.equals(request.getOrigin() + "/") && !ORIGIN.equals(request.getOrigin().toString())) {
                request.deny();
                return;
            }
            if (camera != null) camera.deny();
            camera = request;
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) answerCamera(true);
            else requestPermissions(new String[] {Manifest.permission.CAMERA}, ASK_CAMERA);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (camera == request) camera = null;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", (d, w) -> result.confirm())
                    .setNegativeButton("取消", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }
    }

    private void answerCamera(boolean granted) {
        if (camera == null) return;
        if (granted) camera.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else camera.deny();
        camera = null;
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        super.onRequestPermissionsResult(request, names, results);
        if (request != ASK_CAMERA) return;
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        answerCamera(granted);
        // Refused for good: Android will not ask again, only its settings can change that.
        if (!granted && results.length > 0 && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA))
            new AlertDialog.Builder(this)
                    .setMessage("扫码登录机台需要相机权限。可以在系统设置中允许，或在页面上改用“从图片识别”。")
                    .setPositiveButton("去设置", (d, w) -> startActivity(new Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))))
                    .setNegativeButton("取消", null)
                    .show();
    }

    private boolean leaveFullscreen() {
        if (customView == null) return false;
        setContentView(web);
        customView = null;
        if (customCallback != null) customCallback.onCustomViewHidden();
        customCallback = null;
        immersive();
        return true;
    }

    /* ---- Activity events ---- */

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == CHOOSE_FILES && chooser != null) {
            chooser.onReceiveValue(result == RESULT_OK ? chosen(data) : null);
            chooser = null;
        }
        if (request == ALLOW_INSTALL && waitingApp != null) {
            GitHubSource.AppRelease app = waitingApp;
            waitingApp = null;
            if (mayInstall()) updateApp(app);
            else message("没有允许安装应用，这次不更新。之后可以在返回键菜单中重新检查。");
        }
        if (request == SyncBridge.REQUEST && sync != null) {
            final Uri tree = result == RESULT_OK && data != null ? data.getData() : null;
            io.execute(() -> sync.chosen(tree));
        }
        if (request == ExportBridge.REQUEST) {
            final Uri target = result == RESULT_OK && data != null ? data.getData() : null;
            if (target == null) exports.cancel();
            else io.execute(() -> exports.save(target));
        }
    }

    private static Uri[] chosen(Intent data) {
        if (data == null) return null;
        ClipData clip = data.getClipData();
        if (clip == null) return data.getData() == null ? null : new Uri[] {data.getData()};
        Uri[] files = new Uri[clip.getItemCount()];
        for (int i = 0; i < files.length; i++) files[i] = clip.getItemAt(i).getUri();
        return files;
    }

    @Override
    public void onBackPressed() {
        if (leaveFullscreen() || busy) return;
        if (web == null) {
            menu();
            return;
        }
        // The page first closes what is open (dialog, account page, enlarged preview); the menu comes last.
        web.evaluateJavascript(BACK, handled -> {
            if ("true".equals(handled) || isFinishing()) return;
            web.evaluateJavascript(PAUSE, null);
            menu();
        });
    }

    private void menu() {
        new AlertDialog.Builder(this)
                .setTitle("DanceCube Studio · Android " + appVersion())
                .setItems(new String[] {"继续编辑", "检查更新", "重新下载站点", "退出"}, (d, choice) -> {
                    if (choice == 1) check(true);
                    if (choice == 2) start(true);
                    if (choice == 3) finish();
                })
                .show();
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }

    /* 6.16.0: the system's own view of the network, for the page's 在线 / 离线 (navigator.onLine stays true
       in a WebView without this). Needs ACCESS_NETWORK_STATE, which is granted at installation. */
    private ConnectivityManager.NetworkCallback netWatch;

    private String networkState() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            Network net = cm == null ? null : cm.getActiveNetwork();
            NetworkCapabilities caps = net == null ? null : cm.getNetworkCapabilities(net);
            if (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "offline";
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ? "online" : "limited";
        } catch (RuntimeException e) {
            return "unknown";
        }
    }

    private void watchNetwork() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null || netWatch != null) return;
            netWatch = new ConnectivityManager.NetworkCallback() {
                private void tell() {
                    runOnUiThread(() -> {
                        if (web != null) web.evaluateJavascript("window.DCNetChanged&&window.DCNetChanged()", null);
                    });
                }

                @Override
                public void onAvailable(Network network) {
                    tell();
                }

                @Override
                public void onLost(Network network) {
                    tell();
                }

                @Override
                public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                    tell();
                }
            };
            cm.registerDefaultNetworkCallback(netWatch);
        } catch (RuntimeException e) {
            netWatch = null;
        }
    }

    @Override
    protected void onPause() {
        if (web != null) {
            web.evaluateJavascript(SAVE, null);
            web.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        // 6.18.24: the launcher icon follows the theme; switched only now, with the app out of sight.
        try {
            icons.applyPending();
        } catch (Throwable ignored) {
            // (6.20.0: an icon switch must never take the app down)
        }
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        immersive();
    }

    @Override
    protected void onDestroy() {
        if (server != null) server.close();
        if (netWatch != null) {
            try {
                ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).unregisterNetworkCallback(netWatch);
            } catch (RuntimeException ignored) {
                // Already gone.
            }
        }
        if (web != null) {
            web.removeJavascriptInterface("DCAndroid");
            web.removeJavascriptInterface("DCScreen");
            web.destroy();
        }
        if (chooser != null) chooser.onReceiveValue(null);
        io.shutdownNow();
        exports.cancel();
        super.onDestroy();
    }
}
