package com.battlemanson.codekanban;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import com.google.firebase.Timestamp;
import com.google.firebase.firestore.FirebaseFirestore;
import com.google.firebase.firestore.Source;

import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.function.BooleanSupplier;

final class FirestoreUsageDialog {
    private static final ZoneId PACIFIC = ZoneId.of("America/Los_Angeles");

    private FirestoreUsageDialog() {}

    static AlertDialog show(Activity activity, BooleanSupplier authorized, int accent, int ink, int muted) {
        LinearLayout body = new LinearLayout(activity);
        body.setOrientation(LinearLayout.VERTICAL);
        int padding = Math.round(24 * activity.getResources().getDisplayMetrics().density);
        body.setPadding(padding, 0, padding, padding);
        TextView status = label(body, "Loading Firestore usage…", muted);
        AlertDialog dialog = new AlertDialog.Builder(activity).setTitle("Firestore usage")
                .setView(body).setNegativeButton("Open Firebase console", (d, which) -> openConsole(activity))
                .setPositiveButton("Close", null).show();
        FirebaseFirestore.getInstance().collection("developerMetrics").document("firestoreUsage")
                .get(Source.SERVER).addOnCompleteListener(activity, task -> {
                    if (!dialog.isShowing() || !authorized.getAsBoolean()) return;
                    if (!task.isSuccessful()) {
                        status.setText("Usage unavailable. Open the Firebase console to check current usage.");
                        return;
                    }
                    var snapshot = task.getResult();
                    if (!snapshot.exists()) {
                        status.setText("No usage snapshot has been published yet. Current usage is available in the Firebase console.");
                        return;
                    }
                    Long reads = snapshot.getLong("reads"), writes = snapshot.getLong("writes");
                    Timestamp sampled = snapshot.getTimestamp("sampledAt");
                    if (reads == null || writes == null || reads < 0 || writes < 0 || sampled == null) {
                        status.setText("Usage snapshot unavailable.");
                        return;
                    }
                    Instant asOf = sampled.toDate().toInstant();
                    Instant now = Instant.now();
                    boolean stale = asOf.plusSeconds(5400).isBefore(now)
                            || !asOf.atZone(PACIFIC).toLocalDate().equals(now.atZone(PACIFIC).toLocalDate());
                    DateTimeFormatter timestamp = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM)
                            .withZone(PACIFIC);
                    status.setText((stale ? "Older snapshot · " : "Sampled ") + timestamp.format(asOf) + " Pacific");
                    meter(body, "Document reads", reads, 50_000, accent, ink);
                    meter(body, "Document writes", writes, 20_000, accent, ink);
                    label(body, "Daily free quota resets around midnight Pacific. Cloud Monitoring is an estimate and can lag billing usage.", muted);
                });
        return dialog;
    }

    private static void openConsole(Activity activity) {
        String project = FirebaseFirestore.getInstance().getApp().getOptions().getProjectId();
        if (project == null || !project.matches("[a-z][a-z0-9-]*")) return;
        android.net.Uri url = android.net.Uri.parse("https://console.firebase.google.com/project/"
                + project + "/firestore/usage");
        try {
            activity.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, url));
        } catch (android.content.ActivityNotFoundException missingBrowser) {
            android.widget.Toast.makeText(activity, "No browser is available to open Firebase.", android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    private static void meter(LinearLayout body, String name, long used, long total, int accent, int ink) {
        TextView title = label(body, name, ink);
        title.setPadding(0, Math.round(16 * body.getResources().getDisplayMetrics().density), 0, 0);
        double fraction = (double) used / total;
        NumberFormat count = NumberFormat.getIntegerInstance(), percent = NumberFormat.getPercentInstance();
        percent.setMaximumFractionDigits(1);
        String amount = count.format(used) + " / " + count.format(total) + " used (" + percent.format(fraction) + ")";
        String remaining = count.format(Math.max(0, total - used)) + " remaining ("
                + percent.format(Math.max(0, 1 - fraction)) + ")";
        ProgressBar bar = new ProgressBar(body.getContext(), null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        bar.setProgress((int)Math.round(Math.min(1, fraction) * 1000));
        bar.setProgressTintList(ColorStateList.valueOf(accent));
        bar.setImportantForAccessibility(ProgressBar.IMPORTANT_FOR_ACCESSIBILITY_NO);
        body.addView(bar, new LinearLayout.LayoutParams(-1,-2));
        label(body, amount + " · " + remaining, ink);
    }

    private static TextView label(LinearLayout body, String text, int color) {
        TextView label = new TextView(body.getContext());
        label.setText(text);
        label.setTextColor(color);
        body.addView(label);
        return label;
    }
}
