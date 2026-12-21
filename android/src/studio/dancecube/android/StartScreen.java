package studio.dancecube.android;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/**
 * Shown while the site is prepared or updated: a small terminal that keeps every step on the screen, a
 * progress bar, and who made this. Messages may come from any thread.
 */
final class StartScreen extends LinearLayout implements SiteInstaller.Progress {
    private static final int BACK = 0xFF0F0D14, PANEL = 0xFF17141F, EDGE = 0xFF3A3350, TEXT = 0xFFEDE8F7,
            MUTED = 0xFF9A90AE, ACCENT = 0xFFBFA0FF, GOOD = 0xFF7FE0A8, BAD = 0xFFFF8FA3;
    private static final int KEEP = 80;

    private static final class Line {
        final String text;
        String mark = "›";
        int color = ACCENT;

        Line(String text) {
            this.text = text;
        }
    }

    private final Activity activity;
    private final float dp;
    private final List<Line> lines = new ArrayList<>();
    private final TextView log, detail, share;
    private final ScrollView scroll;
    private final ProgressBar bar;

    StartScreen(Activity activity, String version) {
        super(activity);
        this.activity = activity;
        dp = getResources().getDisplayMetrics().density;
        setOrientation(VERTICAL);
        setBackgroundColor(BACK);
        fit(getResources().getConfiguration());

        LinearLayout head = row();
        ImageView logo = new ImageView(activity);
        logo.setImageResource(R.drawable.ic_launcher_legacy);
        head.addView(logo, new LayoutParams(px(48), px(48)));
        LinearLayout names = new LinearLayout(activity);
        names.setOrientation(VERTICAL);
        names.setPadding(px(14), 0, 0, 0);
        TextView title = label("DanceCube Studio", 21, TEXT);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        names.addView(title);
        names.addView(label("安卓应用 " + version, 13, MUTED));
        head.addView(names);
        addView(head);

        LinearLayout terminal = new LinearLayout(activity);
        terminal.setOrientation(VERTICAL);
        GradientDrawable frame = new GradientDrawable();
        frame.setColor(PANEL);
        frame.setCornerRadius(12 * dp);
        frame.setStroke(Math.max(1, px(1)), EDGE);
        terminal.setBackground(frame);
        LinearLayout top = row();
        top.setPadding(px(14), px(10), px(14), px(10));
        for (int color : new int[] {BAD, 0xFFFFD27A, GOOD}) {
            View dot = new View(activity);
            GradientDrawable round = new GradientDrawable();
            round.setShape(GradientDrawable.OVAL);
            round.setColor(color);
            dot.setBackground(round);
            LayoutParams size = new LayoutParams(px(9), px(9));
            size.rightMargin = px(7);
            top.addView(dot, size);
        }
        top.addView(label("  启动与更新", 12, MUTED));
        terminal.addView(top);
        View rule = new View(activity);
        rule.setBackgroundColor(EDGE);
        terminal.addView(rule, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, px(1))));
        scroll = new ScrollView(activity);
        scroll.setVerticalScrollBarEnabled(false);
        log = label("", 13, TEXT);
        log.setTypeface(Typeface.MONOSPACE);
        log.setLineSpacing(px(5), 1);
        log.setPadding(px(14), px(12), px(14), px(14));
        scroll.addView(log);
        log.addOnLayoutChangeListener((v, l, t, right, b, ol, ot, or, ob) -> scroll.post(() -> scroll.scrollTo(0, log.getHeight())));
        terminal.addView(scroll, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        LayoutParams middle = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1);
        middle.topMargin = px(20);
        middle.bottomMargin = px(16);
        addView(terminal, middle);

        LinearLayout numbers = row();
        detail = label("", 13, MUTED);
        numbers.addView(detail, new LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        share = label("", 15, ACCENT);
        share.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        numbers.addView(share);
        addView(numbers);
        bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setProgressTintList(ColorStateList.valueOf(ACCENT));
        bar.setProgressBackgroundTintList(ColorStateList.valueOf(EDGE));
        bar.setIndeterminateTintList(ColorStateList.valueOf(ACCENT));
        addView(bar, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(14)));

        TextView credit = label("JiangQiYan 制作\n启动、更新程序与界面由 Claude（Anthropic）编写", 12, MUTED);
        credit.setGravity(Gravity.CENTER);
        credit.setLineSpacing(px(3), 1);
        LayoutParams bottom = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bottom.topMargin = px(14);
        addView(credit, bottom);
        restart();
    }

    /** Keeps away from the round corners and the camera cut-out, which sits at the side in landscape. */
    private void fit(Configuration now) {
        if (now.orientation == Configuration.ORIENTATION_LANDSCAPE) setPadding(px(48), px(14), px(48), px(12));
        else setPadding(px(24), px(44), px(24), px(28));
    }

    @Override
    protected void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        fit(now);
    }

    private int px(float value) {
        return Math.round(value * dp);
    }

    private LinearLayout row() {
        LinearLayout row = new LinearLayout(activity);
        row.setGravity(Gravity.CENTER_VERTICAL);
        return row;
    }

    private TextView label(String text, int size, int color) {
        TextView view = new TextView(activity);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }

    /** Clears the log for a new attempt. */
    void restart() {
        lines.clear();
        detail.setText("首次运行需要网络，之后可离线使用");
        share.setText("");
        bar.setIndeterminate(true);
        draw();
    }

    @Override
    public void show(String message) {
        activity.runOnUiThread(() -> add(message, "✓", GOOD));
    }

    @Override
    public void node(int position, int total, String host) {
        // The first node of a fresh file follows a step that worked; any other follows a node that did not.
        activity.runOnUiThread(() -> add("节点 " + position + "/" + total + "  " + host,
                position > 1 ? "✗" : "✓", position > 1 ? BAD : GOOD));
    }

    @Override
    public void percent(int value, String files) {
        activity.runOnUiThread(() -> {
            // Several downloads run at once and may report out of order.
            if (!bar.isIndeterminate() && value < bar.getProgress()) return;
            bar.setIndeterminate(false);
            bar.setProgress(value);
            share.setText(value + "%");
            detail.setText(files);
        });
    }

    void fail(String reason) {
        add("没有完成：" + reason, "✗", BAD);
        Line last = lines.get(lines.size() - 1);
        last.mark = "!";
        last.color = BAD;
        bar.setIndeterminate(false);
        draw();
    }

    /** Adds a step; the one before is over now, with this result. */
    private void add(String text, String mark, int color) {
        if (!lines.isEmpty()) {
            Line before = lines.get(lines.size() - 1);
            before.mark = mark;
            before.color = color;
        }
        lines.add(new Line(text));
        if (lines.size() > KEEP) lines.remove(0);
        draw();
    }

    private void draw() {
        SpannableStringBuilder out = new SpannableStringBuilder();
        colored(out, "$ dancecube start", MUTED);
        for (Line line : lines) {
            out.append("\n");
            colored(out, line.mark + " ", line.color);
            out.append(line.text);
        }
        colored(out, " ▌", ACCENT);
        log.setText(out);
    }

    private static void colored(SpannableStringBuilder out, String text, int color) {
        int start = out.length();
        out.append(text);
        out.setSpan(new ForegroundColorSpan(color), start, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }
}
