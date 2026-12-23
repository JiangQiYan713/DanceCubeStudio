package studio.dancecube.android;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.Button;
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
    private final TextView log, detail, share, versions;
    private final ScrollView scroll;
    private final ProgressBar bar;
    private final Button stop;
    private static final String[] STAGES = {"连接", "测速", "下载", "校验安装"};
    private final TextView[] stages = new TextView[STAGES.length];
    private int stage = -1;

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

        // The four steps of an update, lit one after the other (6.8.0).
        LinearLayout steps = row();
        LayoutParams stepsAt = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        stepsAt.topMargin = px(16);
        for (int i = 0; i < STAGES.length; i++) {
            TextView chip = label((i + 1) + " " + STAGES[i], 12, MUTED);
            chip.setGravity(Gravity.CENTER);
            chip.setPadding(px(6), px(6), px(6), px(6));
            LayoutParams at = new LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i > 0) at.leftMargin = px(6);
            steps.addView(chip, at);
            stages[i] = chip;
        }
        addView(steps, stepsAt);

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
        middle.topMargin = px(14);
        middle.bottomMargin = px(16);
        addView(terminal, middle);

        versions = label("", 14, TEXT);
        versions.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        versions.setVisibility(GONE);
        LayoutParams versionsAt = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        versionsAt.bottomMargin = px(6);
        addView(versions, versionsAt);
        LinearLayout numbers = row();
        detail = label("", 13, MUTED);
        numbers.addView(detail, new LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        share = label("", 22, ACCENT);
        share.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        numbers.addView(share);
        // 6.12.0: an update can be stopped; the installed version stays.
        stop = new Button(activity);
        stop.setText("停止更新");
        stop.setAllCaps(false);
        stop.setVisibility(GONE);
        numbers.addView(stop);
        addView(numbers);
        bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        // A rounded track with a violet-to-pink fill instead of the plain system bar (6.8.0).
        GradientDrawable track = new GradientDrawable();
        track.setColor(EDGE);
        track.setCornerRadius(px(6));
        GradientDrawable fill = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[] {ACCENT, 0xFFFF7AC8});
        fill.setCornerRadius(px(6));
        LayerDrawable layers = new LayerDrawable(new android.graphics.drawable.Drawable[] {
            track, new ClipDrawable(fill, Gravity.START, ClipDrawable.HORIZONTAL)});
        layers.setId(0, android.R.id.background);
        layers.setId(1, android.R.id.progress);
        bar.setProgressDrawable(layers);
        bar.setIndeterminateTintList(ColorStateList.valueOf(ACCENT));
        LayoutParams barAt = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(12));
        barAt.topMargin = px(6);
        addView(bar, barAt);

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

    /** Shows 停止更新 while `onStop` is not null. */
    void stoppable(Runnable onStop) {
        activity.runOnUiThread(() -> {
            stop.setVisibility(onStop == null ? GONE : VISIBLE);
            stop.setEnabled(true);
            stop.setOnClickListener(onStop == null ? null : (v) -> {
                stop.setEnabled(false);
                add("正在停止…已安装的版本不会改动", "■", BAD);
                onStop.run();
            });
        });
    }

    /** Clears the log for a new attempt. */
    void restart() {
        lines.clear();
        stage = -1;
        versions.setVisibility(GONE);
        paintStages();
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

    @Override
    public void stage(int step) {
        activity.runOnUiThread(() -> {
            stage = Math.max(stage, step);
            paintStages();
        });
    }

    @Override
    public void target(String from, String to) {
        activity.runOnUiThread(() -> {
            versions.setText((from == null ? "未安装" : from) + "  →  " + to);
            versions.setVisibility(VISIBLE);
        });
    }

    /** Done steps green, the current one in the accent colour, the rest muted. */
    private void paintStages() {
        for (int i = 0; i < stages.length; i++) {
            GradientDrawable chip = new GradientDrawable();
            chip.setCornerRadius(px(14));
            int color = i < stage ? GOOD : i == stage ? ACCENT : EDGE;
            chip.setStroke(Math.max(1, px(1)), color);
            chip.setColor(i == stage ? 0x33BFA0FF : i < stage ? 0x1F7FE0A8 : 0x00000000);
            stages[i].setBackground(chip);
            stages[i].setTextColor(i <= stage ? TEXT : MUTED);
            stages[i].setText((i < stage ? "✓ " : (i + 1) + " ") + STAGES[i]);
        }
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
