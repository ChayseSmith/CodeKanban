package com.battlemanson.codekanban;

import android.content.Context;
import java.io.*;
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
    private static FirebaseApp app;private static String target="",address="",sessionId="";private static boolean verified,active,starting,guest,persistentWorkspace,uploadOnConnect;private static String workspace="";private static int generation;private static Runnable startTimeout;
    private static ListenerRegistration actorWatch;private static final Handler timer=new Handler(Looper.getMainLooper());
    private static Runnable expired;private static Consumer<String> revoked;private static JSONObject seed;
    static boolean active(){return active;}
    static boolean guest(){return active&&guest;}
    static boolean uploadOnConnect(){return uploadOnConnect;}
    static void linked(){uploadOnConnect=false;}
    static boolean managesAccount(){return active&&!guest&&app!=null&&FirebaseAuth.getInstance(app).getCurrentUser()!=null&&!FirebaseAuth.getInstance(app).getCurrentUser().isAnonymous();}
    static File boardsFile(Context context){return active?new File(persistentWorkspace?context.getFilesDir():context.getCacheDir(),scope()+"boards.json"):new File(context.getFilesDir(),"boards.json");}
    static void refreshIdentity(){if(managesAccount()){FirebaseUser user=FirebaseAuth.getInstance(app).getCurrentUser();verified=user.isEmailVerified();address=user.getEmail().toLowerCase(Locale.ROOT);}}
    static void signUpOrIn(String password,boolean create,Consumer<String> done){if(!guest()){done.accept("This is not an unsigned profile.");return;}final int operation=generation;FirebaseAuth secondary=FirebaseAuth.getInstance(app);
        com.google.android.gms.tasks.Task<AuthResult> task=create?secondary.createUserWithEmailAndPassword(address,password):secondary.signInWithEmailAndPassword(address,password);
        task.addOnCompleteListener(result->{if(operation!=generation)return;if(!result.isSuccessful()){done.accept(message(result.getException()));return;}FirebaseUser user=result.getResult().getUser();target=user.getUid();address=user.getEmail().toLowerCase(Locale.ROOT);verified=user.isEmailVerified();guest=false;uploadOnConnect=true;register();done.accept(null);});
    }
    static FirebaseAuth auth(){return active?FirebaseAuth.getInstance(app):FirebaseAuth.getInstance();}
    static FirebaseFirestore db(){return active?FirebaseFirestore.getInstance(app):FirebaseFirestore.getInstance();}
    static String uid(FirebaseUser user){return active?target:user.getUid();}
    static String email(FirebaseUser user){return active?address:user.getEmail();}
    static boolean verified(FirebaseUser user){return active?verified:user.isEmailVerified();}
    static String email(){return address;}
    static String scope(){return active?workspace:"";}
    static JSONObject seed()throws JSONException{return new JSONObject(seed.toString());}
    static void onRevoked(Consumer<String> listener){revoked=listener;}
    static void register(){FirebaseAuth current=managesAccount()?FirebaseAuth.getInstance(app):FirebaseAuth.getInstance();FirebaseUser user=current.getCurrentUser();if(user==null||user.isAnonymous()||user.getEmail()==null)return;Map<String,Object> data=new HashMap<>();data.put("email",user.getEmail().toLowerCase(Locale.ROOT));data.put("emailVerified",user.isEmailVerified());data.put("updatedAt",FieldValue.serverTimestamp());FirebaseFirestore remote=managesAccount()?FirebaseFirestore.getInstance(app):FirebaseFirestore.getInstance();remote.collection("userDirectory").document(user.getUid()).set(data);}
    private static void watchActor(String actorId){FirebaseFirestore primary=FirebaseFirestore.getInstance();expired=()->{Consumer<String> listener=revoked;if(listener!=null)listener.accept("The viewing session ended. Start a new session to continue.");else end();};timer.postDelayed(expired,54*60_000L);final boolean[] confirmed={false};actorWatch=primary.collection("developers").document(actorId).addSnapshotListener(MetadataChanges.INCLUDE,(doc,error)->{if(!active)return;FirebaseUser owner=FirebaseAuth.getInstance().getCurrentUser();if(error!=null||doc==null||owner==null||!actorId.equals(owner.getUid())){expired.run();return;}if(doc.getMetadata().isFromCache()){if(confirmed[0])expired.run();return;}if(!Boolean.TRUE.equals(doc.getBoolean("enabled"))){expired.run();return;}confirmed[0]=true;});}
    private static void ready(String actorId,Consumer<String> done){active=true;starting=false;if(startTimeout!=null)timer.removeCallbacks(startTimeout);startTimeout=null;watchActor(actorId);done.accept(null);}
    private static void unsigned(Context context,String actorId,String email,Consumer<String> done){try{address=email;verified=false;guest=true;persistentWorkspace=true;workspace=GuestProfile.scope(actorId,email);app=FirebaseApp.initializeApp(context.getApplicationContext(),FirebaseApp.getInstance().getOptions(),"view-as-"+UUID.randomUUID());FirebaseFirestore.getInstance(app).setFirestoreSettings(new FirebaseFirestoreSettings.Builder().setPersistenceEnabled(false).build());File saved=new File(context.getFilesDir(),workspace+"boards.json");if(saved.exists()){try(InputStream in=new FileInputStream(saved);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1)bytes.write(buffer,0,n);seed=new JSONObject(bytes.toString("UTF-8"));}}else seed=GuestProfile.defaults();ready(actorId,done);}catch(Exception error){abort(done,message(error));}}
    static void begin(Context context,String email,Consumer<String> done){
        if(active||starting||app!=null){done.accept("A viewing session is already active or starting.");return;}FirebaseUser actor=FirebaseAuth.getInstance().getCurrentUser();if(actor==null){done.accept("Sign in first.");return;}starting=true;final int operation=++generation;startTimeout=()->{if(starting&&operation==generation)abort(done,"Opening the user timed out. Check your connection and try again.");};timer.postDelayed(startTimeout,60_000L);final String actorId=actor.getUid();String normalized=GuestProfile.email(email);
        FirebaseFirestore primary=FirebaseFirestore.getInstance();primary.collection("userDirectory").whereEqualTo("email",normalized).get(Source.SERVER).addOnCompleteListener(found->{if(operation!=generation)return;
            if(!found.isSuccessful()){abort(done,message(found.getException()));return;}if(found.getResult().isEmpty()){unsigned(context,actorId,normalized,done);return;}if(found.getResult().size()!=1){abort(done,"More than one account profile uses this email. Resolve the duplicate directory entries in Firestore before viewing it.");return;}
            DocumentSnapshot profile=found.getResult().getDocuments().get(0);target=profile.getId();address=profile.getString("email");verified=Boolean.TRUE.equals(profile.getBoolean("emailVerified"));
            app=FirebaseApp.initializeApp(context.getApplicationContext(),FirebaseApp.getInstance().getOptions(),"view-as-"+UUID.randomUUID());FirebaseFirestore remote=FirebaseFirestore.getInstance(app);remote.setFirestoreSettings(new FirebaseFirestoreSettings.Builder().setPersistenceEnabled(false).build());
            FirebaseAuth.getInstance(app).signInAnonymously().addOnCompleteListener(login->{if(operation!=generation)return;if(!login.isSuccessful()){abort(done,"Enable the Anonymous sign-in provider in Firebase Authentication. "+message(login.getException()));return;}sessionId=login.getResult().getUser().getUid();workspace="view-"+sessionId+"-";
                FirebaseUser current=FirebaseAuth.getInstance().getCurrentUser();if(current==null||!actorId.equals(current.getUid())){abort(done,"Your account changed. Try again.");return;}
                Map<String,Object> grant=new HashMap<>();grant.put("actorId",actorId);grant.put("targetId",target);grant.put("email",address);grant.put("emailVerified",verified);grant.put("createdAt",FieldValue.serverTimestamp());grant.put("expiresAt",new Timestamp(new Date(System.currentTimeMillis()+55*60_000L)));
                primary.collection("developerSessions").document(sessionId).set(grant).addOnCompleteListener(written->{if(operation!=generation)return;if(!written.isSuccessful()){abort(done,message(written.getException()));return;}
                    remote.collection("users").document(target).collection("records").get(Source.SERVER).addOnCompleteListener(records->{if(operation!=generation)return;if(!records.isSuccessful()){abort(done,message(records.getException()));return;}
                        remote.collection("users").document(target).collection("settings").document("app").get(Source.SERVER).addOnCompleteListener(settings->{if(operation!=generation)return;if(!settings.isSuccessful()){abort(done,message(settings.getException()));return;}
                            try{Map<String,String> values=new TreeMap<>();for(DocumentSnapshot record:records.getResult().getDocuments())values.put(record.getId(),record.getString("json"));seed=settings.getResult().exists()?new JSONObject(settings.getResult().getString("json")):new JSONObject();seed.put("boards",CloudRecords.decode(values));ready(actorId,done);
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
        if(app!=null){FirebaseAuth.getInstance(app).signOut();FirebaseFirestore.getInstance(app).terminate();app.delete();}app=null;target="";address="";sessionId="";seed=null;guest=false;persistentWorkspace=false;uploadOnConnect=false;workspace="";
    }
}
