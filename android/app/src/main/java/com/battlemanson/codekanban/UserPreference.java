package com.battlemanson.codekanban;

import org.json.*;
import java.util.*;

/** Replayable port of the VS Code userPreference.ts merge ranking and decision graph. */
final class UserPreference {
    static final long MAX_RANK=9_007_199_254_740_991L;
    static final class Item {
        String boardId,columnId,id,title,column,token;long rank;
        Item(String boardId,String columnId,String id,String title,String column,long rank)throws JSONException{this.boardId=boardId;this.columnId=columnId;this.id=id;this.title=title;this.column=column;this.rank=rank;token=new JSONArray().put(boardId).put(columnId).put(id).toString();}
        JSONObject json()throws JSONException{return new JSONObject().put("boardId",boardId).put("columnId",columnId).put("id",id).put("title",title).put("column",column).put("rank",rank).put("token",token);}
        static Item read(JSONObject value)throws JSONException{Item item=new Item(value.getString("boardId"),value.getString("columnId"),value.getString("id"),value.getString("title"),value.getString("column"),value.getLong("rank"));item.token=value.getString("token");return item;}
    }
    static final class Decision {final String a,b,winner;Decision(String a,String b,String winner){this.a=a;this.b=b;this.winner=winner;}JSONObject json()throws JSONException{return new JSONObject().put("a",a).put("b",b).put("winner",winner);}}
    record Pick(String key,String token) {}
    static final class Result {Item a,b;PreferenceMerge.Step step;final LinkedHashMap<String,Long> ranks=new LinkedHashMap<>();boolean complete(){return a==null&&step==null;}}
    private static final class Choice extends RuntimeException {final Item a,b;Choice(Item a,Item b){this.a=a;this.b=b;}}
    static final class Session {
        final String boardId,columnId;List<Item> initial;final List<List<Item>> additions=new ArrayList<>();final List<Decision> decisions=new ArrayList<>();private final Map<String,List<Integer>> decisionIndex=new HashMap<>();private final Map<String,List<String>> graph=new HashMap<>();
        final List<Pick> picks=new ArrayList<>();
        boolean flexible;
        Session(String boardId,String columnId,List<Item> items){this.boardId=boardId;this.columnId=columnId;initial=items;}
        static Session mergeSession(String boardId,String columnId,List<Item> items){
            Session session=new Session(boardId,columnId,items);session.flexible=true;return session;
        }
        boolean hasChoices(){return flexible?!picks.isEmpty():!decisions.isEmpty();}
        void pick(String token)throws JSONException{
            PreferenceMerge.Step step=next().step;
            if(step==null)throw new JSONException("No merge is pending.");
            boolean valid=step.confirmRemaining()?PreferenceMerge.KEEP.equals(token)||PreferenceMerge.MANUAL.equals(token):
                    java.util.stream.Stream.concat(step.left().stream(),step.right().stream()).anyMatch(item->item.token.equals(token));
            if(!valid)throw new JSONException("That choice is no longer available.");
            picks.add(new Pick(step.key(),token));
        }
        void reconcile(List<Item> current)throws JSONException{
            List<List<Item>> batches=new ArrayList<>();batches.add(initial);batches.addAll(additions);Map<String,Integer> oldCounts=new HashMap<>(),newCounts=new HashMap<>();Set<String> usedTokens=new HashSet<>();
            for(List<Item> batch:batches)for(Item item:batch){oldCounts.merge(item.id,1,Integer::sum);usedTokens.add(item.token);}for(Item item:current)newCounts.merge(item.id,1,Integer::sum);for(Decision decision:decisions){usedTokens.add(decision.a);usedTokens.add(decision.b);}for(Pick pick:picks)usedTokens.add(pick.token());
            List<Item> unused=new ArrayList<>(current);List<List<Item>> mapped=new ArrayList<>();Set<Long> removedRanks=new HashSet<>();
            for(int group=0;group<batches.size();group++){List<Item> next=new ArrayList<>();for(Item old:batches.get(group)){Item found=null;for(Item item:unused)if(item.token.equals(old.token)){found=item;break;}if(found==null&&oldCounts.get(old.id)==1&&newCounts.getOrDefault(old.id,0)==1)for(Item item:unused)if(item.id.equals(old.id)){found=item;break;}if(found==null){if(group==0&&old.rank>0)removedRanks.add(old.rank);continue;}unused.remove(found);found.rank=old.rank;found.token=old.token;next.add(found);}mapped.add(next);}
            initial=mapped.get(0);Set<Long> remaining=new HashSet<>();for(Item item:initial)remaining.add(item.rank);removedRanks.removeAll(remaining);for(Item item:initial)if(item.rank>0){long gaps=0;for(long rank:removedRanks)if(rank<item.rank)gaps++;item.rank=Math.max(1,item.rank-gaps);}
            additions.clear();additions.addAll(mapped.subList(1,mapped.size()));if(!unused.isEmpty()){for(Item item:unused){item.rank=0;while(usedTokens.contains(item.token))item.token+="#";usedTokens.add(item.token);}additions.add(unused);}
        }
        private boolean reaches(String start,String target){Deque<String> pending=new ArrayDeque<>();Set<String> seen=new HashSet<>();pending.push(start);while(!pending.isEmpty()){String token=pending.pop();if(token.equals(target))return true;if(!seen.add(token))continue;for(String next:graph.getOrDefault(token,Collections.emptyList()))pending.push(next);}return false;}
        private static String pairKey(String a,String b){return a.compareTo(b)<0?a.length()+":"+a+b:b.length()+":"+b+a;}
        private Item compare(Item a,Item b,Set<Integer> used){for(int i:decisionIndex.getOrDefault(pairKey(a.token,b.token),Collections.emptyList())){Decision decision=decisions.get(i);if(!used.contains(i)){used.add(i);return decision.winner.equals(a.token)?a:b;}}boolean ab=reaches(a.token,b.token),ba=reaches(b.token,a.token);if(ab!=ba)return ab?a:b;throw new Choice(a,b);}
        private List<Item> merge(List<Item> left,List<Item> right,Set<Integer> used){List<Item> result=new ArrayList<>();int a=0,b=0;while(a<left.size()&&b<right.size()){if(compare(left.get(a),right.get(b),used)==left.get(a))result.add(left.get(a++));else result.add(right.get(b++));}result.addAll(left.subList(a,left.size()));result.addAll(right.subList(b,right.size()));return result;}
        private List<Item> sort(List<Item> items,Set<Integer> used){List<List<Item>> runs=new ArrayList<>();for(Item item:items)runs.add(new ArrayList<>(Collections.singletonList(item)));while(runs.size()>1){List<List<Item>> next=new ArrayList<>();for(int i=0;i<runs.size();i+=2)next.add(i+1<runs.size()?merge(runs.get(i),runs.get(i+1),used):runs.get(i));runs=next;}return runs.isEmpty()?new ArrayList<>():runs.get(0);}
        Result next()throws JSONException{if(flexible)return flexibleNext();decisionIndex.clear();graph.clear();for(int i=0;i<decisions.size();i++){Decision decision=decisions.get(i);decisionIndex.computeIfAbsent(pairKey(decision.a,decision.b),key->new ArrayList<>()).add(i);graph.computeIfAbsent(decision.winner,key->new ArrayList<>()).add(decision.a.equals(decision.winner)?decision.b:decision.a);}Result result=new Result();try{Set<Integer> used=new HashSet<>();List<Item> ranked=new ArrayList<>(),unranked=new ArrayList<>(),groups=new ArrayList<>();for(Item item:initial)(item.rank>0?ranked:unranked).add(item);ranked.sort(Comparator.comparingLong(item->item.rank));for(int i=0;i<ranked.size();){int end=i+1;while(end<ranked.size()&&ranked.get(end).rank==ranked.get(i).rank)end++;groups.addAll(sort(ranked.subList(i,end),used));i=end;}List<Item> newItems=sort(unranked,used);List<Item> ordered=merge(groups,newItems,used);for(List<Item> batch:additions)ordered=merge(ordered,sort(batch,used),used);long rank=ranked.isEmpty()?1:ranked.get(0).rank;for(Item item:ordered){rank=Math.max(rank,item.rank);if(rank>MAX_RANK)throw new JSONException("Preference ranks are too large. Clear user preference and try again.");result.ranks.put(item.id,rank++);}}catch(Choice choice){result.a=choice.a;result.b=choice.b;}return result;}
        private Result flexibleNext()throws JSONException{
            Result result=new Result();
            PreferenceMerge merge=new PreferenceMerge(this);
            List<Item> ranked=new ArrayList<>(),unranked=new ArrayList<>(),existing=new ArrayList<>();
            for(Item item:initial)(item.rank>0?ranked:unranked).add(item);
            ranked.sort(Comparator.comparingLong(item->item.rank));
            try{
                for(int i=0;i<ranked.size();){
                    int end=i+1;
                    while(end<ranked.size()&&ranked.get(end).rank==ranked.get(i).rank)end++;
                    existing.addAll(merge.sort(ranked.subList(i,end),"rank/"+i));
                    i=end;
                }
                List<Item> ordered=merge.merge(existing,merge.sort(unranked,"unranked"),"initial");
                for(int i=0;i<additions.size();i++){
                    String batch="addition/"+i;
                    ordered=merge.merge(ordered,merge.sort(additions.get(i),batch),batch);
                }
                long rank=ranked.isEmpty()?1:ranked.get(0).rank;
                for(Item item:ordered){
                    rank=Math.max(rank,item.rank);
                    if(rank>MAX_RANK)throw new JSONException("Preference ranks are too large. Clear user preference and try again.");
                    result.ranks.put(item.id,rank++);
                }
            }catch(PreferenceMerge.Pending pending){result.step=pending.step;}
            return result;
        }
        void choose(boolean first)throws JSONException{Result pair=next();if(pair.complete())throw new JSONException("No comparison is pending.");decisions.add(new Decision(pair.a.token,pair.b.token,first?pair.a.token:pair.b.token));}
        void back(){
            if(flexible){if(!picks.isEmpty())picks.remove(picks.size()-1);}
            else if(!decisions.isEmpty())decisions.remove(decisions.size()-1);
        }
        JSONObject json()throws JSONException{JSONArray start=new JSONArray(),added=new JSONArray(),answers=new JSONArray();for(Item item:initial)start.put(item.json());for(List<Item> batch:additions){JSONArray items=new JSONArray();for(Item item:batch)items.put(item.json());added.put(items);}for(Decision decision:decisions)answers.put(decision.json());if(flexible)for(Pick pick:picks)answers.put(new JSONObject().put("key",pick.key()).put("token",pick.token()));return new JSONObject().put("version",flexible?2:1).put("boardId",boardId).put("columnId",columnId).put("initial",start).put("additions",added).put("decisions",answers);}
        static Session read(JSONObject saved)throws JSONException{int version=saved.getInt("version");if(version!=1&&version!=2)throw new JSONException("Unsupported preference session.");Session session=new Session(saved.getString("boardId"),saved.getString("columnId"),readItems(saved.getJSONArray("initial")));session.flexible=version==2;JSONArray added=saved.getJSONArray("additions"),answers=saved.getJSONArray("decisions");for(int i=0;i<added.length();i++)session.additions.add(readItems(added.getJSONArray(i)));for(int i=0;i<answers.length();i++){JSONObject answer=answers.getJSONObject(i);if(session.flexible){session.picks.add(new Pick(answer.getString("key"),answer.getString("token")));continue;}String a=answer.getString("a"),b=answer.getString("b"),winner=answer.getString("winner");if(!winner.equals(a)&&!winner.equals(b))throw new JSONException("Invalid saved preference decision.");session.decisions.add(new Decision(a,b,winner));}return session;}
        private static List<Item> readItems(JSONArray saved)throws JSONException{List<Item> result=new ArrayList<>();for(int i=0;i<saved.length();i++)result.add(Item.read(saved.getJSONObject(i)));return result;}
    }
    static List<Item> items(JSONObject board,String columnId)throws JSONException{List<Item> items=new ArrayList<>();Set<String> ids=new HashSet<>();JSONArray columns=board.getJSONArray("columns");boolean exists=columnId.isEmpty();for(int i=0;i<columns.length();i++){JSONObject column=columns.getJSONObject(i);if(!columnId.isEmpty()&&!columnId.equals(column.optString("id")))continue;exists=true;JSONArray cards=column.getJSONArray("cards");for(int j=0;j<cards.length();j++){JSONObject card=cards.getJSONObject(j);String id=card.getString("id");if(!ids.add(id))throw new JSONException("Duplicate work item IDs in preference scope.");Object value=WorkItemQuery.raw(card,"userPreference");double rank;try{rank=value instanceof Number?((Number)value).doubleValue():0;}catch(Exception e){rank=0;}long valid=Double.isFinite(rank)&&rank>0&&rank<=MAX_RANK&&rank==Math.floor(rank)?(long)rank:0;items.add(new Item(board.getString("id"),column.getString("id"),id,card.optString("title"),column.optString("name"),valid));}}if(!exists)throw new JSONException("Column no longer exists.");return items;}
    static boolean sameRemoteBoard(JSONObject board,Map<String,String> records)throws JSONException{JSONObject expected=board.has("_shared")?CloudRecords.decode(BoardPermissions.records(board)).getJSONObject(0):board;JSONArray latest=CloudRecords.decode(records);for(int i=0;i<latest.length();i++){JSONObject candidate=latest.getJSONObject(i);if(candidate.optString("id").equals(expected.optString("id")))return CloudRecords.canonical(candidate).equals(CloudRecords.canonical(expected));}return false;}
    static String key(String boardId,String columnId)throws JSONException{return new JSONArray().put(boardId).put(columnId).toString();}
    static void apply(JSONObject board,String columnId,Map<String,Long> ranks)throws JSONException{List<Item> items=items(board,columnId);Set<String> current=new HashSet<>();for(Item item:items)current.add(item.id);if(!current.equals(ranks.keySet()))throw new JSONException("Work items changed. Resume user preference to include the latest changes.");for(WorkItemRelations.Entry entry:WorkItemRelations.entries(board))if((columnId.isEmpty()||columnId.equals(entry.column.optString("id")))&&current.contains(entry.card.optString("id")))entry.card.put("userPreference",ranks.get(entry.card.optString("id")));}
}
