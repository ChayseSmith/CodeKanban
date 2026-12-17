package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class ResourceTags {
    static final String TAGS = "tags";
    static final String DEFINITIONS = "tagDefinitions";

    enum Scope { ITEM, COLUMN, BOARD }

    record Tag(String id, String name, String description, String color, long updatedAt) {
        JSONObject json() throws JSONException {
            return new JSONObject().put("id",id).put("name",name).put("description",description)
                    .put("color",color).put("updatedAt",updatedAt);
        }
    }

    record Target(Scope scope, JSONObject board, JSONObject column, JSONObject resource, boolean archived) {}

    private ResourceTags() {}

    static List<Target> targets(JSONObject data) {
        List<Target> targets = new ArrayList<>();
        JSONArray boards = array(data,"boards");
        for (int b=0; b<boards.length(); b++) {
            JSONObject board = boards.optJSONObject(b);
            if (board == null) continue;
            targets.add(new Target(Scope.BOARD,board,null,board,false));
            JSONArray columns = array(board,"columns");
            for (int c=0; c<columns.length(); c++) {
                JSONObject column = columns.optJSONObject(c);
                if (column == null) continue;
                targets.add(new Target(Scope.COLUMN,board,column,column,false));
                JSONArray cards = array(column,"cards");
                for (int i=0; i<cards.length(); i++) {
                    JSONObject card = cards.optJSONObject(i);
                    if (card != null) targets.add(new Target(Scope.ITEM,board,column,card,false));
                }
            }
            JSONArray archived = WorkItemArchive.cards(board);
            for (int i=0; i<archived.length(); i++) {
                JSONObject card = archived.optJSONObject(i);
                if (card != null) targets.add(new Target(Scope.ITEM,board,null,card,true));
            }
        }
        return targets;
    }

    static Map<String,Tag> catalog(JSONObject data) {
        Map<String,Tag> result = new LinkedHashMap<>();
        collect(result,array(data,DEFINITIONS));
        for (Target target : targets(data)) collect(result,array(target.resource(),TAGS));
        return result;
    }

    private static void collect(Map<String,Tag> result, JSONArray values) {
        for (int i=0; i<values.length(); i++) {
            JSONObject value = values.optJSONObject(i);
            if (value == null) continue;
            String id = value.optString("id"), name = value.optString("name");
            if (id.isEmpty() || name.isEmpty()) continue;
            Tag candidate = new Tag(id,name,value.optString("description"),value.optString("color"),value.optLong("updatedAt"));
            Tag known = result.get(id);
            if (known == null || candidate.updatedAt() > known.updatedAt()) result.put(id,candidate);
        }
    }

    static List<String> ids(JSONObject resource) {
        List<String> ids = new ArrayList<>();
        JSONArray tags = array(resource,TAGS);
        for (int i=0; i<tags.length(); i++) {
            JSONObject tag = tags.optJSONObject(i);
            if (tag != null && !tag.optString("id").isEmpty()) ids.add(tag.optString("id"));
        }
        return ids;
    }

    static boolean has(JSONObject resource,String id) {
        return WorkItemArchive.index(array(resource,TAGS),id) >= 0;
    }

    static void define(JSONObject data,Tag tag) throws JSONException {
        JSONArray definitions = array(data,DEFINITIONS);
        int index = WorkItemArchive.index(definitions,tag.id());
        definitions.put(index<0?definitions.length():index,tag.json());
        data.put(DEFINITIONS,definitions);
    }

    static boolean assign(JSONObject resource,Tag tag,boolean add) throws JSONException {
        JSONArray assignments = array(resource,TAGS);
        int index = WorkItemArchive.index(assignments,tag.id());
        if (add == (index>=0)) return false;
        if (add) resource.put(TAGS,assignments.put(tag.json()));
        else {
            assignments.remove(index);
            if (assignments.length()==0) resource.remove(TAGS);
        }
        return true;
    }

    static void refreshDefinition(JSONObject resource,Tag tag) throws JSONException {
        JSONArray assignments = array(resource,TAGS);
        int index = WorkItemArchive.index(assignments,tag.id());
        if(index>=0) assignments.put(index,tag.json());
    }

    private static JSONArray array(JSONObject resource,String key) {
        JSONArray values = resource.optJSONArray(key);
        return values==null?new JSONArray():values;
    }
}
