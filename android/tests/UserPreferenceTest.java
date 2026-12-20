package com.battlemanson.codekanban;
import org.json.*;
import java.nio.file.*;
import java.util.*;
public final class UserPreferenceTest {
    static void check(boolean valid,String message){if(!valid)throw new AssertionError(message);}
    static List<UserPreference.Item> fixture(JSONArray items)throws Exception{List<UserPreference.Item> result=new ArrayList<>();for(int i=0;i<items.length();i++){JSONObject item=items.getJSONObject(i);result.add(new UserPreference.Item(item.getString("boardId"),item.getString("listId"),item.getString("cardId"),item.getString("title"),item.getString("column"),item.getLong("rank")));}return result;}
    static List<UserPreference.Item> items(String... ids)throws Exception{List<UserPreference.Item> result=new ArrayList<>();for(String id:ids)result.add(new UserPreference.Item("board","column",id,id,"To Do",0));return result;}
    static UserPreference.Result finish(UserPreference.Session session,List<String> order)throws Exception{return finish(session,order,null);}
    static UserPreference.Result finish(UserPreference.Session session,List<String> order,JSONArray pairs)throws Exception{int limit=0;UserPreference.Result result;while(!(result=session.next()).complete()){check(limit++<1000,"Comparison did not terminate");if(pairs!=null)pairs.put(new JSONArray().put(result.a.id).put(result.b.id));session.choose(order.indexOf(result.a.id)<order.indexOf(result.b.id));}return result;}
    static JSONObject board()throws Exception{return new JSONObject().put("id","board").put("columns",new JSONArray().put(new JSONObject().put("id","column").put("name","To Do").put("cards",new JSONArray().put(new JSONObject().put("id","A").put("title","A").put("userPreference",4)).put(new JSONObject().put("id","B").put("title","B").put("userPreference",1)))).put(new JSONObject().put("id","other").put("name","Done").put("cards",new JSONArray().put(new JSONObject().put("id","C").put("title","C").put("userPreference",9)))));}
    static void flexibleMerges() throws Exception {
        UserPreference.Session session=UserPreference.Session.mergeSession("board","",items("A","B","C","D"));
        PreferenceMerge.Step first=session.next().step;
        check(first.merged().isEmpty(),"Each merge starts with an empty output");
        session.pick(first.left().get(0).token);
        check(!session.next().step.key().equals(first.key()),"A single remaining item advances directly to the next merge");
        session=UserPreference.Session.read(session.json());
        session.pick(session.next().step.left().get(0).token);

        PreferenceMerge.Step finalMerge=session.next().step;
        check(finalMerge.left().size()==2&&finalMerge.right().size()==2,"Final merge has two full sublists");
        session.pick(finalMerge.left().get(1).token);
        check(session.next().step.merged().get(0).id.equals("B"),"Any item can be picked before the head");
        session.pick(session.next().step.left().get(0).token);
        check(session.next().step.confirmRemaining(),"Two remaining items still require confirmation");
        session=UserPreference.Session.read(session.json());
        check(session.next().step.confirmRemaining(),"A pending confirmation survives resume");
        session.pick(PreferenceMerge.MANUAL);
        PreferenceMerge.Step manual=session.next().step;
        check(!manual.confirmRemaining()&&manual.right().size()==2,"Manual choice keeps the remaining entries selectable");
        session.pick(manual.right().get(1).token);
        session=UserPreference.Session.read(session.json());
        check(session.next().complete(),"A single remaining item advances directly to final review after resume");
        check(new ArrayList<>(session.next().ranks.keySet()).equals(Arrays.asList("B","A","D","C")),
                "Explicit choices determine the written order");
        session.back();
        check(!session.next().complete()&&session.next().step.right().size()==2,"Back undoes the last explicit placement");

        UserPreference.Session append=UserPreference.Session.read(session.json());
        append.back();
        append.pick(PreferenceMerge.KEEP);
        check(new ArrayList<>(append.next().ranks.keySet()).equals(Arrays.asList("B","A","C","D")),
                "Keep appends the remaining list as shown");
    }

    public static void main(String[] args)throws Exception{
        flexibleMerges();
        JSONArray cases=new JSONObject(Files.readString(Path.of("android/tests/preference-parity.json"))).getJSONArray("cases");for(int i=0;i<cases.length();i++){JSONObject test=cases.getJSONObject(i);UserPreference.Session session=new UserPreference.Session("board","column",fixture(test.getJSONArray("items")));JSONArray added=test.getJSONArray("additions");for(int j=0;j<added.length();j++)session.additions.add(fixture(added.getJSONArray(j)));List<String> order=new ArrayList<>();JSONArray preferred=test.getJSONArray("order");for(int j=0;j<preferred.length();j++)order.add(preferred.getString(j));JSONArray pairs=new JSONArray();JSONObject ranks=new JSONObject(finish(session,order,pairs).ranks);check(pairs.toString().equals(test.getJSONArray("pairs").toString()),test.getString("name")+": comparison pairs differ from VS Code");check(CloudRecords.canonical(ranks).equals(CloudRecords.canonical(test.getJSONObject("expected"))),test.getString("name")+" expected "+test.getJSONObject("expected")+" got "+ranks);}
        UserPreference.Session session=new UserPreference.Session("board","",items("A","B","C","D"));UserPreference.Result first=session.next();String a=first.a.id,b=first.b.id;session.choose(true);UserPreference.Result interrupted=session.next();String nextA=interrupted.a.id,nextB=interrupted.b.id;
        session=UserPreference.Session.read(session.json());check(session.next().a.id.equals(nextA)&&session.next().b.id.equals(nextB),"Serialized sessions must resume the same pending pair");session.back();check(session.next().a.id.equals(a)&&session.next().b.id.equals(b),"Back must restore the first pair");session.choose(true);
        session.reconcile(items("NEW","A","B","C","D"));check(session.next().a.id.equals(nextA)&&session.next().b.id.equals(nextB),"New items must not disrupt an interrupted comparison");session.choose(true);session=UserPreference.Session.read(session.json());List<UserPreference.Item> updated=items("NEWER","NEW","A","B","C","D");updated.set(2,new UserPreference.Item("board","moved","A","A","Doing",0));session.reconcile(updated);UserPreference.Result result=finish(session,Arrays.asList("NEWER","NEW","D","C","B","A"));check(result.ranks.size()==6,"All batches must be included on resume");boolean moved=false;for(UserPreference.Item item:session.initial)if(item.id.equals("A"))moved=item.columnId.equals("moved");check(moved,"Moving a work item must preserve its comparison identity");session.back();check(!session.next().complete(),"Back must undo the final choice from review");
        UserPreference.Session removal=new UserPreference.Session("board","",new ArrayList<>(Arrays.asList(new UserPreference.Item("board","column","A","A","To Do",1),new UserPreference.Item("board","column","B","B","To Do",2),new UserPreference.Item("board","column","C","C","To Do",3))));removal.reconcile(items("B","C"));check(removal.next().ranks.get("B")==1&&removal.next().ranks.get("C")==2,"Removed ranked items must close their rank gap");
        UserPreference.Session replaced=new UserPreference.Session("board","",items("A","B","C"));replaced.choose(true);String originalToken=replaced.initial.get(0).token;replaced.reconcile(items("B","C"));replaced.reconcile(items("B","C","A"));check(!replaced.additions.get(0).get(0).token.equals(originalToken),"Re-added IDs must not inherit decisions for a removed item");
        JSONObject board=board();Map<String,Long> cleared=new LinkedHashMap<>();cleared.put("A",0L);cleared.put("B",0L);UserPreference.apply(board,"column",cleared);check(WorkItemRelations.find(board,"A").card.getLong("userPreference")==0&&WorkItemRelations.find(board,"C").card.getLong("userPreference")==9,"Column clearing must not affect other columns");String before=board.toString();try{UserPreference.apply(board,"column",Collections.singletonMap("A",1L));throw new AssertionError("Partial ranking accepted");}catch(JSONException expected){}check(board.toString().equals(before),"Changed scope must fail before modifying records");
        Map<String,String> remote=CloudRecords.encode(new JSONObject().put("boards",new JSONArray().put(board)));check(UserPreference.sameRemoteBoard(board,remote),"Metadata-only listener events must not block ranking saves");Map<String,String> changed=new TreeMap<>(remote);String cardKey=CloudRecords.id("item","board","A");JSONObject changedCard=new JSONObject(changed.get(cardKey));changedCard.getJSONObject("data").put("title","Remote change");changed.put(cardKey,CloudRecords.canonical(changedCard));check(!UserPreference.sameRemoteBoard(board,changed),"Real incoming changes must block overwriting a ranked snapshot");
        JSONObject shared=BoardTemplate.copy(board).put("_shared",new JSONObject().put("id","cloud-board").put("ownerId","owner").put("parentId","").put("role","write"));shared.put("id","shared:cloud-board");Map<String,String> sharedRecords=BoardPermissions.records(shared);shared.getJSONArray("columns").getJSONObject(0).put("collapsed",true);shared.put("boardButtonsCollapsed",true);check(UserPreference.sameRemoteBoard(shared,sharedRecords),"Local shared-board collapse state must not look like an incoming content edit");
        JSONObject invalid=board();invalid.getJSONArray("columns").getJSONObject(0).getJSONArray("cards").getJSONObject(0).put("userPreference",1.5);invalid.getJSONArray("columns").getJSONObject(0).getJSONArray("cards").getJSONObject(1).put("userPreference","2");for(UserPreference.Item item:UserPreference.items(invalid,"column"))check(item.rank==0,"Non-integer and string ranks must be unranked, matching Number.isSafeInteger");
        Path directory=Files.createTempDirectory("kanban-preference-tests-");Path saved=directory.resolve("progress.json");try{PreferenceProgress progress=new PreferenceProgress(saved.toFile());UserPreference.Session paused=new UserPreference.Session("board","",items("A","B","C"));paused.choose(true);progress.save(paused,true);Path obstruction=directory.resolve("progress.json.tmp");Files.createDirectory(obstruction);try{paused.choose(true);try{progress.save(paused,true);throw new AssertionError("Failed write accepted");}catch(java.io.IOException expected){}check(new PreferenceProgress(saved.toFile()).active().decisions.size()==1,"Failed progress writes must retain the last durable state");}finally{Files.delete(obstruction);}paused=progress.load("board","");PreferenceProgress reopened=new PreferenceProgress(saved.toFile());check(reopened.active().decisions.size()==1,"Choices must survive closing and reopening storage");reopened.pause();check(new PreferenceProgress(saved.toFile()).active()==null&&reopened.load("board","").decisions.size()==1,"Pause must retain choices without automatic reopening");paused.back();reopened.save(paused,true);check(new PreferenceProgress(saved.toFile()).active().decisions.isEmpty(),"Back must persist");reopened.discard("board","");check(reopened.active()==null&&reopened.load("board","")==null,"Discard must delete scoped progress");}finally{Files.deleteIfExists(saved);Files.deleteIfExists(directory.resolve("progress.json.tmp"));Files.delete(directory);}
        System.out.println(cases.length()+" VS Code ranking fixtures, Back/review, changed-item resume, scoped clears and durable pause/discard tests passed.");
    }
}
