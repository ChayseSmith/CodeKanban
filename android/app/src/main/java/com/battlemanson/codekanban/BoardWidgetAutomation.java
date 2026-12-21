package com.battlemanson.codekanban;

import android.content.Context;
import android.util.AtomicFile;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.Predicate;

/** Saves widget button presses when there is no live activity workspace. Called on the main thread. */
final class BoardWidgetAutomation {
    private BoardWidgetAutomation() {}

    static boolean run(Context context,BoardButtons.Event event)throws Exception {
        AtomicFile file=new AtomicFile(ViewAs.boardsFile(context));
        JSONObject before;
        try(FileInputStream in=file.openRead();ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            byte[] buffer=new byte[8192];
            int count;
            while((count=in.read(buffer))!=-1)bytes.write(buffer,0,count);
            before=new JSONObject(bytes.toString("UTF-8"));
        }
        if(!BoardButtons.exists(before,event))return false;
        CloudSharing sharing=CloudSharing.get(context);
        try{sharing.prepareWidgetSave();}
        catch(Exception unavailable){
            if(event.board.startsWith("shared:"))throw unavailable;
            android.util.Log.w("CodeKanbanWidget","Could not load cached shared boards",unavailable);
        }
        if(!sharing.writable(event.board))throw new JSONException("This board is read-only or unavailable.");
        JSONObject draft=BoardTemplate.copy(before);
        evaluate(context,sharing,draft,before,System.currentTimeMillis(),event,null);
        if(runs(draft)==runs(before))return false;
        sharing.checkWrites(before,draft);
        ReminderSubscriptions.prepare(context,draft,false);
        write(file,draft);
        BoardWidget.refresh(context,BoardWidget.array(draft,"boards"));
        ReminderScheduler.sync(context,draft);
        ReminderSubscriptions.discover(context,draft);
        CloudSync.get(context).widgetSaved(draft);
        sharing.localSaved(draft);
        MainActivity.queueWidgetBackup(context,draft);
        return true;
    }

    static boolean evaluate(Context context,CloudSharing sharing,JSONObject draft,JSONObject baseline,long now,
                            BoardButtons.Event button,AutomationEngine.Swipe swipe)throws JSONException {
        Predicate<String> canWrite=id->sharing==null||sharing.writable(id);
        boolean changed=AutomationEngine.run(draft,baseline,now,ReminderSubscriptions.device(context),
                button,swipe,canWrite,id->sharing==null||sharing.owner(id));
        return RecurringWorkItems.resetDue(draft,now,canWrite)||changed;
    }

    static long runs(JSONObject workspace){
        JSONArray rules=BoardWidget.array(workspace,"automations");
        long total=0;
        for(int i=0;i<rules.length();i++){
            JSONObject rule=rules.optJSONObject(i);
            if(rule!=null&&"buttonTap".equals(rule.optString("trigger")))total+=rule.optLong("runCount");
        }
        return total;
    }

    static void write(AtomicFile file,JSONObject data)throws Exception {
        FileOutputStream out=file.startWrite();
        try{
            out.write(data.toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
        }catch(Exception error){file.failWrite(out);throw error;}
    }
}
