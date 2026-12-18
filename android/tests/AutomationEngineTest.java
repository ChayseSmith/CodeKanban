package com.battlemanson.codekanban;

import org.json.*;

public final class AutomationEngineTest {
    static final long HOUR=3600000L,NOW=2_000_000_000_000L;
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    static JSONObject card(JSONObject data)throws Exception{return data.getJSONArray("boards").getJSONObject(0).getJSONArray("columns").getJSONObject(0).getJSONArray("cards").getJSONObject(0);}
    static JSONObject fixture()throws Exception{
        JSONObject card=new JSONObject().put("id","item").put("title","Urgent story").put("createdAt",NOW-48*HOUR).put("columnEnteredAt",NOW-12*HOUR).put("tasks",new JSONArray().put(new JSONObject().put("id","t1").put("done",false)).put(new JSONObject().put("id","t2").put("done",false)));
        return new JSONObject().put("boards",new JSONArray().put(new JSONObject().put("id","board").put("columns",new JSONArray().put(new JSONObject().put("id","todo").put("name","To Do").put("cards",new JSONArray().put(card))).put(new JSONObject().put("id","done").put("name","Done").put("cards",new JSONArray()))))).put("automations",new JSONArray());
    }
    static JSONObject condition(String field,String op,String value)throws Exception{return new JSONObject().put("field",field).put("op",op).put("value",value);}
    static JSONObject action(String type,String value)throws Exception{return new JSONObject().put("type",type).put("value",value);}
    static JSONObject rule(String trigger,JSONArray conditions,JSONArray actions)throws Exception{return new JSONObject().put("id","rule").put("name","Test rule").put("enabled",true).put("boardId","").put("trigger",trigger).put("match","all").put("conditions",conditions).put("actions",actions);}
    static JSONObject move(JSONObject data)throws Exception{JSONArray cols=data.getJSONArray("boards").getJSONObject(0).getJSONArray("columns");JSONObject item=cols.getJSONObject(0).getJSONArray("cards").getJSONObject(0);cols.getJSONObject(0).getJSONArray("cards").remove(0);cols.getJSONObject(1).getJSONArray("cards").put(item);return item;}
    static void swipeAutomations()throws Exception{
        JSONObject live=fixture();
        JSONArray boards=live.getJSONArray("boards"),columns=boards.getJSONObject(0).getJSONArray("columns");
        JSONArray source=columns.getJSONObject(0).getJSONArray("cards"),destination=columns.getJSONObject(1).getJSONArray("cards");
        JSONObject item=source.getJSONObject(0),neighbor=new JSONObject().put("id","neighbor").put("title","Urgent neighbor");
        source.put(neighbor);
        boards.put(BoardTemplate.copy(boards.getJSONObject(0)).put("id","other-board"));
        JSONArray rules=live.getJSONArray("automations");
        rules.put(rule("swipeLeft",new JSONArray().put(condition("column","eq","To Do")),new JSONArray()
            .put(action("moveToColumn","done")).put(action("label","finished"))).put("id","left").put("boardId","board"));
        rules.put(rule("swipeRight",new JSONArray().put(condition("title","contains","urgent")),new JSONArray()
            .put(action("completeTasks",""))).put("id","right"));
        rules.put(rule("swipeLeft",new JSONArray(),new JSONArray().put(action("priority","3"))).put("id","disabled").put("enabled",false));
        rules.put(rule("swipeLeft",new JSONArray().put(condition("title","contains","absent")),new JSONArray()
            .put(action("priority","4"))).put("id","unmatched"));
        rules.put(rule("moved",new JSONArray(),new JSONArray().put(action("label","cascaded"))).put("id","moved"));

        JSONObject baseline=BoardTemplate.copy(live),draft=BoardTemplate.copy(live);
        AutomationEngine.Swipe left=new AutomationEngine.Swipe("board","item","swipeLeft");
        AutomationEngine.run(draft,baseline,NOW,"device");
        check(card(draft).optString("labels").isEmpty(),"Saves cannot replay swipes");
        AutomationEngine.run(draft,baseline,NOW,"device",null,left,id->false);
        check(card(draft).optString("labels").isEmpty(),"Read-only boards cannot run swipe rules");
        AutomationEngine.run(draft,baseline,NOW,"device",null,new AutomationEngine.Swipe("other-board","item","swipeLeft"),id->true);
        check(card(draft).optString("labels").isEmpty()&&!draft.getJSONArray("automations").getJSONObject(0).has("runCount"),"Swipe obeys board scope even with matching item IDs");

        AutomationEngine.run(draft,baseline,NOW,"device",null,left,id->true);
        JSONArray savedColumns=draft.getJSONArray("boards").getJSONObject(0).getJSONArray("columns");
        JSONObject moved=savedColumns.getJSONObject(1).getJSONArray("cards").getJSONObject(0);
        check(moved.getString("id").equals("item")&&moved.getString("labels").equals("finished"),"Swipe moves the selected item and runs remaining actions without recursion");
        check(moved.getLong("columnEnteredAt")==NOW&&moved.getLong("createdAt")==NOW-48*HOUR,"Move resets column age and retains item age");
        check(!moved.has("priority")&&!moved.getJSONArray("tasks").getJSONObject(0).getBoolean("done"),"Disabled, unmatched and opposite-direction rules do not fire");
        check(source.length()==2&&destination.length()==0,"Automation movement is isolated to the draft until saved");
        AutomationEngine.adopt(live,draft);
        check(source.length()==1&&source.getJSONObject(0)==neighbor&&destination.getJSONObject(0)==item,"Adoption updates column arrays while preserving live object identity");

        baseline=BoardTemplate.copy(live);
        AutomationEngine.Swipe right=new AutomationEngine.Swipe("board","item","swipeRight");
        AutomationEngine.run(live,baseline,NOW+1,"device",null,right,id->true);
        AutomationEngine.run(live,BoardTemplate.copy(live),NOW+2,"device",null,right,id->true);
        check(item.getJSONArray("tasks").getJSONObject(0).getBoolean("done"),"Right swipe triggers existing actions");
        check(live.getJSONArray("automations").getJSONObject(1).getLong("runCount")==2,"Repeated swipes can run while conditions remain true");

        live=fixture();
        live.getJSONArray("automations").put(rule("swipeLeft",new JSONArray(),new JSONArray().put(action("moveToColumn","Missing"))));
        AutomationEngine.run(live,BoardTemplate.copy(live),NOW,"device",null,left,id->true);
        check(card(live).getString("id").equals("item")&&!live.getJSONArray("automations").getJSONObject(0).has("runCount"),"Missing destinations leave the work item in place");
    }

    static void longSwipes()throws Exception {
        check(AutomationEngine.SWIPE_LEFT.equals(AutomationEngine.swipeTrigger(-90,1500)), "1.5 seconds is a quick swipe");
        check(AutomationEngine.SWIPE_RIGHT.equals(AutomationEngine.swipeTrigger(90,100)), "Quick swipe preserves direction");
        check(AutomationEngine.LONG_SWIPE_LEFT.equals(AutomationEngine.swipeTrigger(-90,1501)), "Holding enters long swipe mode");
        check(AutomationEngine.LONG_SWIPE_RIGHT.equals(AutomationEngine.swipeTrigger(90,2000)), "Long swipe preserves direction");
        JSONObject data=fixture();
        JSONArray rules=data.getJSONArray("automations");
        rules.put(rule("swipeLeft",new JSONArray(),new JSONArray().put(action("label","quick"))).put("id","quick"));
        rules.put(rule("longSwipeLeft",new JSONArray(),new JSONArray().put(action("label","hold"))).put("id","hold").put("name","Hold"));
        rules.put(rule("longSwipeRight",new JSONArray(),new JSONArray().put(action("label","opposite"))).put("id","opposite"));
        JSONObject baseline=BoardTemplate.copy(data);
        check(AutomationEngine.swipeNames(data,baseline,AutomationEngine.items(data).get(0),"longSwipeLeft",NOW)
                .equals(java.util.List.of("Hold")), "Long swipe preview only shows the matching duration and direction");
        AutomationEngine.run(data,baseline,NOW,"device");
        check(card(data).optString("labels").isEmpty(),"Ordinary saves cannot replay long swipes");
        AutomationEngine.run(data,baseline,NOW,"device",null,new AutomationEngine.Swipe("board","item","longSwipeLeft"),id->true);
        check("hold".equals(card(data).optString("labels")),"A long swipe cannot also run quick or opposite-direction rules");
    }

    static void adjacentColumnMoves() throws Exception {
        JSONObject data = fixture();
        JSONArray columns = data.getJSONArray("boards").getJSONObject(0).getJSONArray("columns");
        columns.getJSONObject(1).put("name", "To Do");
        JSONObject item = card(data);
        JSONArray rules = data.getJSONArray("automations");
        rules.put(rule("swipeRight", new JSONArray(), new JSONArray().put(action("moveToNextColumn", ""))).put("id", "next"));
        rules.put(rule("swipeLeft", new JSONArray(), new JSONArray().put(action("moveToPreviousColumn", ""))).put("id", "previous"));
        AutomationEngine.Swipe next = new AutomationEngine.Swipe("board", "item", "swipeRight");
        AutomationEngine.Swipe previous = new AutomationEngine.Swipe("board", "item", "swipeLeft");
        AutomationEngine.run(data, BoardTemplate.copy(data), NOW, "device", null, previous, id -> true);
        check(card(data) == item && !rules.getJSONObject(1).has("runCount"), "Previous at the first column is a no-op");
        AutomationEngine.run(data, BoardTemplate.copy(data), NOW+1, "device", null, next, id -> true);
        check(columns.getJSONObject(1).getJSONArray("cards").getJSONObject(0) == item, "Next follows order even with duplicate titles");
        AutomationEngine.run(data, BoardTemplate.copy(data), NOW+2, "device", null, next, id -> true);
        check(rules.getJSONObject(0).getLong("runCount") == 1 && item.getLong("columnEnteredAt") == NOW+1,
                "Next at the last column does not wrap or reset column age");
        AutomationEngine.run(data, BoardTemplate.copy(data), NOW+3, "device", null, previous, id -> true);
        check(card(data) == item && item.getLong("columnEnteredAt") == NOW+3, "Previous moves back and timestamps the move");
    }

    static void tagAutomations() throws Exception {
        JSONObject live = fixture();
        ResourceTags.Tag tag = new ResourceTags.Tag("review", "Review", "Needs review", "#123456", NOW);
        ResourceTags.define(live, tag);
        JSONArray conditions = new JSONArray().put(condition("itemTag", "ne", tag.id()))
                .put(condition("columnTag", "ne", tag.id())).put(condition("boardTag", "ne", tag.id()));
        JSONArray additions = new JSONArray().put(action("addItemTag", tag.id()))
                .put(action("addColumnTag", tag.id())).put(action("addBoardTag", tag.id()));
        live.getJSONArray("automations").put(rule("swipeLeft", conditions, additions));
        AutomationEngine.Swipe swipe = new AutomationEngine.Swipe("board", "item", "swipeLeft");
        JSONObject restricted = BoardTemplate.copy(live);
        check(AutomationEngine.run(restricted, live, NOW, "test", null, swipe, id -> true, id -> false),
                "a board writer can tag columns and work items");
        check(ResourceTags.targets(restricted).stream().filter(target -> ResourceTags.has(target.resource(), tag.id()))
                .count() == 2, "board tags require board settings permission");

        JSONObject tagged = BoardTemplate.copy(live);
        check(AutomationEngine.run(tagged, live, NOW, "test", null, swipe, id -> true), "swipe adds tags");
        check(ResourceTags.targets(tagged).stream().filter(target -> ResourceTags.has(target.resource(), tag.id()))
                .count() == 3, "all three resource scopes are tagged");
        JSONObject archived = BoardTemplate.copy(tagged);
        WorkItemArchive.archive(archived.getJSONArray("boards").getJSONObject(0), "item", NOW);
        check(ResourceTags.targets(archived).stream().anyMatch(target -> target.archived()
                && ResourceTags.has(target.resource(), tag.id())), "tagged archive items stay discoverable");

        JSONArray required = new JSONArray().put(condition("itemTag", "eq", tag.id()))
                .put(condition("columnTag", "eq", tag.id())).put(condition("boardTag", "eq", tag.id()));
        JSONArray removals = new JSONArray().put(action("removeItemTag", tag.id()))
                .put(action("removeColumnTag", tag.id())).put(action("removeBoardTag", tag.id()));
        tagged.put("automations", new JSONArray().put(rule("swipeLeft", required, removals)));
        JSONObject untagged = BoardTemplate.copy(tagged);
        check(AutomationEngine.run(untagged, tagged, NOW+1, "test", null, swipe, id -> true),
                "a swipe requiring all three assignments removes them");
        check(ResourceTags.targets(untagged).stream().noneMatch(target -> ResourceTags.has(target.resource(), tag.id())),
                "all three assignments are removed");
        check(ResourceTags.catalog(untagged).containsKey(tag.id()), "removing assignments retains the definition");
    }

    static void formulaConditions() throws Exception {
        JSONObject live=fixture();
        JSONObject board=live.getJSONArray("boards").getJSONObject(0).put("name","Projects");
        JSONObject current=board.getJSONArray("columns").getJSONObject(0);
        JSONObject destination=board.getJSONArray("columns").getJSONObject(1);
        card(live).put("userPreference",7).put("priority","4").put("due","2026-12-19");
        JSONObject child=new JSONObject().put("id","child").put("parentId","item").put("priority","9")
                .put("tasks",new JSONArray().put(new JSONObject().put("title","Review").put("done",true)));
        destination.getJSONArray("cards").put(child);
        AutomationEngine.Item item=new AutomationEngine.Item(board,current,card(live));
        check(AutomationFormula.matches("this.user_preference >= 5 and this.column not in [\"Completed\", \"Intend\"]",item),
                "preference alias and column-name membership");
        check(AutomationFormula.matches("this.board.name == \"Projects\" and this.column.name == \"To Do\"",item),
                "board and column dot notation");
        check(AutomationFormula.matches("this.children[0].column.name == \"Done\" and this.children[0].tasks[0].done",item),
                "child location and nested checklist data");
        check(AutomationFormula.matches("any(this.children, it.priority > this.priority) and all(this.tasks, !it.done)",item),
                "array predicates with outer work-item references");
        check(AutomationFormula.matches("\"child\" in this.children.id and this.tasks.length == 2 and this.priority * 2 == 8",item),
                "array projection, length, and arithmetic");
        check(AutomationFormula.matches("!exists(this.children[4].title) and this.due < \"2026-12-20\"",item),
                "missing properties and date strings");
        check(!AutomationFormula.matches("this.unknown >= 3",item),"missing numeric values do not match");
        try {
            AutomationFormula.validate("this.column not in [\"Done\"");
            throw new AssertionError("malformed formula should be rejected");
        } catch (JSONException expected) {
            check(expected.getMessage().contains("Expected"),"syntax error has an explanation");
        }

        JSONArray required=new JSONArray().put(condition("userPreference","present",""))
                .put(condition("userPreference","gte","5"))
                .put(condition("formula","eq","any(this.children, it.column.name == \"Done\")"));
        live.getJSONArray("automations").put(rule("swipeLeft",required,new JSONArray().put(action("label","matched"))));
        AutomationEngine.Swipe swipe=new AutomationEngine.Swipe("board","item","swipeLeft");
        JSONObject draft=BoardTemplate.copy(live);
        check(AutomationEngine.run(draft,live,NOW,"test",null,swipe,id->true)&&card(draft).optString("labels").equals("matched"),
                "formula and basic preference conditions participate in a rule");
        card(live).put("userPreference",0);
        required.put(0,condition("userPreference","absent","")).remove(1);
        draft=BoardTemplate.copy(live);
        check(AutomationEngine.run(draft,live,NOW,"test",null,swipe,id->true),"cleared rank is treated as unset");
    }

    static void reorderAndColors() throws Exception {
        JSONObject live=fixture();
        JSONArray rules=live.getJSONArray("automations");
        JSONObject first=rule("buttonTap",new JSONArray(),new JSONArray().put(action("label","first")))
                .put("id","first").put("name","First").put("buttonId","review")
                .put("buttonSource","column").put("color","#123456");
        JSONObject second=BoardTemplate.copy(first).put("id","second").put("name","Second")
                .put("buttonSource","any").put("color","#ABCDEF");
        JSONObject third=BoardTemplate.copy(second).put("id","third").put("boardId","other").put("color","#777777");
        rules.put(third).put(first).put(second);
        check(AutomationEngine.buttonColor(rules,"board","column","review").equals("#123456"),
                "topmost matching enabled rule sets button color");
        check(AutomationEngine.buttonColor(rules,"board","item","review").equals("#ABCDEF"),
                "button location must match");
        check(AutomationEngine.reorder(rules,2,0)&&rules.getJSONObject(1)==third&&rules.getJSONObject(2)==first,
                "moving upward shifts intervening rules without swapping");
        check(AutomationEngine.buttonColor(rules,"board","column","review").equals("#ABCDEF"),
                "reordering updates button precedence");
        second.put("enabled",false);
        check(AutomationEngine.buttonColor(rules,"board","column","review").equals("#123456"),
                "disabled rules are skipped");
        check(AutomationEngine.reorder(rules,0,2)&&rules.getJSONObject(0)==third&&rules.getJSONObject(1)==first,
                "moving to bottom preserves the remaining order");
        first.put("trigger","swipeLeft");
        java.util.List<AutomationEngine.SwipePreview> previews=AutomationEngine.swipePreviews(live,live,
                AutomationEngine.items(live).get(0),"swipeLeft",NOW);
        check(previews.equals(java.util.Collections.singletonList(new AutomationEngine.SwipePreview("First","#123456"))),
                "matching swipe preview returns the rule name and color");
    }

    public static void main(String[] args)throws Exception{
        reorderAndColors();
        formulaConditions();
        tagAutomations();
        longSwipes();
        adjacentColumnMoves();
        swipeAutomations();
        JSONObject archiveLive = fixture();
        JSONArray archiveRules = archiveLive.getJSONArray("automations");
        archiveRules.put(rule("swipeLeft", new JSONArray(), new JSONArray()
                .put(action("label", "finished")).put(action("moveToColumn", "Done")).put(action("archive", "")))
                .put("name", "Archive finished item"));
        archiveRules.put(rule("swipeLeft", new JSONArray(), new JSONArray().put(action("archive", ""))).put("id", "later"));
        JSONObject archiveDraft = BoardTemplate.copy(archiveLive);
        AutomationEngine.Swipe archiveSwipe = new AutomationEngine.Swipe("board", "item", "swipeLeft");
        check(AutomationEngine.swipeNames(archiveLive, archiveLive, AutomationEngine.items(archiveLive).get(0),
                "swipeLeft", NOW).equals(java.util.List.of("Archive finished item")), "Preview stops at archive");
        AutomationEngine.run(archiveDraft, archiveLive, NOW, "device", null, archiveSwipe, id -> true);
        AutomationEngine.adopt(archiveLive, archiveDraft);
        JSONObject archivedBoard = archiveLive.getJSONArray("boards").getJSONObject(0);
        check(AutomationEngine.items(archiveLive).isEmpty(), "Archived item is removed from active columns");
        JSONObject archivedCard = WorkItemArchive.cards(archivedBoard).getJSONObject(0);
        check("done".equals(archivedCard.getString("listId")), "Archive remembers the column at the time of archiving");
        JSONObject restored = WorkItemArchive.details(archivedBoard, archivedCard);
        check("finished".equals(restored.getString("labels")) && restored.has("archiveHistory"), "Archive retains prior actions and history");
        check(!archiveLive.getJSONArray("automations").getJSONObject(1).has("runCount"), "Later rules skip archived items");
        JSONObject data=fixture(),baseline=BoardTemplate.copy(data);
        data.getJSONArray("automations").put(rule("moved",new JSONArray().put(condition("column","eq","Done")),new JSONArray().put(action("completeTasks","")).put(action("reminder","60"))));
        JSONObject moved=move(data);AutomationEngine.run(data,baseline,NOW,"device-one");
        check(moved.getJSONArray("tasks").getJSONObject(0).getBoolean("done")&&moved.getJSONArray("tasks").getJSONObject(1).getBoolean("done"),"Moving completes all tasks");
        JSONObject reminder=moved.getJSONArray("reminders").getJSONObject(0);check(reminder.getLong("at")==NOW+HOUR,"Relative reminder delay");check("device-one".equals(reminder.getString("originDeviceId")),"Automated reminder uses executing device");
        check(moved.getLong("columnEnteredAt")==NOW,"Move resets column age");
        baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+60000,"device-one");check(moved.getJSONArray("reminders").length()==1,"Saving again does not replay move event");
        data=fixture();baseline=BoardTemplate.copy(data);JSONObject age=rule("conditions",new JSONArray().put(condition("ageHours","gte","48")),new JSONArray().put(action("color","#EF4444")).put(action("reminder","10")));data.getJSONArray("automations").put(age);
        AutomationEngine.run(data,baseline,NOW-1,"device");check(!card(data).has("automationColor"),"Age threshold is not early");
        baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW,"device");check("#EF4444".equals(card(data).getString("automationColor")),"Age threshold colors card");
        baseline=BoardTemplate.copy(data);check(!AutomationEngine.run(data,baseline,NOW+60000,"device"),"No writes or duplicate reminders every minute");check(card(data).getJSONArray("reminders").length()==1,"Condition reminder fires only once");
        card(data).put("createdAt",NOW+100*HOUR);baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+2*HOUR,"device");card(data).put("createdAt",NOW-48*HOUR);baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+3*HOUR,"device");check(card(data).getJSONArray("reminders").length()==2,"Leaving and re-entering conditions permits another run");
        data=fixture();baseline=BoardTemplate.copy(data);JSONObject scoped=rule("conditions",new JSONArray(),new JSONArray().put(action("color","#000000"))).put("boardId","another-board");data.getJSONArray("automations").put(scoped);AutomationEngine.run(data,baseline,NOW,"device");check(!card(data).has("automationColor"),"Board scope respected");
        scoped.put("boardId","").put("enabled",false);baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW,"device");check(!card(data).has("automationColor"),"Disabled rule does not execute");
        scoped.put("enabled",true).put("conditions",new JSONArray().put(condition("title","contains","absent")).put(condition("title","contains","urgent"))).put("match","any");baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW,"device");check(card(data).has("automationColor"),"Any condition supports case-insensitive text");
        data=fixture();baseline=BoardTemplate.copy(data);data.getJSONArray("automations").put(rule("updated",new JSONArray(),new JSONArray().put(action("label","review"))));card(data).put("title","Changed");AutomationEngine.run(data,baseline,NOW,"device");check(card(data).getString("labels").equals("review"),"Edit event executes actions");baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+HOUR,"device");check(data.getJSONArray("automations").getJSONObject(0).getLong("runCount")==1,"No recursive update loop");
        data=fixture();baseline=BoardTemplate.copy(data);data.getJSONArray("automations").put(rule("created",new JSONArray(),new JSONArray().put(action("priority","1"))));JSONObject fresh=new JSONObject().put("id","new").put("title","New item");data.getJSONArray("boards").getJSONObject(0).getJSONArray("columns").getJSONObject(0).getJSONArray("cards").put(fresh);AutomationEngine.run(data,baseline,NOW,"device");check(fresh.optString("priority").equals("1")&&!card(data).has("priority"),"Created trigger excludes existing items");
        data=fixture();JSONObject liveCard=card(data),liveTask=liveCard.getJSONArray("tasks").getJSONObject(0);JSONObject draft=BoardTemplate.copy(data);card(draft).getJSONArray("tasks").getJSONObject(0).put("done",true);card(draft).put("automationColor","#123456");check(!liveTask.optBoolean("done"),"Evaluation draft leaves unsaved state unchanged");AutomationEngine.adopt(data,draft);check(liveCard==card(data)&&liveTask==card(data).getJSONArray("tasks").getJSONObject(0)&&liveTask.optBoolean("done"),"Successful save preserves live object identity");
        JSONObject invalid=rule("conditions",new JSONArray().put(condition("ageHours","gte","NaN")),new JSONArray().put(action("color","red")));boolean rejected=false;try{AutomationEngine.validate(invalid);}catch(JSONException e){rejected=true;}check(rejected,"Invalid rule values rejected");
        data=fixture();card(data).remove("createdAt");card(data).remove("columnEnteredAt");AutomationEngine.initialize(data,NOW);check(card(data).getLong("createdAt")==NOW,"Legacy age starts at migration");
        data=fixture();baseline=BoardTemplate.copy(data);data.getJSONArray("automations").put(rule("moved",new JSONArray().put(condition("previousColumn","eq","To Do")),new JSONArray().put(action("label","moved"))));
        JSONObject another=new JSONObject().put("id","second").put("columns",new JSONArray().put(new JSONObject().put("id","destination").put("name","Ready").put("cards",new JSONArray())));data.getJSONArray("boards").put(another);JSONObject transferred=card(data);data.getJSONArray("boards").getJSONObject(0).getJSONArray("columns").getJSONObject(0).getJSONArray("cards").remove(0);another.getJSONArray("columns").getJSONObject(0).getJSONArray("cards").put(transferred);AutomationEngine.run(data,baseline,NOW,"device");check(transferred.optString("labels").equals("moved"),"Cross-board moves preserve previous-column trigger context");
        data=fixture();baseline=BoardTemplate.copy(data);data.getJSONArray("automations").put(rule("created",new JSONArray(),new JSONArray().put(action("priority","3"))));JSONObject duplicate=BoardTemplate.copy(data.getJSONArray("boards").getJSONObject(0)).put("id","duplicate-board");data.getJSONArray("boards").put(duplicate);AutomationEngine.run(data,baseline,NOW,"device");check(duplicate.getJSONArray("columns").getJSONObject(0).getJSONArray("cards").getJSONObject(0).optString("priority").equals("3"),"Template card IDs in a new board count as creation, not a move");
        // Staleness measures the current uninterrupted stay in a column.
        data=fixture();baseline=BoardTemplate.copy(data);
        data.getJSONArray("automations").put(rule("conditions",new JSONArray().put(condition("columnAgeHours","gte","24")),new JSONArray().put(action("color","#EF4444"))));
        AutomationEngine.run(data,baseline,NOW+12*HOUR-1,"device");check(!card(data).has("automationColor"),"Column-age threshold is not early");
        baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+12*HOUR,"device");check(card(data).has("automationColor"),"Stale column age reaches configured threshold");
        long originalCreated=card(data).getLong("createdAt");baseline=BoardTemplate.copy(data);JSONObject traveling=move(data);AutomationEngine.run(data,baseline,NOW+13*HOUR,"device");check(traveling.getLong("columnEnteredAt")==NOW+13*HOUR,"Moving away resets column age");
        baseline=BoardTemplate.copy(data);JSONArray cols=data.getJSONArray("boards").getJSONObject(0).getJSONArray("columns");cols.getJSONObject(1).getJSONArray("cards").remove(0);cols.getJSONObject(0).getJSONArray("cards").put(traveling);AutomationEngine.run(data,baseline,NOW+14*HOUR,"device");check(traveling.getLong("columnEnteredAt")==NOW+14*HOUR,"Moving back restarts age instead of restoring the previous stay");
        check(traveling.getLong("createdAt")==originalCreated,"Column moves preserve total work item age");
        baseline=BoardTemplate.copy(data);traveling.put("title","Edited in place");AutomationEngine.run(data,baseline,NOW+15*HOUR,"device");check(traveling.getLong("columnEnteredAt")==NOW+14*HOUR,"Ordinary edits do not reset column age");
        data=BoardTemplate.copy(data);baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+16*HOUR,"device");check(card(data).getLong("columnEnteredAt")==NOW+14*HOUR,"Column age survives serialization and restart");
        check(data.getJSONArray("automations").getJSONObject(0).getLong("runCount")==1,"A previous stay does not make the new stay stale");
        baseline=BoardTemplate.copy(data);AutomationEngine.run(data,baseline,NOW+38*HOUR,"device");check(data.getJSONArray("automations").getJSONObject(0).getLong("runCount")==2,"Rule can trigger again after a new full stale interval");
        System.out.println("Automation event, age, conditions, idempotence, device origin, scope, validation and atomic-draft checks passed.");
    }
}
