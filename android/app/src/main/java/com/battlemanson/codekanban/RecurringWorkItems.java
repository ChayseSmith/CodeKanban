package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Predicate;

final class RecurringWorkItems {
    static final String SCHEDULE = "recurrenceSchedule";
    enum Unit { MINUTES, HOURS, DAYS, WEEKS, MONTHS, YEARS }

    record Schedule(Unit unit, int interval, long anchor, ZoneId zone, List<Integer> days) {
        Schedule {
            if (interval < 1 || interval > 9999) throw new IllegalArgumentException("Enter an interval from 1 to 9999.");
            days = Collections.unmodifiableList(new ArrayList<>(new TreeSet<>(days)));
            if (unit == Unit.WEEKS || unit == Unit.MONTHS) {
                int max = unit == Unit.WEEKS ? 7 : 31;
                if (days.isEmpty() || days.get(0) < 1 || days.get(days.size() - 1) > max) {
                    throw new IllegalArgumentException("Choose at least one day.");
                }
            } else days = Collections.emptyList();
        }

        JSONObject json() throws JSONException {
            return new JSONObject().put("unit", unit.name()).put("interval", interval).put("anchor", anchor)
                    .put("zone", zone.getId()).put("days", new JSONArray(days));
        }

        long nextAfter(long time) {
            long after = Math.max(anchor - 1, time);
            if (unit == Unit.MINUTES || unit == Unit.HOURS) {
                long period = interval * (unit == Unit.MINUTES ? 60_000L : 3_600_000L);
                return anchor + ((after - anchor) / period + 1) * period;
            }
            ZonedDateTime start = Instant.ofEpochMilli(anchor).atZone(zone);
            ZonedDateTime reference = Instant.ofEpochMilli(after).atZone(zone);
            LocalDate startDate = start.toLocalDate();
            LocalDate date = reference.toLocalDate();
            if (unit == Unit.DAYS || unit == Unit.YEARS) {
                long periods = unit == Unit.DAYS ? ChronoUnit.DAYS.between(startDate, date) : date.getYear() - startDate.getYear();
                long offset = periods / interval * interval;
                ZonedDateTime next = unit == Unit.DAYS ? start.plusDays(offset) : start.plusYears(offset);
                if (next.toInstant().toEpochMilli() > after) return next.toInstant().toEpochMilli();
                return (unit == Unit.DAYS ? start.plusDays(offset + interval) : start.plusYears(offset + interval))
                        .toInstant().toEpochMilli();
            }
            if (unit == Unit.WEEKS) {
                LocalDate firstWeek = startDate.minusDays(startDate.getDayOfWeek().getValue() - 1);
                long offset = ChronoUnit.WEEKS.between(firstWeek, date) / interval * interval;
                LocalDate week = firstWeek.plusWeeks(offset);
                for (int i = 0; i < 2; i++, week = week.plusWeeks(interval)) {
                    for (int day : days) {
                        long candidate = atTime(week.plusDays(day - 1), start);
                        if (candidate > after) return candidate;
                    }
                }
            } else {
                YearMonth firstMonth = YearMonth.from(startDate);
                long offset = ChronoUnit.MONTHS.between(firstMonth, YearMonth.from(date)) / interval * interval;
                YearMonth month = firstMonth.plusMonths(offset);
                // Month lengths repeat every 400 years. Some intervals never reach a selected day.
                for (int i = 0; i <= 4800; i++, month = month.plusMonths(interval)) {
                    for (int day : days) {
                        if (day > month.lengthOfMonth()) break;
                        long candidate = atTime(month.atDay(day), start);
                        if (candidate > after) return candidate;
                    }
                }
            }
            return Long.MAX_VALUE;
        }

        private long atTime(LocalDate date, ZonedDateTime start) {
            return date.atTime(start.toLocalTime()).atZone(zone).toInstant().toEpochMilli();
        }
    }

    private RecurringWorkItems() {}

    static Schedule read(JSONObject card) {
        if (!card.optBoolean("recurring")) return null;
        JSONObject value = card.optJSONObject(SCHEDULE);
        if (value == null) return null;
        try {
            List<Integer> days = new ArrayList<>();
            JSONArray selected = value.getJSONArray("days");
            for (int i = 0; i < selected.length(); i++) days.add(selected.getInt(i));
            return new Schedule(Unit.valueOf(value.getString("unit")), value.getInt("interval"),
                    value.getLong("anchor"), ZoneId.of(value.getString("zone")), days);
        } catch (Exception invalid) {
            return null;
        }
    }

    static boolean resetDue(JSONObject data, long now, Predicate<String> canWrite) throws JSONException {
        JSONArray boards = data.optJSONArray("boards");
        if (boards == null) return false;
        boolean changed = false;
        for (int i = 0; i < boards.length(); i++) {
            JSONObject board = boards.getJSONObject(i);
            if (!canWrite.test(board.optString("id"))) continue;
            JSONArray columns = board.getJSONArray("columns");
            if (columns.length() < 2) continue;
            JSONObject intake = columns.getJSONObject(0);
            JSONObject completed = columns.getJSONObject(columns.length() - 1);
            List<WorkItemRelations.Entry> entries = WorkItemRelations.entries(board);
            Map<String, WorkItemRelations.Entry> byId = new HashMap<>();
            Map<String, List<WorkItemRelations.Entry>> children = new HashMap<>();
            Set<String> due = new HashSet<>();
            for (WorkItemRelations.Entry entry : entries) {
                String id = entry.card.getString("id");
                byId.put(id, entry);
                children.computeIfAbsent(entry.card.optString("parentId"), key -> new ArrayList<>()).add(entry);
                if (entry.column != completed) continue;
                Schedule schedule = read(entry.card);
                if (schedule != null && schedule.nextAfter(entry.card.optLong("columnEnteredAt", now)) <= now) due.add(id);
            }
            Set<String> reset = new HashSet<>();
            for (WorkItemRelations.Entry entry : entries) {
                String id = entry.card.getString("id");
                if (!due.contains(id) || hasDueAncestor(entry.card, due, byId)) continue;
                entry.card.put("iteration", entry.card.optLong("iteration") + 1);
                ArrayDeque<WorkItemRelations.Entry> family = new ArrayDeque<>();
                family.add(entry);
                while (!family.isEmpty()) {
                    WorkItemRelations.Entry member = family.removeFirst();
                    String memberId = member.card.getString("id");
                    if (!reset.add(memberId)) continue;
                    if (member.column != intake) {
                        if (!CardMoves.transfer(member.column, intake, member.card, () -> true)) {
                            throw new JSONException("Could not move recurring work item.");
                        }
                        member.card.put("columnEnteredAt", now);
                    }
                    JSONArray tasks = member.card.optJSONArray("tasks");
                    for (int t = 0; tasks != null && t < tasks.length(); t++) tasks.getJSONObject(t).put("done", false);
                    family.addAll(children.getOrDefault(memberId, Collections.emptyList()));
                }
                changed = true;
            }
        }
        return changed;
    }

    private static boolean hasDueAncestor(JSONObject card, Set<String> due, Map<String, WorkItemRelations.Entry> byId) {
        Set<String> seen = new HashSet<>();
        String parent = card.optString("parentId");
        while (byId.containsKey(parent) && seen.add(parent)) {
            if (due.contains(parent)) return true;
            parent = byId.get(parent).card.optString("parentId");
        }
        return false;
    }
}
