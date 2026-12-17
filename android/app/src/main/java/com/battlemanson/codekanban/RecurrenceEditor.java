package com.battlemanson.codekanban;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.text.InputType;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

final class RecurrenceEditor {
    private static final String[] UNITS = {"Minutes", "Hours", "Days", "Weeks", "Months", "Years"};
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT);

    static String summary(RecurringWorkItems.Schedule schedule) {
        String text = "Every " + schedule.interval() + " " + UNITS[schedule.unit().ordinal()].toLowerCase(Locale.ROOT);
        if (!schedule.days().isEmpty()) {
            List<String> days = new ArrayList<>();
            for (int day : schedule.days()) days.add(schedule.unit() == RecurringWorkItems.Unit.WEEKS
                    ? DayOfWeek.of(day).getDisplayName(TextStyle.SHORT, Locale.getDefault()) : String.valueOf(day));
            text += " · " + String.join(", ", days);
        }
        if (schedule.unit().ordinal() >= RecurringWorkItems.Unit.DAYS.ordinal()) {
            text += " · " + TIME.format(java.time.Instant.ofEpochMilli(schedule.anchor()).atZone(schedule.zone()));
        }
        return text;
    }

    static void show(Activity activity, RecurringWorkItems.Schedule existing,
                     Consumer<RecurringWorkItems.Schedule> commit) {
        ZoneId zone = existing == null ? ZoneId.systemDefault() : existing.zone();
        ZonedDateTime now = ZonedDateTime.now(zone);
        LocalTime[] time = {existing == null ? now.toLocalTime().withSecond(0).withNano(0)
                : java.time.Instant.ofEpochMilli(existing.anchor()).atZone(zone).toLocalTime()};
        LinearLayout form = new LinearLayout(activity);
        form.setOrientation(LinearLayout.VERTICAL);
        int padding = Math.round(20 * activity.getResources().getDisplayMetrics().density);
        form.setPadding(padding, 0, padding, padding);
        ScrollView scroll = new ScrollView(activity);
        scroll.addView(form);

        TextView intervalLabel = new TextView(activity);
        intervalLabel.setText("Repeat every");
        form.addView(intervalLabel);
        EditText interval = new EditText(activity);
        interval.setInputType(InputType.TYPE_CLASS_NUMBER);
        interval.setText(String.valueOf(existing == null ? 1 : existing.interval()));
        form.addView(interval);
        Spinner units = new Spinner(activity);
        units.setAdapter(new ArrayAdapter<>(activity, android.R.layout.simple_spinner_dropdown_item, UNITS));
        units.setSelection(existing == null ? RecurringWorkItems.Unit.DAYS.ordinal() : existing.unit().ordinal());
        form.addView(units);

        List<Integer> weekdays = new ArrayList<>(Collections.singletonList(now.getDayOfWeek().getValue()));
        List<Integer> monthDays = new ArrayList<>(Collections.singletonList(now.getDayOfMonth()));
        if (existing != null && existing.unit() == RecurringWorkItems.Unit.WEEKS) {
            weekdays.clear();
            weekdays.addAll(existing.days());
        }
        if (existing != null && existing.unit() == RecurringWorkItems.Unit.MONTHS) {
            monthDays.clear();
            monthDays.addAll(existing.days());
        }
        Button days = new Button(activity);
        form.addView(days);
        Button clock = new Button(activity);
        clock.setText("Time of day · " + TIME.format(time[0]));
        clock.setOnClickListener(v -> new TimePickerDialog(activity, (picker, hour, minute) -> {
            time[0] = LocalTime.of(hour, minute);
            clock.setText("Time of day · " + TIME.format(time[0]));
        }, time[0].getHour(), time[0].getMinute(), android.text.format.DateFormat.is24HourFormat(activity)).show());
        form.addView(clock);
        TextView error = new TextView(activity);
        form.addView(error);
        Runnable refresh = () -> {
            int unit = units.getSelectedItemPosition();
            boolean weekly = unit == RecurringWorkItems.Unit.WEEKS.ordinal();
            boolean monthly = unit == RecurringWorkItems.Unit.MONTHS.ordinal();
            days.setVisibility(weekly || monthly ? View.VISIBLE : View.GONE);
            days.setText(weekly ? "Choose weekdays" : "Choose days of the month");
            clock.setVisibility(unit >= RecurringWorkItems.Unit.DAYS.ordinal() ? View.VISIBLE : View.GONE);
        };
        units.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) { refresh.run(); }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
        days.setOnClickListener(v -> {
            boolean weekly = units.getSelectedItemPosition() == RecurringWorkItems.Unit.WEEKS.ordinal();
            List<Integer> selected = weekly ? weekdays : monthDays;
            String[] labels = new String[weekly ? 7 : 31];
            boolean[] checked = new boolean[labels.length];
            for (int i = 0; i < labels.length; i++) {
                labels[i] = weekly ? DayOfWeek.of(i + 1).getDisplayName(TextStyle.FULL, Locale.getDefault()) : String.valueOf(i + 1);
                checked[i] = selected.contains(i + 1);
            }
            new AlertDialog.Builder(activity).setTitle(days.getText())
                    .setMultiChoiceItems(labels, checked, (d, which, on) -> checked[which] = on)
                    .setNegativeButton("Cancel", null).setPositiveButton("Done", (d, which) -> {
                        selected.clear();
                        for (int i = 0; i < checked.length; i++) if (checked[i]) selected.add(i + 1);
                    }).show();
        });
        refresh.run();

        AlertDialog.Builder builder = new AlertDialog.Builder(activity).setTitle("Recurring")
                .setView(scroll).setNegativeButton("Cancel", null).setPositiveButton("Done", null);
        if (existing != null) builder.setNeutralButton("Turn off", (d, which) -> commit.accept(null));
        AlertDialog dialog = builder.create();
        dialog.setOnShowListener(d -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            try {
                RecurringWorkItems.Unit unit = RecurringWorkItems.Unit.values()[units.getSelectedItemPosition()];
                int count = Integer.parseInt(interval.getText().toString());
                List<Integer> selected = unit == RecurringWorkItems.Unit.WEEKS ? weekdays : monthDays;
                boolean calendar = unit.ordinal() >= RecurringWorkItems.Unit.DAYS.ordinal();
                long anchor = calendar ? now.toLocalDate().atTime(time[0]).atZone(zone).toInstant().toEpochMilli()
                        : System.currentTimeMillis();
                RecurringWorkItems.Schedule schedule = new RecurringWorkItems.Schedule(unit, count, anchor, zone, selected);
                if (existing != null && existing.unit() == unit && existing.interval() == count
                        && existing.days().equals(schedule.days()) && (!calendar || time[0].equals(
                                java.time.Instant.ofEpochMilli(existing.anchor()).atZone(zone).toLocalTime()))) {
                    schedule = existing;
                }
                if (schedule.nextAfter(System.currentTimeMillis()) == Long.MAX_VALUE) {
                    throw new IllegalArgumentException("This interval never reaches the selected days.");
                }
                commit.accept(schedule);
                dialog.dismiss();
            } catch (NumberFormatException invalid) {
                interval.setError("Enter an interval from 1 to 9999.");
            } catch (IllegalArgumentException invalid) {
                error.setText(invalid.getMessage());
            }
        }));
        dialog.show();
    }

    private RecurrenceEditor() {}
}
