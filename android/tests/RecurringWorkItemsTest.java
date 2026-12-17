package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONObject;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;

public final class RecurringWorkItemsTest {
    private static long at(String iso) { return Instant.parse(iso).toEpochMilli(); }
    private static void check(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }

    public static void main(String[] args) throws Exception {
        ZoneId zone = ZoneId.of("UTC");
        long anchor = at("2026-12-14T09:00:00Z");
        RecurringWorkItems.Schedule weekly = new RecurringWorkItems.Schedule(RecurringWorkItems.Unit.WEEKS,
                1, anchor, zone, List.of(4, 2, 2));
        check(weekly.nextAfter(anchor) == at("2026-12-15T09:00:00Z"), "Tuesday is the first selected day");
        check(weekly.nextAfter(at("2026-12-15T09:00:00Z")) == at("2026-12-17T09:00:00Z"), "Thursday follows Tuesday");
        RecurringWorkItems.Schedule monthly = new RecurringWorkItems.Schedule(RecurringWorkItems.Unit.MONTHS,
                1, anchor, zone, List.of(3, 22));
        check(monthly.nextAfter(anchor) == at("2026-12-22T09:00:00Z"), "Monthly recurrence checks each configured date");
        check(monthly.nextAfter(at("2026-12-22T09:00:00Z")) == at("2027-01-03T09:00:00Z"), "Monthly recurrence rolls into January");

        long due = at("2026-12-15T09:00:00Z");
        JSONObject parent = new JSONObject().put("id", "parent").put("recurring", true)
                .put(RecurringWorkItems.SCHEDULE, weekly.json()).put("columnEnteredAt", anchor).put("tasks", tasks());
        JSONObject child = new JSONObject().put("id", "child").put("parentId", "parent").put("tasks", tasks());
        JSONObject grandchild = new JSONObject().put("id", "grandchild").put("parentId", "child").put("tasks", tasks());
        JSONObject draft = new JSONObject().put("boards", new JSONArray().put(new JSONObject().put("id", "board")
                .put("columns", new JSONArray().put(column("intake")).put(column("doing", child))
                        .put(column("done", parent, grandchild)))));
        JSONObject live = BoardTemplate.copy(draft);
        check(!RecurringWorkItems.resetDue(draft, due - 1, id -> true), "A completed item waits for its next occurrence");
        check(!RecurringWorkItems.resetDue(draft, due, id -> false), "Read-only boards do not reset");
        check(RecurringWorkItems.resetDue(draft, due, id -> true), "A completed recurring item resets when due");
        AutomationEngine.adopt(live, draft);
        List<AutomationEngine.Item> items = AutomationEngine.items(live);
        check(items.size() == 3, "Reset keeps existing work item IDs");
        for (AutomationEngine.Item item : items) {
            check("intake".equals(item.column.getString("id")), "All active descendants return to intake");
            check(!item.card.getJSONArray("tasks").getJSONObject(0).getBoolean("done"), "Tasks reopen");
            check(item.card.optLong("iteration") == ("parent".equals(item.card.getString("id")) ? 1 : 0),
                    "The reset count belongs to the recurring root");
        }
        check(!RecurringWorkItems.resetDue(live, due, id -> true), "The same occurrence cannot replay");
    }

    private static JSONArray tasks() throws Exception {
        return new JSONArray().put(new JSONObject().put("id", "task").put("done", true));
    }

    private static JSONObject column(String id, JSONObject... cards) throws Exception {
        JSONArray values = new JSONArray();
        for (JSONObject card : cards) values.put(card);
        return new JSONObject().put("id", id).put("cards", values);
    }
}
