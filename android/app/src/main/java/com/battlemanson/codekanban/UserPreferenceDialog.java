package com.battlemanson.codekanban;

import android.app.*;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.util.*;

/** Comparison, undo, pause/resume and final review; saved ranks go through the normal board save. */
final class UserPreferenceDialog {
    interface Host {JSONObject preferenceBoard(String id);boolean preferenceWritable(String id);boolean preferenceSave(UserPreference.Session session,String snapshot,Map<String,Long> ranks);}
    private final Activity activity;private final Host host;private PreferenceProgress progress;private UserPreference.Session session;private AlertDialog dialog,cancelDialog,remainderDialog;private String snapshot;private boolean autoResumeBlocked;
    UserPreferenceDialog(Activity activity,Host host){this.activity=activity;this.host=host;}
    void start(String boardId,String columnId){if(dialog!=null)return;autoResumeBlocked=false;try{if(!host.preferenceWritable(boardId))throw new JSONException("Write access is required to rank work items.");JSONObject board=host.preferenceBoard(boardId);if(board==null)throw new JSONException("Board no longer exists.");List<UserPreference.Item> items=UserPreference.items(board,columnId);if(items.isEmpty()){new PreferenceProgress(activity).pause();Toast.makeText(activity,"No active work items in this scope.",Toast.LENGTH_LONG).show();return;}progress=new PreferenceProgress(activity);session=progress.load(boardId,columnId);if(session==null)session=UserPreference.Session.mergeSession(boardId,columnId,items);else session.reconcile(items);snapshot=CloudRecords.canonical(board);progress.save(session,true);show();}catch(Exception error){failure(error);}}
    void resume(){if(autoResumeBlocked||dialog!=null||cancelDialog!=null||remainderDialog!=null||activity.isFinishing()||activity.isDestroyed())return;try{PreferenceProgress saved=new PreferenceProgress(activity);UserPreference.Session active=saved.active();if(active!=null&&host.preferenceBoard(active.boardId)!=null&&host.preferenceWritable(active.boardId))start(active.boardId,active.columnId);}catch(Exception error){failure(error);}}
    void suspend(){dismissRemainder();if(cancelDialog!=null){cancelDialog.setOnCancelListener(null);cancelDialog.dismiss();cancelDialog=null;}if(dialog!=null){dialog.setOnCancelListener(null);dialog.dismiss();dialog=null;}}
    private int dp(int n){return Math.round(n*activity.getResources().getDisplayMetrics().density);}
    private TextView text(String label,int size){TextView text=new TextView(activity);text.setText(label);text.setTextSize(size);text.setPadding(dp(8),dp(8),dp(8),dp(8));return text;}
    private void button(LinearLayout parent,String label,Runnable action){Button button=new Button(activity);button.setText(label);button.setAllCaps(false);button.setMinHeight(dp(48));button.setOnClickListener(v->action.run());parent.addView(button);}
    private void show()throws Exception{UserPreference.Result result=session.next();if(result.complete()&&!session.hasChoices()){save(result);return;}if(result.step!=null){showMerge(result.step);return;}LinearLayout form=new LinearLayout(activity);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(12),0,dp(12),dp(12));form.addView(text(result.complete()?"Review your ranking. Lower numbers mean higher preference.":"Which work item do you prefer?",18));form.addView(text((session.flexible?session.picks.size():session.decisions.size())+" choices saved on this phone",13));
        if(result.complete()){button(form,"Save ranking",()->perform(()->save(result)));JSONObject board=host.preferenceBoard(session.boardId);for(Map.Entry<String,Long> entry:result.ranks.entrySet()){WorkItemRelations.Entry item=board==null?null:WorkItemRelations.find(board,entry.getKey());form.addView(text(entry.getValue()+". "+(item==null?entry.getKey():item.card.optString("title")),16));}}
        else{choice(form,result.a,true);choice(form,result.b,false);}
        ScrollView scroll=new ScrollView(activity);scroll.addView(form);dialog=new AlertDialog.Builder(activity).setTitle("User preference").setView(scroll).setNegativeButton("Pause",(d,w)->perform(this::pause)).setNeutralButton("Cancel ranking",(d,w)->perform(this::confirmDiscard)).setPositiveButton("Back",null).create();dialog.setOnCancelListener(d->perform(this::pause));dialog.setOnDismissListener(d->{dialog=null;});dialog.setOnShowListener(d->setupBack());dialog.show();}

    private void showMerge(PreferenceMerge.Step step)throws JSONException{
        LinearLayout form=vertical();
        form.setPadding(dp(10),dp(4),dp(10),dp(8));
        form.addView(text("Tap any item below to add it next in preference order.",15));

        LinearLayout ordered=vertical();
        ordered.addView(text("Merged order · "+step.merged().size(),16));
        LinearLayout mergedItems=vertical();
        if(step.merged().isEmpty())mergedItems.addView(text("No items placed yet",14));
        for(int i=0;i<step.merged().size();i++)
            mergedItems.addView(text((i+1)+". "+itemTitle(step.merged().get(i)),15));
        ordered.addView(scroller(mergedItems),new LinearLayout.LayoutParams(-1,0,1));
        form.addView(ordered,new LinearLayout.LayoutParams(-1,0,1));

        LinearLayout forks=new LinearLayout(activity);
        Map<String,String> descriptions=new HashMap<>();
        JSONObject board=host.preferenceBoard(session.boardId);
        if(board!=null)for(WorkItemRelations.Entry entry:WorkItemRelations.entries(board))
            descriptions.put(entry.card.optString("id"),entry.card.optString("description"));
        addBranch(forks,"Left",step.left(),step.confirmRemaining(),descriptions);
        addBranch(forks,"Right",step.right(),step.confirmRemaining(),descriptions);
        form.addView(forks,new LinearLayout.LayoutParams(-1,0,1));
        if(step.confirmRemaining())button(form,"Review remaining order",()->confirmRemaining(step));

        dialog=new AlertDialog.Builder(activity).setTitle("User preference").setView(form)
                .setNegativeButton("Pause",(d,w)->perform(this::pause))
                .setNeutralButton("Cancel ranking",(d,w)->perform(this::confirmDiscard))
                .setPositiveButton("Back",null).create();
        dialog.setOnCancelListener(d->perform(this::pause));
        dialog.setOnDismissListener(d->dialog=null);
        dialog.setOnShowListener(d->{
            android.util.DisplayMetrics screen=activity.getResources().getDisplayMetrics();
            dialog.getWindow().setLayout(screen.widthPixels-dp(20),screen.heightPixels-dp(64));
            setupBack();
        });
        dialog.show();
        if(step.confirmRemaining())confirmRemaining(step);
    }

    private LinearLayout vertical(){
        LinearLayout layout=new LinearLayout(activity);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private ScrollView scroller(LinearLayout rows){
        ScrollView scroll=new ScrollView(activity);
        scroll.addView(rows);
        return scroll;
    }

    private void addBranch(LinearLayout forks,String label,List<UserPreference.Item> items,boolean waiting,Map<String,String> descriptions){
        LinearLayout branch=vertical();
        branch.setPadding(dp(3),0,dp(3),0);
        branch.addView(text(label+" · "+items.size(),16));
        LinearLayout rows=vertical();
        if(items.isEmpty())rows.addView(text("Complete",14));
        for(UserPreference.Item item:items){
            String description=itemTitle(item)+"\n"+item.column;
            if(waiting)rows.addView(text(description,15));
            else button(rows,description,()->perform(()->pick(item.token)));
            String details=descriptions.get(item.id);
            if(details!=null&&!details.isEmpty()){
                TextView preview=text(details,13);
                preview.setMaxLines(3);
                preview.setEllipsize(android.text.TextUtils.TruncateAt.END);
                rows.addView(preview);
            }
        }
        branch.addView(scroller(rows),new LinearLayout.LayoutParams(-1,0,1));
        forks.addView(branch,new LinearLayout.LayoutParams(0,-1,1));
    }

    private static String itemTitle(UserPreference.Item item){
        return item.title.isEmpty()?"(Untitled work item)":item.title;
    }

    private void confirmRemaining(PreferenceMerge.Step step){
        if(remainderDialog!=null)return;
        int count=step.left().size()+step.right().size();
        String side=step.left().isEmpty()?"right":"left";
        remainderDialog=new AlertDialog.Builder(activity).setTitle("Keep remaining order?")
                .setMessage("Append the "+count+" remaining "+(count==1?"item":"items")+" on the "+side+" in their current order?")
                .setPositiveButton("Keep order",null).setNegativeButton("Choose items",null)
                .setNeutralButton("Review lists",null).create();
        remainderDialog.setOnDismissListener(d->remainderDialog=null);
        remainderDialog.setOnShowListener(d->{
            remainderDialog.getButton(-1).setOnClickListener(v->perform(()->pick(PreferenceMerge.KEEP)));
            remainderDialog.getButton(-2).setOnClickListener(v->perform(()->pick(PreferenceMerge.MANUAL)));
        });
        remainderDialog.show();
    }

    private void pick(String token)throws Exception{
        update(()->session.pick(token));
    }

    private void setupBack(){
        Button back=dialog.getButton(-1);
        back.setEnabled(session.hasChoices());
        back.setContentDescription("Back: undo the previous preference choice");
        back.setOnClickListener(v->perform(()->update(session::back)));
    }

    private void update(Operation change)throws Exception{
        UserPreference.Session previous=UserPreference.Session.read(session.json());
        change.run();
        try{progress.save(session,true);}catch(Exception error){session=previous;throw error;}
        replace();
    }

    private void dismissRemainder(){
        if(remainderDialog!=null){
            remainderDialog.setOnDismissListener(null);
            remainderDialog.dismiss();
            remainderDialog=null;
        }
    }
    private void confirmDiscard()throws Exception{progress.pause();cancelDialog=new AlertDialog.Builder(activity).setTitle("Discard preference session?").setMessage("Saved preference ranks stay unchanged. All choices from this unfinished session will be discarded.").setNegativeButton("Keep paused",(x,y)->perform(this::pause)).setPositiveButton("Discard",(x,y)->perform(()->{progress.discard(session.boardId,session.columnId);session=null;dismiss();})).create();cancelDialog.setOnCancelListener(x->perform(this::pause));cancelDialog.setOnDismissListener(d->{cancelDialog=null;});cancelDialog.show();}

    private void choice(LinearLayout form,UserPreference.Item item,boolean first){String title=item.title.isEmpty()?"(Untitled work item)":item.title;button(form,title+"\n"+item.column,()->perform(()->{UserPreference.Session previous=UserPreference.Session.read(session.json());session.choose(first);try{progress.save(session,true);}catch(Exception error){session=previous;throw error;}replace();}));JSONObject board=host.preferenceBoard(session.boardId);try{WorkItemRelations.Entry live=board==null?null:WorkItemRelations.find(board,item.id);if(live!=null&&!live.card.optString("description").isEmpty()){TextView preview=text(live.card.optString("description"),14);preview.setMaxLines(4);preview.setEllipsize(android.text.TextUtils.TruncateAt.END);form.addView(preview);}}catch(JSONException ignored){}}
    private void replace()throws Exception{dismiss();show();}
    private void dismiss(){dismissRemainder();if(dialog!=null){dialog.setOnDismissListener(null);dialog.setOnCancelListener(null);dialog.dismiss();dialog=null;}}
    private void pause()throws Exception{progress.pause();dismiss();session=null;}
    private void save(UserPreference.Result result)throws Exception{if(!host.preferenceWritable(session.boardId))throw new JSONException("Write access is no longer available. Your choices are saved.");if(!host.preferenceSave(session,snapshot,result.ranks)){progress.pause();dismiss();session=null;return;}progress.discard(session.boardId,session.columnId);dismiss();session=null;Toast.makeText(activity,"User preference saved",Toast.LENGTH_SHORT).show();}
    private interface Operation {void run()throws Exception;}
    private void perform(Operation action){try{action.run();}catch(Exception error){failure(error);}}
    private void failure(Exception error){autoResumeBlocked=true;try{if(progress==null)progress=new PreferenceProgress(activity);progress.pause();}catch(Exception ignored){}dismiss();new AlertDialog.Builder(activity).setTitle("User preference").setMessage(error.getMessage()==null?"Could not save preference progress. Your board ranks have not been replaced.":error.getMessage()).setPositiveButton("Close",null).show();}
}
