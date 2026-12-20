package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.HashSet;
import java.util.Set;

final class WorkItemComments {
    private WorkItemComments() {}

    static JSONArray read(JSONObject card) {
        JSONArray entries = card.optJSONArray("comments");
        JSONObject template = card.optJSONObject("templateData");
        JSONArray imported = template == null ? null : template.optJSONArray("comments");
        if (!card.has("commentsText")) return entries != null ? entries : imported == null ? new JSONArray() : imported;
        String legacy = card.optString("commentsText");
        if (entries != null && legacy.equals(text(entries))) return entries;
        if (imported != null && legacy.equals(text(imported))) return imported;

        Set<String> reserved = new HashSet<>();
        collectIds(entries,reserved);
        collectIds(imported,reserved);
        JSONArray converted = new JSONArray();
        String[] lines = legacy.split("\\r?\\n", -1);
        for (int i = 0; i < lines.length; i++) {
            if (lines[i].trim().isEmpty()) continue;
            JSONObject old = entries == null ? null : entries.optJSONObject(converted.length());
            if (old == null && imported != null) old = imported.optJSONObject(converted.length());
            try {
                if (old != null && lines[i].equals(old.optString("comment"))) converted.put(old);
                else {
                    String id="legacy-comment-"+i;
                    while(reserved.contains(id))id+="-";
                    converted.put(new JSONObject().put("id",id).put("comment",lines[i]));
                }
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
        return converted;
    }

    private static void collectIds(JSONArray entries, Set<String> ids){
        if(entries==null)return;
        for(int i=0;i<entries.length();i++){
            JSONObject entry=entries.optJSONObject(i);
            if(entry!=null)ids.add(entry.optString("id"));
        }
    }

    static String text(JSONArray entries) {
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (i > 0) text.append('\n');
            if (entry != null) text.append(entry.optString("comment"));
        }
        return text.toString();
    }

    static void write(JSONObject card, JSONArray entries) throws JSONException {
        card.put("comments", entries);
        card.put("commentsText", text(entries));
    }
}
