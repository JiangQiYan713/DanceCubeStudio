package studio.dancecube.android;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Installs a downloaded APK over this app through the system, which asks the user and refuses a file
 * signed with another key. Also receives the result; not exported, so only the system can report it.
 */
public class AppInstaller extends BroadcastReceiver {
    static void check(Context context, File apk) throws IOException {
        PackageInfo info = context.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
        if (info == null || !context.getPackageName().equals(info.packageName))
            throw new IOException("下载的文件不是本应用的安装包");
    }

    /**
     * Lets the user pick one of the installers on the phone (6.6.0). The file stays in the cache until the
     * next update or start, because the installer reads it after this returns.
     */
    static void choose(android.app.Activity activity, File apk) throws IOException {
        check(activity, apk);
        Intent view = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(ApkProvider.URI, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.startActivity(Intent.createChooser(view, "选择安装器").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
    }

    static void install(Context context, File apk) throws IOException {
        check(context, apk);
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk);
                    OutputStream out = session.openWrite("app.apk", 0, apk.length())) {
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
                session.fsync(out);
            }
            // The system adds the result to this intent, so it has to stay changeable.
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(context, id, new Intent(context, AppInstaller.class), flags)
                    .getIntentSender());
        } catch (IOException | RuntimeException e) {
            try {
                installer.abandonSession(id);
            } catch (RuntimeException ignored) {
                // Already gone.
            }
            throw e;
        }
    }

    @Override
    public void onReceive(Context context, Intent result) {
        int status = result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent question = result.getParcelableExtra(Intent.EXTRA_INTENT);
            if (question != null) context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            String reason = status == PackageInstaller.STATUS_FAILURE_ABORTED ? "已取消"
                    : status == PackageInstaller.STATUS_FAILURE_STORAGE ? "存储空间不足"
                    : status == PackageInstaller.STATUS_FAILURE_CONFLICT ? "签名与已安装的应用不同"
                    : String.valueOf(result.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            Toast.makeText(context, "应用没有更新：" + reason, Toast.LENGTH_LONG).show();
        }
    }
}
