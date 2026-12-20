package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class WorkItemArchive {
    private WorkItemArchive() {}

    static JSONArray cards(JSONObject board) {
        JSONObject template = board.optJSONObject("templateData");
        JSONObject archive = template == null ? null : template.optJSONObject("archive");
        JSONArray cards = archive == null ? null : archive.optJSONArray("cards");
        return cards == null ? new JSONArray() : cards;
    }

    private static JSONObject object(JSONObject parent, String key) throws JSONException {
        JSONObject result = parent.optJSONObject(key);
        if (result == null) parent.put(key, result = new JSONObject());
        return result;
    }

    static void archive(JSONObject board, String id, long now) throws JSONException {
        WorkItemRelations.Entry entry = WorkItemRelations.find(board, id);
        if (entry == null) throw new JSONException("Work item no longer exists.");
        JSONArray cards = cards(board);
        if (index(cards, id) >= 0) throw new JSONException("This work item is already archived.");
        JSONObject archive = object(object(board, "templateData"), "archive");
        if (!archive.has("lists")) archive.put("lists", new JSONArray());
        archive.put("cards", cards);
        String column = entry.column.getString("id");
        record(entry.card, "Archived", now);
        JSONObject projected = new JSONObject()
                .put("id", id).put("listId", column)
                .put("title", entry.card.optString("title"))
                .put("parentId", entry.card.opt("parentId"))
                .put(ResourceTags.TAGS, entry.card.opt(ResourceTags.TAGS))
                .put("labels", new JSONArray()).put("checkboxes", new JSONArray())
                .put("comments", new JSONArray());
        cards.put(projected);
        object(board, "vscodeArchivedNative").put(id,
                new JSONObject().put("card", entry.card).put("column", column).put("projectNative", true));
        WorkItemRelations.remove(entry.column, entry.card);
    }

    static JSONObject details(JSONObject board, JSONObject archived) throws JSONException {
        JSONObject nativeCards = board.optJSONObject("vscodeArchivedNative");
        JSONObject saved = nativeCards == null ? null : nativeCards.optJSONObject(archived.getString("id"));
        JSONObject nativeCard = saved == null ? null : saved.optJSONObject("card");
        JSONObject card = nativeCard == null ? new JSONObject() : BoardTemplate.copy(nativeCard);
        if (saved != null && saved.optBoolean("projectNative")) return card;

        card.put("id", archived.getString("id")).put("title", archived.optString("title"))
                .put("description", archived.optString("description"))
                .put("parentId", archived.opt("parentId")).put("templateData", BoardTemplate.copy(archived));
        if (archived.has(ResourceTags.TAGS)) card.put(ResourceTags.TAGS, archived.opt(ResourceTags.TAGS));
        String[][] fields = {{"storyPoints", "points"}, {"priority", "priority"},
                {"difficultyEstimation", "difficulty"}, {"adoWorkItem", "ado"},
                {"smItem", "sm"}, {"userPreference", "userPreference"}, {"columnHistory", "columnHistory"},
                {"recurring", "recurring"}, {"recurrenceSchedule", "recurrenceSchedule"}, {"iteration", "iteration"},
                {"recurrenceNextId", "recurrenceNextId"}, {"bookmarks", "bookmarks"}};
        for (String[] field : fields) card.put(field[1], archived.opt(field[0]));
        card.put("due", archived.optString("deadline", archived.optString("dueDate")));
        card.put("labels", join(archived.optJSONArray("labels"), "title", ", "));
        JSONArray comments=archived.optJSONArray("comments");
        WorkItemComments.write(card,comments==null?new JSONArray():new JSONArray(comments.toString()));
        JSONArray tasks = new JSONArray();
        JSONArray checks = archived.optJSONArray("checkboxes");
        JSONArray oldTasks = card.optJSONArray("tasks");
        for (int i = 0; checks != null && i < checks.length(); i++) {
            JSONObject check = checks.getJSONObject(i);
            String id = check.getString("id");
            int prior = index(oldTasks, id);
            JSONObject task = prior < 0 ? new JSONObject() : oldTasks.getJSONObject(prior);
            tasks.put(task.put("id", id).put("title", check.optString("title")).put("done", check.optBoolean("checked")));
        }
        card.put("tasks", tasks);
        JSONArray reminders = archived.optJSONArray("reminders");
        JSONArray nativeReminders = card.optJSONArray("reminders");
        JSONArray restoredReminders = new JSONArray();
        for (int i = 0; reminders != null && i < reminders.length(); i++) {
            JSONObject reminder = reminders.getJSONObject(i);
            String id = reminder.getString("id");
            int prior = index(nativeReminders, id);
            JSONObject restored = prior < 0 ? new JSONObject() : nativeReminders.getJSONObject(prior);
            Object at = reminder.opt("at");
            long time;
            try {
                time = at instanceof Number ? ((Number) at).longValue()
                        : java.time.Instant.parse(String.valueOf(at)).toEpochMilli();
            } catch (java.time.DateTimeException invalid) {
                throw new JSONException("An archived reminder has an invalid date.");
            }
            restoredReminders.put(restored.put("id", id).put("kind", reminder.optString("kind", "scheduled"))
                    .put("at", time).put("notifiedAt", reminder.opt("notifiedAt")));
        }
        card.put("reminders", restoredReminders);
        return card;
    }

    static void restore(JSONObject board, String id, String columnId, long now) throws JSONException {
        JSONArray cards = cards(board);
        int index = index(cards, id);
        if (index < 0 || WorkItemRelations.find(board, id) != null)
            throw new JSONException("This work item is no longer available to restore.");
        JSONObject card = details(board, cards.getJSONObject(index));
        JSONArray columns = board.getJSONArray("columns");
        int target = index(columns, columnId);
        if (target < 0) throw new JSONException("Choose an available column.");
        record(card, "Restored", now);
        columns.getJSONObject(target).getJSONArray("cards").put(card);
        cards.remove(index);
        JSONObject nativeCards = board.optJSONObject("vscodeArchivedNative");
        if (nativeCards != null) {
            nativeCards.remove(id);
            if (nativeCards.length() == 0) board.remove("vscodeArchivedNative");
        }
    }

    static int index(JSONArray items, String id) {
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && id.equals(item.optString("id"))) return i;
        }
        return -1;
    }

    private static String join(JSONArray items, String field, String delimiter) throws JSONException {
        StringBuilder result = new StringBuilder();
        for (int i = 0; items != null && i < items.length(); i++) {
            if (i > 0) result.append(delimiter);
            result.append(items.getJSONObject(i).optString(field));
        }
        return result.toString();
    }

    private static void record(JSONObject card, String action, long now) throws JSONException {
        JSONArray history = card.optJSONArray("archiveHistory");
        if (history == null) card.put("archiveHistory", history = new JSONArray());
        history.put(new JSONObject().put("action", action).put("at", now));
    }
}
