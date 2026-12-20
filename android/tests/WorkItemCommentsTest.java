package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONObject;

public final class WorkItemCommentsTest {
    public static void main(String[] args) throws Exception {
        JSONObject card = new JSONObject().put("id","item").put("commentsText","First\r\n\r\nSecond");
        JSONArray legacy = WorkItemComments.read(card);
        check(legacy.length()==2 && legacy.getJSONObject(1).getString("comment").equals("Second"),"Legacy lines");
        JSONObject comment = new JSONObject().put("id","comment").put("comment","First line\nSecond line").put("createdAt",42);
        WorkItemComments.write(card,new JSONArray().put(comment));
        check(WorkItemComments.read(card).length()==1,"A multiline comment remains one entry");
        JSONObject imported = BoardTemplate.convertCard(new JSONObject().put("id","item").put("comments",new JSONArray().put(comment)));
        check(WorkItemComments.read(imported).getJSONObject(0).getLong("createdAt")==42,"Template preserves comment metadata");
        JSONObject column = new JSONObject().put("id","column").put("cards",new JSONArray().put(card));
        JSONObject board = new JSONObject().put("columns",new JSONArray().put(column));
        WorkItemArchive.archive(board,"item",100);
        JSONObject archived = WorkItemArchive.cards(board).getJSONObject(0);
        JSONObject details = WorkItemArchive.details(board,archived);
        check(WorkItemComments.read(details).getJSONObject(0).getString("comment").equals("First line\nSecond line"),
                "Archived details preserve individual comments");
        card.put("commentsText","Edited on an old client");
        check(WorkItemComments.read(card).getJSONObject(0).getString("comment").equals("Edited on an old client"),
                "New app recognizes legacy text edits");
    }

    private static void check(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }
}
