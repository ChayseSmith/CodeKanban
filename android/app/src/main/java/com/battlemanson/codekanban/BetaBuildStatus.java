package com.battlemanson.codekanban;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.text.DateFormat;
import java.util.Date;

final class BetaBuildStatus {
    private static final long POLL_MS = 120_000;
    private static final long MANUAL_COOLDOWN_MS = 15_000;
    private final Activity activity;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable poll = () -> refresh(false);
    private TextView row;
    private boolean resumed, fetching, failed;
    private long lastRequest = -POLL_MS, blockedUntil;

    BetaBuildStatus(Activity activity) { this.activity = activity; }

    void bind(TextView view) {
        boolean opening = row == null && view != null;
        row = view;
        if (view == null) handler.removeCallbacks(poll);
        else {
            render();
            if (opening) refresh(false);
        }
    }

    void resume() {
        resumed = true;
        refresh(false);
    }

    void pause() {
        resumed = false;
        handler.removeCallbacks(poll);
    }

    private SharedPreferences cache() {
        return activity.getSharedPreferences("beta_build_status", Context.MODE_PRIVATE);
    }

    private boolean active() {
        return resumed && row != null && "beta".equals(activity.getSharedPreferences("app_updates",
                Context.MODE_PRIVATE).getString("channel", "stable"));
    }

    void refresh(boolean manual) {
        if (!active() || fetching) return;
        handler.removeCallbacks(poll);
        long now = SystemClock.elapsedRealtime();
        long next = Math.max(blockedUntil, lastRequest + (manual ? MANUAL_COOLDOWN_MS : POLL_MS));
        if (now < next) {
            schedule();
            return;
        }
        URL endpoint = endpoint();
        if (endpoint == null) {
            failed = true;
            render();
            return;
        }
        fetching = true;
        lastRequest = now;
        render();
        SharedPreferences cache = cache();
        String etag = cache.getString("etag", "");
        new Thread(() -> {
            long retry = 0;
            boolean success = false;
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) endpoint.openConnection();
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                if (!etag.isEmpty()) connection.setRequestProperty("If-None-Match", etag);
                int code = connection.getResponseCode();
                if (code == 304) {
                    cache.edit().putLong("checked", System.currentTimeMillis()).apply();
                } else if (code == 200) {
                    BetaBuildRun run = BetaBuildRun.latest(read(connection), BuildConfig.DEFAULT_BRANCH);
                    cache.edit().putString("state", run.state().name()).putLong("number", run.number())
                            .putString("etag", connection.getHeaderField("ETag"))
                            .putLong("checked", System.currentTimeMillis()).apply();
                } else {
                    if (code == 403 || code == 429) retry = retryDelay(connection);
                    throw new IOException("GitHub status returned HTTP " + code);
                }
                success = true;
            } catch (Exception error) {
                android.util.Log.d("CodeKanbanBeta", "Could not read beta build status", error);
            } finally {
                if (connection != null) connection.disconnect();
                boolean received = success;
                long delay = retry;
                handler.post(() -> {
                    fetching = false;
                    failed = !received;
                    if (delay > 0) blockedUntil = SystemClock.elapsedRealtime() + delay;
                    render();
                    schedule();
                });
            }
        }, "beta-build-status").start();
    }

    private void schedule() {
        if (!active() || fetching || failed) return;
        BetaBuildRun run = cachedRun();
        if (run != null && run.running()) {
            handler.removeCallbacks(poll);
            long next = Math.max(lastRequest + POLL_MS, blockedUntil);
            handler.postDelayed(poll, Math.max(0, next - SystemClock.elapsedRealtime()));
        }
    }

    private BetaBuildRun cachedRun() {
        try {
            BetaBuildRun.State state = BetaBuildRun.State.valueOf(cache().getString("state", ""));
            return new BetaBuildRun(cache().getLong("number", 0), state);
        } catch (IllegalArgumentException missing) {
            return null;
        }
    }

    private void render() {
        if (row == null) return;
        BetaBuildRun run = cachedRun();
        if (run == null) {
            row.setText(failed ? "Beta build status unavailable" : "Checking beta build status…");
            return;
        }
        String title = run.number() > 0 ? "Beta build run #" + run.number() + " · " + run.state().label : run.state().label;
        long checked = cache().getLong("checked", 0);
        String time = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(new Date(checked));
        row.setText(title + "\n" + (failed ? "Last known status · " : "Checked ") + time);
    }

    private static URL endpoint() {
        try {
            URI release = URI.create(BuildConfig.UPDATE_MANIFEST_URL);
            if (!"https".equalsIgnoreCase(release.getScheme()) || !"github.com".equalsIgnoreCase(release.getHost())) return null;
            String[] path = release.getPath().split("/");
            if (path.length < 4 || !path[1].matches("[A-Za-z0-9-]+") || !path[2].matches("[A-Za-z0-9_.-]+")
                    || !"releases".equals(path[3])) return null;
            return new URL("https://api.github.com/repos/" + path[1] + "/" + path[2]
                    + "/actions/workflows/android-release.yml/runs?per_page=10");
        } catch (Exception invalid) {
            return null;
        }
    }

    private static JSONObject read(HttpURLConnection connection) throws Exception {
        try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > 512 * 1024) throw new IOException("Workflow response too large");
                output.write(buffer, 0, count);
            }
            return new JSONObject(output.toString("UTF-8"));
        }
    }

    private static long retryDelay(HttpURLConnection connection) {
        long retry = POLL_MS;
        try { retry = Math.max(retry, Long.parseLong(connection.getHeaderField("Retry-After")) * 1000); }
        catch (NumberFormatException ignored) {}
        if ("0".equals(connection.getHeaderField("X-RateLimit-Remaining"))) {
            try {
                retry = Math.max(retry, Long.parseLong(connection.getHeaderField("X-RateLimit-Reset")) * 1000
                        - System.currentTimeMillis());
            } catch (NumberFormatException ignored) {}
        }
        return retry;
    }
}
