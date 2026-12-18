package com.battlemanson.codekanban;

import org.json.*;
import java.util.*;

/** Deterministic rule evaluation on a caller-owned draft. No Android or network dependency. */
final class AutomationEngine {
    static final String SWIPE_LEFT="swipeLeft", SWIPE_RIGHT="swipeRight";
    static final String LONG_SWIPE_LEFT="longSwipeLeft", LONG_SWIPE_RIGHT="longSwipeRight";
    static final long QUICK_SWIPE_MS=1500;
    static final String[] TRIGGERS={"created","updated","moved","conditions","buttonTap","buttonDoubleTap","buttonLongPress",SWIPE_LEFT,SWIPE_RIGHT,LONG_SWIPE_LEFT,LONG_SWIPE_RIGHT};
    static final String[] FIELDS={"column","previousColumn","ageHours","columnAgeHours","title","description","labels","priority","points","difficulty","overdue","tasksComplete","recurring","itemTag","columnTag","boardTag","userPreference","formula"};
    static final String[] OPS={"eq","ne","contains","gte","lte","present","absent"};
    static final String ARCHIVE = "archive";
    static final String MOVE_NEXT_COLUMN = "moveToNextColumn", MOVE_PREVIOUS_COLUMN = "moveToPreviousColumn";
    static final String[] ACTIONS={"color","clearColor","completeTasks","reopenTasks","reminder","label","priority","points","difficulty","resetColumnAge","setColumnAgeHours","resetItemAge","setItemAgeHours","title","description","due","clearDue","moveToColumn",ARCHIVE,MOVE_NEXT_COLUMN,MOVE_PREVIOUS_COLUMN,"addItemTag","removeItemTag","addColumnTag","removeColumnTag","addBoardTag","removeBoardTag"};
    static final class Item {
        final JSONObject board,card;
        JSONObject column;
        Item(JSONObject b,JSONObject c,JSONObject w){board=b;column=c;card=w;}
        String key(){return board.optString("id")+"/"+card.optString("id");}
    }
    record Swipe(String board, String card, String trigger) {
        boolean includes(Item item) {
            return board.equals(item.board.optString("id")) && card.equals(item.card.optString("id"));
        }
    }
    private AutomationEngine(){}

    static String swipeTrigger(float distance, long elapsedMs) {
        if (elapsedMs > QUICK_SWIPE_MS) return distance < 0 ? LONG_SWIPE_LEFT : LONG_SWIPE_RIGHT;
        return distance < 0 ? SWIPE_LEFT : SWIPE_RIGHT;
    }

    private static boolean isSwipeTrigger(String trigger) {
        return SWIPE_LEFT.equals(trigger) || SWIPE_RIGHT.equals(trigger)
                || LONG_SWIPE_LEFT.equals(trigger) || LONG_SWIPE_RIGHT.equals(trigger);
    }
    static List<Item> items(JSONObject data)throws JSONException{
        List<Item> items=new ArrayList<>();JSONArray boards=data.optJSONArray("boards");if(boards==null)return items;
        for(int b=0;b<boards.length();b++){JSONObject board=boards.getJSONObject(b);for(WorkItemRelations.Entry e:WorkItemRelations.entries(board))items.add(new Item(board,e.column,e.card));}return items;
    }
    static void validate(JSONObject rule)throws JSONException{
        if(rule.optString("id").isEmpty()||rule.optString("name").trim().isEmpty())throw new JSONException("Give the automation a name.");
        if(!Arrays.asList(TRIGGERS).contains(rule.optString("trigger")))throw new JSONException("Choose a supported trigger.");
        if(!Arrays.asList("all","any").contains(rule.optString("match","all")))throw new JSONException("Choose All or Any conditions.");
        if(rule.optString("trigger").startsWith("button")){if(!BoardButtons.validId(rule.optString("buttonId")))throw new JSONException("Enter a valid button ID to match.");if(!Arrays.asList(BoardButtons.SOURCES).contains(rule.optString("buttonSource","any")))throw new JSONException("Choose a button location.");}
        JSONArray conditions=rule.getJSONArray("conditions"),actions=rule.getJSONArray("actions");
        if(actions.length()==0)throw new JSONException("Add at least one action.");
        for(int i=0;i<conditions.length();i++){JSONObject c=conditions.getJSONObject(i);String field=c.getString("field"),op=c.getString("op");
            if(!Arrays.asList(FIELDS).contains(field)||!Arrays.asList(OPS).contains(op))throw new JSONException("Unsupported condition.");
            if(field.equals("formula")){AutomationFormula.validate(c.getString("value"));continue;}
            if(field.equals("userPreference")&&presenceOperator(op))continue;
            if(tagField(field)!=null&&(!Arrays.asList("eq","ne").contains(op)||c.getString("value").isEmpty()))throw new JSONException("Choose a tag and whether it is assigned.");
            if(numeric(field)){double v=number(c.getString("value"));if(!Double.isFinite(v)||v<0)throw new JSONException("Numeric conditions require a non-negative number.");if(!Arrays.asList("eq","ne","gte","lte").contains(op))throw new JSONException("Choose a numeric comparison.");}
            else if(!Arrays.asList("eq","ne","contains").contains(op))throw new JSONException("Choose a text comparison.");
        }
        for(int i=0;i<actions.length();i++){JSONObject a=actions.getJSONObject(i);String type=a.getString("type"),v=a.optString("value");if(!Arrays.asList(ACTIONS).contains(type))throw new JSONException("Unsupported action.");
            if(type.equals("color")&&!v.matches("#[0-9a-fA-F]{6}"))throw new JSONException("Use a color such as #EF4444.");
            if(Arrays.asList("reminder","priority","points","difficulty").contains(type)){double n=number(v);if(!Double.isFinite(n)||n<0||(type.equals("reminder")&&(n<1||n>525600)))throw new JSONException("Use a non-negative number; reminder delay must be 1–525600 minutes.");}
            if(type.equals("setColumnAgeHours")||type.equals("setItemAgeHours")){double hours=number(v);if(!Double.isFinite(hours)||hours<0||hours>876000)throw new JSONException("Age must be between 0 and 876000 hours (100 years).");}
            if(type.equals("title")&&v.trim().isEmpty())throw new JSONException("Work item titles cannot be empty.");
            if(tagAction(type)!=null&&v.isEmpty())throw new JSONException("Choose a tag.");
            if(type.equals("moveToColumn")&&v.trim().isEmpty())throw new JSONException("Enter the destination column name.");
            if(type.equals("due"))try{java.time.LocalDate.parse(v);}catch(Exception e){throw new JSONException("Due dates must use YYYY-MM-DD.");}
            if(type.equals("label")&&(v.trim().isEmpty()||v.contains(",")))throw new JSONException("Enter one non-empty label without commas.");
        }
    }
    static ResourceTags.Scope tagField(String field) {
        switch(field) {
            case "itemTag": return ResourceTags.Scope.ITEM;
            case "columnTag": return ResourceTags.Scope.COLUMN;
            case "boardTag": return ResourceTags.Scope.BOARD;
            default: return null;
        }
    }
    static ResourceTags.Scope tagAction(String action) {
        switch(action) {
            case "addItemTag": case "removeItemTag": return ResourceTags.Scope.ITEM;
            case "addColumnTag": case "removeColumnTag": return ResourceTags.Scope.COLUMN;
            case "addBoardTag": case "removeBoardTag": return ResourceTags.Scope.BOARD;
            default: return null;
        }
    }
    private static JSONObject tagTarget(Item item,ResourceTags.Scope scope) {
        switch(scope) {
            case BOARD: return item.board;
            case COLUMN: return item.column;
            default: return item.card;
        }
    }
    static boolean presenceOperator(String op){return op.equals("present")||op.equals("absent");}
    private static boolean numeric(String field){return Arrays.asList("ageHours","columnAgeHours","priority","points","difficulty","userPreference").contains(field);}
    private static double number(String value){try{return Double.parseDouble(value);}catch(Exception e){return Double.NaN;}}
    private static Item previous(Item item,List<Item> before,List<Item> current){
        for(Item old:before)if(old.key().equals(item.key()))return old;
        Item found=null;for(Item old:before)if(old.card.optString("id").equals(item.card.optString("id"))){boolean retained=false;for(Item live:current)if(live.key().equals(old.key())){retained=true;break;}if(retained)continue;if(found!=null)return null;found=old;}return found;
    }
    private static boolean wasArchived(JSONObject baseline, Item item) {
        JSONArray boards = baseline.optJSONArray("boards");
        int index = WorkItemArchive.index(boards, item.board.optString("id"));
        return index >= 0 && WorkItemArchive.index(WorkItemArchive.cards(boards.optJSONObject(index)),
                item.card.optString("id")) >= 0;
    }
    static boolean initialize(JSONObject data,long now)throws JSONException{
        boolean changed=false;for(Item i:items(data)){
            if(!i.card.has("createdAt")){i.card.put("createdAt",now);changed=true;}
            if(!i.card.has("columnEnteredAt")){i.card.put("columnEnteredAt",now);changed=true;}
        }return changed;
    }
    record SwipePreview(String name, String color) {}

    static List<String> swipeNames(JSONObject data, JSONObject baseline, Item item, String trigger, long now)
            throws JSONException {
        List<String> names = new ArrayList<>();
        for (SwipePreview preview : swipePreviews(data, baseline, item, trigger, now)) names.add(preview.name());
        return names;
    }

    static List<SwipePreview> swipePreviews(JSONObject data, JSONObject baseline, Item item, String trigger, long now)
            throws JSONException {
        List<SwipePreview> previews = new ArrayList<>();
        JSONArray rules = data.optJSONArray("automations");
        if (rules == null) return previews;
        Item before = previous(item, items(baseline), items(data));
        for (int i = 0; i < rules.length(); i++) {
            JSONObject rule = rules.optJSONObject(i);
            if (rule == null || !rule.optBoolean("enabled", true) || !trigger.equals(rule.optString("trigger"))
                    || !inScope(rule, item)) continue;
            try {
                validate(rule);
                if (!matches(rule, item, before, now)) continue;
                previews.add(new SwipePreview(rule.getString("name"), ruleColor(rule)));
                JSONArray actions = rule.getJSONArray("actions");
                for (int j = 0; j < actions.length(); j++) {
                    if (ARCHIVE.equals(actions.getJSONObject(j).getString("type"))) return previews;
                }
            } catch (JSONException invalid) {
                // Invalid rules are skipped during execution too.
            }
        }
        return previews;
    }

    static String ruleColor(JSONObject rule) {
        String color = rule.optString("color");
        return color.matches("#[0-9a-fA-F]{6}") ? color : "";
    }

    static String buttonColor(JSONArray rules, String boardId, String source, String buttonId) {
        if (rules == null) return "";
        for (int i = 0; i < rules.length(); i++) {
            JSONObject rule = rules.optJSONObject(i);
            if (rule == null || !rule.optBoolean("enabled", true) || !rule.optString("trigger").startsWith("button")) continue;
            String scope = rule.optString("boardId");
            if ((!scope.isEmpty() && !scope.equals(boardId)) || !matchesButton(rule, source, buttonId)) continue;
            try {
                validate(rule);
                return ruleColor(rule);
            } catch (JSONException invalid) {
                // Invalid rules are skipped during execution too.
            }
        }
        return "";
    }

    private static boolean matchesButton(JSONObject rule, String source, String buttonId) {
        String ruleSource = rule.optString("buttonSource", "any");
        return rule.optString("buttonId").equals(buttonId) && (ruleSource.equals("any") || ruleSource.equals(source));
    }

    static boolean reorder(JSONArray rules, int from, int to) throws JSONException {
        if (from < 0 || to < 0 || from >= rules.length() || to >= rules.length() || from == to) return false;
        Object moved = rules.get(from);
        int step = from < to ? 1 : -1;
        for (int i = from; i != to; i += step) rules.put(i, rules.get(i + step));
        rules.put(to, moved);
        return true;
    }

    private static boolean inScope(JSONObject rule, Item item) {
        String scope = rule.optString("boardId");
        return scope.isEmpty() || scope.equals(item.board.optString("id"));
    }

    /** Event rules use only user changes, not actions produced by earlier rules. */
    static boolean run(JSONObject draft,JSONObject baseline,long now,String device)throws JSONException{
        return run(draft,baseline,now,device,null);
    }
    static boolean run(JSONObject draft,JSONObject baseline,long now,String device,BoardButtons.Event button)throws JSONException{
        return run(draft,baseline,now,device,button,id->true);
    }
    static boolean run(JSONObject draft,JSONObject baseline,long now,String device,BoardButtons.Event button,java.util.function.Predicate<String> canWrite)throws JSONException{
        return run(draft,baseline,now,device,button,null,canWrite);
    }
    static boolean run(JSONObject draft,JSONObject baseline,long now,String device,BoardButtons.Event button,Swipe swipe,java.util.function.Predicate<String> canWrite)throws JSONException{
        return run(draft,baseline,now,device,button,swipe,canWrite,canWrite);
    }
    static boolean run(JSONObject draft,JSONObject baseline,long now,String device,BoardButtons.Event button,Swipe swipe,
                       java.util.function.Predicate<String> canWrite,java.util.function.Predicate<String> canEditBoard)throws JSONException{
        if(button!=null&&!BoardButtons.exists(draft,button))throw new JSONException("The pressed button no longer exists.");
        String original=draft.toString();List<Item> old=items(baseline),current=items(draft);
        for(Item item:current){if(!canWrite.test(item.board.optString("id")))continue;Item before=previous(item,old,current);if(!item.card.has("createdAt"))item.card.put("createdAt",now);
            if(before==null||!before.column.optString("id").equals(item.column.optString("id"))||!before.board.optString("id").equals(item.board.optString("id")))item.card.put("columnEnteredAt",now);
            else if(!item.card.has("columnEnteredAt"))item.card.put("columnEnteredAt",now);
        }
        JSONObject eventSnapshot=BoardTemplate.copy(draft);List<Item> events=items(eventSnapshot);JSONArray rules=draft.optJSONArray("automations");if(rules==null)return !original.equals(draft.toString());
        JSONObject state=draft.optJSONObject("automationState");if(state==null){state=new JSONObject();draft.put("automationState",state);}
        Set<String> activeRules=new HashSet<>(), archived=new HashSet<>();
        Map<String,ResourceTags.Tag> tags=null;
        for(int r=0;r<rules.length();r++){JSONObject rule=rules.getJSONObject(r);String rid=rule.optString("id");activeRules.add(rid);
            if(!rule.optBoolean("enabled",true)){state.remove(rid);continue;}
            try{validate(rule);}catch(JSONException invalid){rule.put("error",invalid.getMessage());continue;}
            String trigger=rule.optString("trigger");
            boolean buttonRule=trigger.startsWith("button");
            boolean swipeRule=isSwipeTrigger(trigger);
            if(swipeRule&&(swipe==null||!trigger.equals(swipe.trigger())))continue;
            if(buttonRule&&(button==null||!matchesButton(rule,button.source,button.button)))continue;
            rule.remove("error");JSONObject matches=state.optJSONObject(rid);if(matches==null){matches=new JSONObject();state.put(rid,matches);}
            Set<String> live=new HashSet<>();
            for(int i=0;i<events.size();i++){Item event=events.get(i),target=current.get(i),before=previous(event,old,events);String key=event.key();if(archived.contains(key))continue;live.add(key);if(!canWrite.test(event.board.optString("id")))continue;
                if(!inScope(rule,event)){matches.remove(key);continue;}
                if((buttonRule&&!button.includes(event))||(swipeRule&&!swipe.includes(event)))continue;
                boolean match=matches(rule,event,before,now),was=matches.optBoolean(key);if(match)matches.put(key,true);else matches.remove(key);
                boolean moved=before!=null&&(!before.column.optString("id").equals(event.column.optString("id"))||!before.board.optString("id").equals(event.board.optString("id")));
                boolean fire=swipeRule||(buttonRule?trigger.equals(button.gesture.equals("tap")?"buttonTap":button.gesture.equals("doubleTap")?"buttonDoubleTap":"buttonLongPress"):trigger.equals("created")?before==null&&!wasArchived(baseline,event):trigger.equals("moved")?moved:trigger.equals("updated")?before!=null&&!content(before.card).equals(content(event.card)):!was);
                if(!match||!fire)continue;
                JSONArray actions=rule.getJSONArray("actions");
                boolean applied=false;
                for(int a=0;a<actions.length();a++){
                    JSONObject action=actions.getJSONObject(a);
                    String type = action.getString("type");
                    if (ARCHIVE.equals(type)) {
                        WorkItemArchive.archive(target.board, target.card.getString("id"), now);
                        archived.add(key);
                        applied = true;
                        break;
                    }
                    ResourceTags.Scope tagScope=tagAction(type);
                    if(tagScope!=null){
                        if(tagScope==ResourceTags.Scope.BOARD&&!canEditBoard.test(target.board.optString("id")))continue;
                        if(tags==null)tags=ResourceTags.catalog(draft);
                        ResourceTags.Tag tag=tags.get(action.optString("value"));
                        if(tag!=null){
                            boolean changed=ResourceTags.assign(tagTarget(target,tagScope),tag,type.startsWith("add"));
                            if(changed)ResourceTags.define(draft,tag);
                            applied|=changed;
                        }
                        continue;
                    }
                    switch (type) {
                        case "moveToColumn": applied |= moveToColumn(target,action.optString("value").trim(),now); break;
                        case MOVE_NEXT_COLUMN: applied |= moveRelative(target,1,now); break;
                        case MOVE_PREVIOUS_COLUMN: applied |= moveRelative(target,-1,now); break;
                        default: act(target.card,action,rid,now,device); applied=true;
                    }
                }
                if(applied)rule.put("lastRunAt",now).put("runCount",rule.optLong("runCount")+1);
            }
            for(String key:new ArrayList<>(keys(matches)))if(!live.contains(key))matches.remove(key);
        }
        // Re-arm immediately when actions make a previously matched condition false.
        // This survives closing the app until after the next stale threshold.
        for(int r=0;r<rules.length();r++){JSONObject rule=rules.getJSONObject(r);if(!rule.optBoolean("enabled",true)||!rule.optString("trigger").equals("conditions")||rule.has("error"))continue;
            JSONObject remembered=state.optJSONObject(rule.optString("id"));if(remembered==null)continue;
            for(Item item:current)if(remembered.optBoolean(item.key())&&(archived.contains(item.key())||!matches(rule,item,previous(item,old,current),now)))remembered.remove(item.key());
        }
        for(String key:new ArrayList<>(keys(state)))if(!activeRules.contains(key))state.remove(key);
        return !original.equals(draft.toString());
    }
    private static Set<String> keys(JSONObject o){Set<String> keys=new HashSet<>();Iterator<String> it=o.keys();while(it.hasNext())keys.add(it.next());return keys;}
    private static String content(JSONObject card)throws JSONException{JSONObject copy=BoardTemplate.copy(card);copy.remove("createdAt");copy.remove("columnEnteredAt");return copy.toString();}
    private static boolean matches(JSONObject rule,Item item,Item before,long now)throws JSONException{
        JSONArray conditions=rule.getJSONArray("conditions");boolean any=rule.optString("match","all").equals("any");if(conditions.length()==0)return true;
        for(int i=0;i<conditions.length();i++){boolean matched=condition(conditions.getJSONObject(i),item,before,now);if(any&&matched)return true;if(!any&&!matched)return false;}return !any;
    }
    private static boolean condition(JSONObject condition,Item item,Item before,long now)throws JSONException{
        String field=condition.getString("field"),op=condition.getString("op"),wanted=condition.getString("value"),value;
        if(field.equals("formula"))return AutomationFormula.matches(wanted,item);
        ResourceTags.Scope tagScope=tagField(field);
        if(tagScope!=null){
            boolean assigned=ResourceTags.has(tagTarget(item,tagScope),wanted);
            return op.equals("eq")==assigned;
        }
        switch(field){
            case "userPreference":
                Object rank=WorkItemQuery.raw(item.card,"userPreference");
                value=rank==null?"":rank.toString();
                if(presenceOperator(op)){
                    double preference=number(value);
                    return op.equals("present")== (Double.isFinite(preference)&&preference>0);
                }
                break;
            case "column":value=item.column.optString("name");break;
            case "previousColumn":value=before==null?"":before.column.optString("name");break;
            case "ageHours":value=Double.toString(Math.max(0,now-item.card.optLong("createdAt",now))/3600000d);break;
            case "columnAgeHours":value=Double.toString(Math.max(0,now-item.card.optLong("columnEnteredAt",now))/3600000d);break;
            case "recurring":value=Boolean.toString(RecurringWorkItems.read(item.card)!=null);break;
            case "overdue":value=Boolean.toString(overdue(item.card.optString("due"),now));break;
            case "tasksComplete":JSONArray tasks=item.card.optJSONArray("tasks");boolean all=tasks!=null&&tasks.length()>0;if(tasks!=null)for(int t=0;t<tasks.length();t++)all&=tasks.getJSONObject(t).optBoolean("done");value=Boolean.toString(all);break;
            default:value=item.card.optString(field);
        }
        if(numeric(field)){double actual=number(value),expected=number(wanted);if(!Double.isFinite(actual))return false;switch(op){case "gte":return actual>=expected;case "lte":return actual<=expected;case "ne":return actual!=expected;default:return actual==expected;}}
        if(op.equals("contains"))return value.toLowerCase(Locale.ROOT).contains(wanted.toLowerCase(Locale.ROOT));boolean equal=value.equalsIgnoreCase(wanted);return op.equals("ne")?!equal:equal;
    }
    private static boolean overdue(String due,long now){try{return java.time.LocalDate.parse(due).isBefore(java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneId.systemDefault()).toLocalDate());}catch(Exception e){return false;}}
    private static boolean moveToColumn(Item item,String name,long now)throws JSONException{
        JSONArray columns=item.board.getJSONArray("columns");
        JSONObject destination=null;
        for(int i=0;i<columns.length();i++){
            JSONObject column=columns.getJSONObject(i);
            if(!name.equalsIgnoreCase(column.optString("name")))continue;
            if(destination!=null)return false;
            destination=column;
        }
        return transfer(item,destination,now);
    }

    private static boolean moveRelative(Item item,int offset,long now)throws JSONException{
        JSONArray columns=item.board.getJSONArray("columns");
        for(int i=0;i<columns.length();i++){
            if(columns.getJSONObject(i)==item.column)return transfer(item,columns.optJSONObject(i+offset),now);
        }
        return false;
    }

    private static boolean transfer(Item item,JSONObject destination,long now)throws JSONException{
        if(destination==null||!CardMoves.transfer(item.column,destination,item.card,()->true))return false;
        item.column=destination;
        item.card.put("columnEnteredAt",now);
        return true;
    }

    private static void act(JSONObject card,JSONObject action,String rule,long now,String device)throws JSONException{
        String type=action.getString("type"),value=action.optString("value");
        switch(type){
            case "resetColumnAge":card.put("columnEnteredAt",now);break;
            case "setColumnAgeHours":card.put("columnEnteredAt",now-(long)(number(value)*3600000d));break;
            case "resetItemAge":card.put("createdAt",now);break;
            case "setItemAgeHours":card.put("createdAt",now-(long)(number(value)*3600000d));break;
            case "clearDue":card.remove("due");break;
            case "color":card.put("automationColor",value);break;
            case "clearColor":card.remove("automationColor");break;
            case "completeTasks":case "reopenTasks":JSONArray tasks=card.optJSONArray("tasks");if(tasks!=null)for(int t=0;t<tasks.length();t++)tasks.getJSONObject(t).put("done",type.equals("completeTasks"));break;
            case "reminder":JSONArray reminders=card.optJSONArray("reminders");if(reminders==null){reminders=new JSONArray();card.put("reminders",reminders);}reminders.put(new JSONObject().put("id",UUID.randomUUID().toString()).put("kind","scheduled").put("at",now+(long)(number(value)*60000)).put("originDeviceId",device).put("automationId",rule));break;
            case "label":String labels=card.optString("labels"),label=value.trim();boolean exists=false;for(String old:labels.split(","))exists|=old.trim().equalsIgnoreCase(label);if(!exists)card.put("labels",labels.trim().isEmpty()?label:labels+", "+label);break;
            default:card.put(type,value);
        }
    }
    /** Adopt evaluated fields after the atomic write, preserving live card/task references. */
    static void adopt(JSONObject live,JSONObject saved)throws JSONException{
        Map<String,Item> byKey=new HashMap<>();for(Item item:items(saved))byKey.put(item.key(),item);
        String[] fields={"createdAt","columnEnteredAt","automationColor","priority","points","difficulty","labels","reminders","title","description","due","iteration",ResourceTags.TAGS};
        Map<String,JSONObject> liveCards=new HashMap<>();
        for(Item item:items(live)){liveCards.put(item.key(),item.card);Item result=byKey.get(item.key());if(result==null)continue;for(String field:fields)if(result.card.has(field))item.card.put(field,result.card.get(field));else item.card.remove(field);
            JSONArray tasks=item.card.optJSONArray("tasks"),savedTasks=result.card.optJSONArray("tasks");if(tasks!=null&&savedTasks!=null)for(int i=0;i<tasks.length()&&i<savedTasks.length();i++)tasks.getJSONObject(i).put("done",savedTasks.getJSONObject(i).optBoolean("done"));
        }
        // Match saved column membership and order while keeping live card and array references.
        JSONArray liveBoards=live.optJSONArray("boards"),savedBoards=saved.optJSONArray("boards");
        if(liveBoards!=null&&savedBoards!=null)for(int b=0;b<liveBoards.length();b++){
            JSONObject board=liveBoards.getJSONObject(b);
            JSONObject savedBoard = savedBoards.getJSONObject(b);
            board.put(ResourceTags.TAGS,savedBoard.opt(ResourceTags.TAGS));
            if (WorkItemArchive.cards(savedBoard).length() > WorkItemArchive.cards(board).length()) {
                board.put("templateData", savedBoard.getJSONObject("templateData"));
                board.put("vscodeArchivedNative", savedBoard.getJSONObject("vscodeArchivedNative"));
            }
            JSONArray liveColumns=board.getJSONArray("columns"),savedColumns=savedBoard.getJSONArray("columns");
            for(int c=0;c<liveColumns.length();c++){
                liveColumns.getJSONObject(c).put(ResourceTags.TAGS,savedColumns.getJSONObject(c).opt(ResourceTags.TAGS));
                JSONArray liveColumn=liveColumns.getJSONObject(c).getJSONArray("cards");
                JSONArray savedColumn=savedColumns.getJSONObject(c).getJSONArray("cards");
                for(int i=0;i<savedColumn.length();i++){
                    String key=board.optString("id")+"/"+savedColumn.getJSONObject(i).optString("id");
                    JSONObject card=liveCards.get(key);
                    if(liveColumn.optJSONObject(i)!=card)liveColumn.put(i,card);
                }
                for(int i=liveColumn.length()-1;i>=savedColumn.length();i--)liveColumn.remove(i);
            }
        }
        if(saved.has(ResourceTags.DEFINITIONS))live.put(ResourceTags.DEFINITIONS,saved.get(ResourceTags.DEFINITIONS));
        if(saved.has("automationState"))live.put("automationState",saved.get("automationState"));
        if(saved.has("automations"))live.put("automations",saved.get("automations"));
    }
}
