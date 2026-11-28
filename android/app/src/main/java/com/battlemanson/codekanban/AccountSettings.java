package com.battlemanson.codekanban;

import com.google.firebase.auth.*;
import com.google.firebase.firestore.*;
import org.json.*;
import java.util.*;

/** Sync portable account preferences; filesystem grants and alarm subscriptions stay on-device. */
final class AccountSettings {
    interface Host {JSONObject accountSettings();boolean applyAccountSettings(JSONObject settings);void settingsError(String message);}
    private final Host host;private final FirebaseAuth auth=ViewAs.auth();private final FirebaseFirestore db=ViewAs.db();
    private ListenerRegistration listener;private FirebaseAuth.AuthStateListener authListener;private String uid="",last="";private JSONObject pending;private boolean ready,attached;private int operations;
    AccountSettings(Host host){this.host=host;}
    void attach(){if(authListener!=null)return;attached=true;authListener=a->{if(!attached)return;stop();if(ViewAs.guest())return;FirebaseUser user=a.getCurrentUser();if(user==null)return;if(!ViewAs.active())ViewAs.register();uid=ViewAs.uid(user);final String account=uid;listener=db.collection("users").document(uid).collection("settings").document("app").addSnapshotListener(MetadataChanges.INCLUDE,(doc,error)->{if(!uid.equals(account))return;if(error!=null){host.settingsError(error.getMessage());return;}if(doc==null||doc.getMetadata().isFromCache()||doc.getMetadata().hasPendingWrites())return;ready=true;try{if(doc.exists()){String json=doc.getString("json");if(!json.equals(last)){pending=new JSONObject(json);apply();}}else localSaved();}catch(Exception e){host.settingsError(e.getMessage());}});};auth.addAuthStateListener(authListener);}
    void detach(){attached=false;if(authListener!=null)auth.removeAuthStateListener(authListener);authListener=null;stop();}
    private void stop(){if(listener!=null)listener.remove();listener=null;uid="";last="";pending=null;ready=false;operations=0;}
    void apply(){if(pending!=null&&host.applyAccountSettings(pending)){last=pending.toString();pending=null;}}
    boolean pending(){return operations>0||!ViewAs.guest()&&auth.getCurrentUser()!=null&&!ready;}
    void localSaved(){if(!ready||pending!=null||uid.isEmpty())return;String json=host.accountSettings().toString();if(json.equals(last))return;last=json;operations++;Map<String,Object> value=new HashMap<>();value.put("json",json);value.put("updatedAt",FieldValue.serverTimestamp());final String account=uid;db.collection("users").document(uid).collection("settings").document("app").set(value).addOnCompleteListener(task->{if(!account.equals(uid))return;operations=Math.max(0,operations-1);if(!task.isSuccessful()){last="";host.settingsError(task.getException()==null?"Settings sync failed":task.getException().getMessage());}});}
}
