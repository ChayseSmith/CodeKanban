package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Joins columns in source order while retaining each board's real drop destination. */
final class CrossBoardColumns {
    static final class Column {
        final String key;
        final JSONObject firstColumn;
        final Map<String, JSONObject> destinations = new LinkedHashMap<>();
        final List<WorkItemQuery.Row> rows = new ArrayList<>();

        Column(String key, JSONObject firstColumn) {
            this.key = key;
            this.firstColumn = firstColumn;
        }

        JSONObject destination(JSONObject board) {
            return destinations.get(board.optString("id"));
        }
    }

    private CrossBoardColumns() {}

    static List<Column> joined(JSONArray boards) {
        Map<String, Column> groups = new LinkedHashMap<>();
        for (int b = 0; b < boards.length(); b++) {
            JSONObject board = boards.optJSONObject(b);
            if (board == null) continue;
            JSONArray columns = board.optJSONArray("columns");
            for (int c = 0; columns != null && c < columns.length(); c++) {
                JSONObject column = columns.optJSONObject(c);
                if (column == null) continue;
                String key = column.optString("name").trim().toLowerCase(Locale.ROOT);
                Column group = groups.computeIfAbsent(key, ignored -> new Column(key, column));
                group.destinations.putIfAbsent(board.optString("id"), column);
                group.rows.addAll(WorkItemQuery.rows(board, column));
            }
        }
        return new ArrayList<>(groups.values());
    }
}
