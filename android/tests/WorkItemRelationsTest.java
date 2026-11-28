package com.battlemanson.codekanban;
import org.json.*;
public final class WorkItemRelationsTest {
    private static void check(boolean valid,String message){if(!valid)throw new AssertionError(message);}
    private static JSONObject item(String id,String parent)throws Exception{JSONObject item=new JSONObject().put("id",id).put("title",id).put("description","Keep this text").put("tasks",new JSONArray().put(new JSONObject().put("id","task").put("title","Task").put("done",true))).put("reminders",new JSONArray().put(new JSONObject().put("id","reminder").put("date","2026-12-01")));if(!parent.isEmpty())item.put("parentId",parent);return item;}
    private static JSONObject board(JSONObject... items)throws Exception{JSONArray first=new JSONArray(),second=new JSONArray();for(int i=0;i<items.length;i++)(i%2==0?first:second).put(items[i]);return new JSONObject().put("id","board").put("columns",new JSONArray().put(new JSONObject().put("id","todo").put("cards",first)).put(new JSONObject().put("id","done").put("cards",second)));}
    private static String parent(JSONObject board,String id)throws Exception{return WorkItemRelations.find(board,id).card.optString("parentId");}
    private static void rejected(JSONObject board,String child)throws Exception{String before=board.toString();try{WorkItemRelations.transpose(board,child);throw new AssertionError("Invalid transposition accepted");}catch(JSONException expected){}check(before.equals(board.toString()),"Rejected changes must leave the board untouched");}
    public static void main(String[] args)throws Exception{
        JSONObject pair=board(item("parent",""),item("child","parent"));String before=CloudRecords.canonical(pair);JSONObject former=WorkItemRelations.find(pair,"parent").card,child=WorkItemRelations.find(pair,"child").card;JSONObject childColumn=WorkItemRelations.find(pair,"child").column;
        WorkItemRelations.transpose(pair,"child");check(parent(pair,"parent").equals("child")&&parent(pair,"child").isEmpty(),"Root child must become parent and reverse the edge");
        check(WorkItemRelations.find(pair,"child").card==child&&WorkItemRelations.find(pair,"parent").card==former&&WorkItemRelations.find(pair,"child").column==childColumn,"Transposition must preserve item identity and columns");
        WorkItemRelations.transpose(pair,"parent");check(before.equals(CloudRecords.canonical(pair)),"Transposing the reversed pair must restore every field, task and reminder");
        JSONObject tree=board(item("grandparent",""),item("parent","grandparent"),item("child","parent"),item("sibling","parent"),item("descendant","child"));
        JSONObject archived=item("archived","parent");tree.put("templateData",new JSONObject().put("archive",new JSONObject().put("cards",new JSONArray().put(archived))));
        WorkItemRelations.transpose(tree,"child");check(parent(tree,"child").equals("grandparent")&&parent(tree,"parent").equals("child"),"Promoted child must take its parent's place beneath the grandparent");
        check(parent(tree,"sibling").equals("parent")&&parent(tree,"descendant").equals("child")&&archived.getString("parentId").equals("parent"),"Other children and archived links must retain their original parents");
        for(WorkItemRelations.Entry entry:WorkItemRelations.entries(tree))check(WorkItemRelations.canParent(tree,entry.card.getString("id"),entry.card.optString("parentId")),"Transposed tree must remain acyclic");
        rejected(board(item("root","")),"root");rejected(board(item("child","missing")),"child");rejected(board(item("root","")),"missing");rejected(board(item("self","self")),"self");
        rejected(board(item("a","b"),item("b","a")),"a");rejected(board(item("child","parent"),item("parent","missing")),"child");rejected(board(item("child","parent"),item("parent",""),item("parent","")),"child");
        System.out.println("Parent transposition, nested ancestry, unchanged siblings/archives/columns, reversibility and atomic rejection checks passed.");
    }
}
