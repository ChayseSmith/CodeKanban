package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.List;

public final class CrossBoardColumnsTest {
    public static void main(String[] args) throws Exception {
        JSONObject first = column("a-todo", "To Do", "same-id"), second = column("b-todo", " to do ", "same-id");
        JSONObject done = column("a-done", "Done"), review = column("b-review", "Review");
        JSONObject a = board("a", first, done), b = board("b", second, review);
        List<CrossBoardColumns.Column> groups = CrossBoardColumns.joined(new JSONArray().put(a).put(b));
        check(groups.size() == 3 && "to do".equals(groups.get(0).key) && "done".equals(groups.get(1).key)
                && "review".equals(groups.get(2).key), "Titles merge case-insensitively in source column order.");
        CrossBoardColumns.Column todo = groups.get(0);
        check(todo.rows.size() == 2 && todo.rows.get(0).board == a && todo.rows.get(1).board == b,
                "Each card retains its board even when IDs match.");
        check(todo.destination(a) == first && todo.destination(b) == second,
                "A merged column resolves to the matching source-board column.");
        check(groups.get(1).destination(b) == null, "A card cannot move to a column that only exists on another board.");
        check(groups.get(1).rows.isEmpty(), "Empty columns remain available as drop targets.");
        JSONObject moving = todo.rows.get(0).card;
        check(CardMoves.transfer(first, groups.get(1).destination(a), moving, () -> true), "Move into an empty column.");
        check(first.getJSONArray("cards").length() == 0 && done.getJSONArray("cards").getJSONObject(0) == moving
                && second.getJSONArray("cards").length() == 1, "The move affects only the source board.");
    }

    private static JSONObject column(String id, String name, String... cardIds) throws Exception {
        JSONArray cards = new JSONArray();
        for (String cardId : cardIds) cards.put(new JSONObject().put("id", cardId));
        return new JSONObject().put("id", id).put("name", name).put("cards", cards);
    }

    private static JSONObject board(String id, JSONObject... columns) throws Exception {
        JSONArray values = new JSONArray();
        for (JSONObject column : columns) values.put(column);
        return new JSONObject().put("id", id).put("columns", values);
    }

    private static void check(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }
}
