package com.battlemanson.codekanban;

import android.content.Context;
import java.nio.file.*;
import com.google.firebase.auth.FirebaseUser;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

/** Device-local, account-scoped progress, written atomically after every choice and Back. */
final class PreferenceProgress {
    private final File file;
    PreferenceProgress(Context context){FirebaseUser user=ViewAs.auth().getCurrentUser();String account=ViewAs.guest()?ViewAs.scope():user==null?"local":ViewAs.uid(user);file=new File(context.getFilesDir(),"preference-progress-"+CloudRecords.id("account",account,"")+".json");}
    PreferenceProgress(File path){file=path;}
    private JSONObject read()throws Exception{try(InputStream in=new FileInputStream(file);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1)bytes.write(buffer,0,n);return new JSONObject(bytes.toString("UTF-8"));}catch(FileNotFoundException missing){if(file.exists())throw missing;return new JSONObject().put("sessions",new JSONObject());}}
    private void write(JSONObject value)throws Exception{File parent=file.getParentFile();if(parent!=null&&!parent.exists()&&!parent.mkdirs())throw new IOException("Could not create preference progress folder.");File temporary=new File(file.getPath()+".tmp");try(FileOutputStream out=new FileOutputStream(temporary)){out.write(value.toString().getBytes(StandardCharsets.UTF_8));out.getFD().sync();}Files.move(temporary.toPath(),file.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);}
    UserPreference.Session load(String boardId,String columnId)throws Exception{JSONObject saved=read().getJSONObject("sessions").optJSONObject(UserPreference.key(boardId,columnId));return saved==null?null:UserPreference.Session.read(saved);}
    UserPreference.Session active()throws Exception{JSONObject state=read();JSONObject saved=state.getJSONObject("sessions").optJSONObject(state.optString("active"));return saved==null?null:UserPreference.Session.read(saved);}
    void save(UserPreference.Session session,boolean active)throws Exception{JSONObject state=read();String key=UserPreference.key(session.boardId,session.columnId);state.getJSONObject("sessions").put(key,session.json());if(active)state.put("active",key);write(state);}
    void pause()throws Exception{JSONObject state=read();state.remove("active");write(state);}
    void discard(String boardId,String columnId)throws Exception{JSONObject state=read();String key=UserPreference.key(boardId,columnId);state.getJSONObject("sessions").remove(key);if(key.equals(state.optString("active")))state.remove("active");write(state);}
}
