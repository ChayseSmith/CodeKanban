package com.battlemanson.codekanban;
import java.nio.file.*;
import java.util.*;
import org.json.*;
public final class WorkItemQueryTest {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));Locale.setDefault(Locale.US);JSONObject fixture=new JSONObject(Files.readString(Path.of("android/tests/work-item-query-parity.json")));long now=fixture.getLong("now");List<WorkItemQuery.Row> rows=new ArrayList<>();JSONArray input=fixture.getJSONArray("rows");
        for(int i=0;i<input.length();i++){JSONObject row=input.getJSONObject(i);rows.add(new WorkItemQuery.Row(new JSONObject().put("name",row.getString("board")),new JSONObject().put("name",row.getString("column")),BoardTemplate.convertCard(row.getJSONObject("card"))));}
        String before=input.toString();JSONArray cases=fixture.getJSONArray("cases");for(int i=0;i<cases.length();i++){JSONObject test=cases.getJSONObject(i),config=test.getJSONObject("query");WorkItemQuery query=new WorkItemQuery();query.search=config.getString("search");query.sort=config.getString("sort");query.direction=config.getString("direction");JSONArray rules=config.getJSONArray("rules");for(int r=0;r<rules.length();r++){JSONObject rule=rules.getJSONObject(r);query.rules.add(new WorkItemQuery.Rule(rule.getString("field"),rule.getString("operator"),rule.getString("value")));}JSONArray result=new JSONArray();for(WorkItemQuery.Row row:query.apply(rows,now))result.put(row.card.getString("id"));check(result.toString().equals(test.getJSONArray("expected").toString()),test.getString("name")+": expected "+test.getJSONArray("expected")+" got "+result);}
        check(before.equals(input.toString()),"Queries must not mutate original records");WorkItemQuery query=new WorkItemQuery();check(!query.filtering()&&!query.active()&&query.showColumn(Collections.emptyList()),"Empty controls preserve columns");query.sort="title";check(!query.filtering()&&query.active()&&query.showColumn(Collections.emptyList()),"Sort alone does not hide empty columns");query.search="  ";check(!query.filtering(),"Whitespace is not search criteria");query.rules.add(new WorkItemQuery.Rule("title","empty",""));check(query.filtering()&&!query.showColumn(Collections.emptyList())&&query.showColumn(rows),"Filter criteria hide only empty columns");query.clear();check(!query.active()&&query.direction.equals("asc"),"Clear resets search, filters and sort");
        JSONObject edited=BoardTemplate.convertCard(new JSONObject().put("id","edited").put("title","Edited").put("dueDate","2025-01-01T00:00:00Z"));edited.put("due","");check(WorkItemQuery.value(new WorkItemQuery.Row(rows.get(0).board,rows.get(0).column,edited),"dueDate")==null,"Clearing the native due date must not resurrect template metadata");
        edited.put("due","2025-01-01 12:30");check(WorkItemQuery.value(new WorkItemQuery.Row(rows.get(0).board,rows.get(0).column,edited),"dueDate").equals("2025-01-01T12:30:00.000Z"),"Android's native due-date format must be searchable and sortable");
        query.search="matching";
        query.sort="title";
        JSONObject board=new JSONObject();
        JSONObject moving=new JSONObject().put("title","A matching item");
        JSONObject existing=new JSONObject().put("title","Z matching item");
        JSONObject excluded=new JSONObject().put("title","Hidden");
        JSONObject from=new JSONObject().put("cards",new JSONArray().put(moving));
        JSONObject to=new JSONObject().put("cards",new JSONArray().put(existing).put(excluded));
        WorkItemQuery.Row visible=query.apply(WorkItemQuery.rows(board,from),now).get(0);
        check(CardMoves.transfer(visible.column,to,visible.card,()->true),"Move the actual record from the filtered board");
        List<WorkItemQuery.Row> destination=query.apply(WorkItemQuery.rows(board,to),now);
        check(destination.size()==2&&destination.get(0).card==moving&&destination.get(1).card==existing,
                "Destination keeps the active search and displays the moved item in sort order");
        System.out.println(cases.length()+" VS Code reference query cases, native mappings, clear-state and immutable record checks passed.");
    }
}
