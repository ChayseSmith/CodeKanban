package com.battlemanson.codekanban;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import com.google.firebase.FirebaseApp;
import com.google.firebase.Timestamp;
import com.google.firebase.auth.*;
import com.google.firebase.firestore.*;
import java.util.*;
import java.util.function.Consumer;
import org.json.*;

/** Spark-compatible, device-scoped delegation. The ordinary Auth session stays signed in. */
final class ViewAs {
    private static FirebaseApp app;private static String target="",address="",sessionId="";private static boolean verified,active,starting;private static int generation;private static Runnable startTimeout;
    private static ListenerRegistration actorWatch;private static final Handler timer=new Handler(Looper.getMainLooper());
    private static Runnable expired;private static Consumer<String> revoked;private static JSONObject seed;
    static boolean active(){return active;}
    static FirebaseAuth auth(){return active?FirebaseAuth.getInstance(app):FirebaseAuth.getInstance();}
    static FirebaseFirestore db(){return active?FirebaseFirestore.getInstance(app):FirebaseFirestore.getInstance();}
    static String uid(FirebaseUser user){return active?target:user.getUid();}
    static String email(FirebaseUser user){return active?address:user.getEmail();}
    static boolean verified(FirebaseUser user){return active?verified:user.isEmailVerified();}
    static String email(){return address;}
    static String scope(){return active?"view-"+sessionId+"-":"";}
    static JSONObject seed()throws JSONException{return new JSONObject(seed.toString());}
    static void onRevoked(Consumer<String> listener){revoked=listener;}
    static void register(){FirebaseUser user=FirebaseAuth.getInstance().getCurrentUser();if(user==null||user.isAnonymous()||user.getEmail()==null)return;Map<String,Object> data=new HashMap<>();data.put("email",user.getEmail().toLowerCase(Locale.ROOT));data.put("emailVerified",user.isEmailVerified());data.put("updatedAt",FieldValue.serverTimestamp());FirebaseFirestore.getInstance().collection("userDirectory").document(user.getUid()).set(data);}
    static void begin(Context context,String email,Consumer<String> done){
        if(active||starting||app!=null){done.accept("A viewing session is already active or starting.");return;}FirebaseUser actor=FirebaseAuth.getInstance().getCurrentUser();if(actor==null){done.accept("Sign in first.");return;}starting=true;final int operation=++generation;startTimeout=()->{if(starting&&operation==generation)abort(done,"Opening the user timed out. Check your connection and try again.");};timer.postDelayed(startTimeout,60_000L);final String actorId=actor.getUid();String normalized=email.trim().toLowerCase(Locale.ROOT);
        FirebaseFirestore primary=FirebaseFirestore.getInstance();primary.collection("userDirectory").whereEqualTo("email",normalized).get(Source.SERVER).addOnCompleteListener(found->{if(operation!=generation)return;
            if(!found.isSuccessful()){abort(done,message(found.getException()));return;}if(found.getResult().size()!=1){abort(done,"The account was not found. The user must open this app version while signed in first, so their email and settings can be registered.");return;}
            DocumentSnapshot profile=found.getResult().getDocuments().get(0);target=profile.getId();address=profile.getString("email");verified=Boolean.TRUE.equals(profile.getBoolean("emailVerified"));
            app=FirebaseApp.initializeApp(context.getApplicationContext(),FirebaseApp.getInstance().getOptions(),"view-as-"+UUID.randomUUID());FirebaseFirestore remote=FirebaseFirestore.getInstance(app);remote.setFirestoreSettings(new FirebaseFirestoreSettings.Builder().setPersistenceEnabled(false).build());
            FirebaseAuth.getInstance(app).signInAnonymously().addOnCompleteListener(login->{if(operation!=generation)return;if(!login.isSuccessful()){abort(done,"Enable the Anonymous sign-in provider in Firebase Authentication. "+message(login.getException()));return;}sessionId=login.getResult().getUser().getUid();
                FirebaseUser current=FirebaseAuth.getInstance().getCurrentUser();if(current==null||!actorId.equals(current.getUid())){abort(done,"Your account changed. Try again.");return;}
                Map<String,Object> grant=new HashMap<>();grant.put("actorId",actorId);grant.put("targetId",target);grant.put("email",address);grant.put("emailVerified",verified);grant.put("createdAt",FieldValue.serverTimestamp());grant.put("expiresAt",new Timestamp(new Date(System.currentTimeMillis()+55*60_000L)));
                primary.collection("developerSessions").document(sessionId).set(grant).addOnCompleteListener(written->{if(operation!=generation)return;if(!written.isSuccessful()){abort(done,message(written.getException()));return;}
                    remote.collection("users").document(target).collection("records").get(Source.SERVER).addOnCompleteListener(records->{if(operation!=generation)return;if(!records.isSuccessful()){abort(done,message(records.getException()));return;}
                        remote.collection("users").document(target).collection("settings").document("app").get(Source.SERVER).addOnCompleteListener(settings->{if(operation!=generation)return;if(!settings.isSuccessful()){abort(done,message(settings.getException()));return;}
                            try{Map<String,String> values=new TreeMap<>();for(DocumentSnapshot record:records.getResult().getDocuments())values.put(record.getId(),record.getString("json"));seed=settings.getResult().exists()?new JSONObject(settings.getResult().getString("json")):new JSONObject();seed.put("boards",CloudRecords.decode(values));active=true;starting=false;if(startTimeout!=null)timer.removeCallbacks(startTimeout);startTimeout=null;
                                expired=()->{Consumer<String> listener=revoked;if(listener!=null)listener.accept("The viewing session ended. Start a new session to continue.");else end();};timer.postDelayed(expired,54*60_000L);
                                final boolean[] confirmed={false};actorWatch=primary.collection("developers").document(actorId).addSnapshotListener(MetadataChanges.INCLUDE,(doc,error)->{if(!active)return;FirebaseUser owner=FirebaseAuth.getInstance().getCurrentUser();if(error!=null||doc==null||owner==null||!actorId.equals(owner.getUid())){expired.run();return;}if(doc.getMetadata().isFromCache()){if(confirmed[0])expired.run();return;}if(!Boolean.TRUE.equals(doc.getBoolean("enabled"))){expired.run();return;}confirmed[0]=true;});done.accept(null);
                            }catch(Exception e){abort(done,message(e));}
                        });
                    });
                });
            });
        });
    }
    private static String message(Exception error){return error==null?"Request failed. Check your connection and deployed Firestore rules.":error.getMessage();}
    private static void abort(Consumer<String> done,String error){end();done.accept(error);}
    static void end(){generation++;starting=false;if(startTimeout!=null)timer.removeCallbacks(startTimeout);startTimeout=null;active=false;revoked=null;if(expired!=null)timer.removeCallbacks(expired);expired=null;if(actorWatch!=null)actorWatch.remove();actorWatch=null;
        if(!sessionId.isEmpty())FirebaseFirestore.getInstance().collection("developerSessions").document(sessionId).delete();
        if(app!=null){FirebaseAuth.getInstance(app).signOut();FirebaseFirestore.getInstance(app).terminate();app.delete();}app=null;target="";address="";sessionId="";seed=null;
    }
}
