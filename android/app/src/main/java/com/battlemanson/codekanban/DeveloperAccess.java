package com.battlemanson.codekanban;

import android.content.Context;
import com.google.android.gms.tasks.Task;
import com.google.firebase.auth.*;
import com.google.firebase.firestore.*;
import java.lang.ref.WeakReference;
import java.util.*;
import java.util.function.Consumer;

/** Server-confirmed feature access. Never grants developer status from local settings/cache. */
final class DeveloperAccess {
    interface Host {void developerAccessChanged();}
    private static DeveloperAccess instance;
    private final FirebaseAuth.AuthStateListener authListener;
    static synchronized DeveloperAccess get(Context context){if(instance==null)instance=new DeveloperAccess();return instance;}
    private final FirebaseAuth auth=ViewAs.auth();private final FirebaseFirestore db=ViewAs.db();
    private WeakReference<Host> host=new WeakReference<>(null);private ListenerRegistration membership,inbox;private String uid="";private boolean developer;private int operations;
    private final List<DocumentSnapshot> invitations=new ArrayList<>();
    private DeveloperAccess(){authListener=a->{stop();if(host.get()!=null)start();};auth.addAuthStateListener(authListener);}
    static void reset(){if(instance!=null){instance.host=new WeakReference<>(null);instance.auth.removeAuthStateListener(instance.authListener);instance.stop();}instance=null;}
    boolean isDeveloper(){FirebaseUser user=auth.getCurrentUser();return developer&&user!=null&&uid.equals(ViewAs.uid(user));}
    boolean pending(){return operations>0;}
    int invitationCount(){return invitations.size();}
    List<DocumentSnapshot> invitations(){return new ArrayList<>(invitations);}
    void attach(Host next){host=new WeakReference<>(next);start();}
    void detach(Host old){if(host.get()==old){host=new WeakReference<>(null);stop();}}
    private void changed(){Host current=host.get();if(current!=null)current.developerAccessChanged();}
    private void stop(){operations=0;if(membership!=null)membership.remove();if(inbox!=null)inbox.remove();membership=inbox=null;uid="";developer=false;invitations.clear();changed();}
    void refresh(){stop();start();}
    private void start(){if(ViewAs.guest())return;FirebaseUser user=auth.getCurrentUser();if(user==null||membership!=null)return;uid=ViewAs.uid(user);final String account=uid;
        membership=db.collection("developers").document(account).addSnapshotListener(MetadataChanges.INCLUDE,(document,error)->{if(!account.equals(uid))return;boolean allowed=error==null&&document!=null&&document.exists()&&!document.getMetadata().isFromCache()&&!document.getMetadata().hasPendingWrites()&&Boolean.TRUE.equals(document.get("enabled"));if(allowed!=developer){developer=allowed;changed();}});
        if(ViewAs.verified(user)&&ViewAs.email(user)!=null)inbox=db.collection("developerInvites").whereEqualTo("email",ViewAs.email(user).toLowerCase(Locale.ROOT)).addSnapshotListener(MetadataChanges.INCLUDE,(snapshot,error)->{if(!account.equals(uid))return;invitations.clear();if(error==null&&snapshot!=null&&!snapshot.getMetadata().isFromCache()&&!snapshot.getMetadata().hasPendingWrites())for(DocumentSnapshot doc:snapshot.getDocuments())if("pending".equals(doc.getString("state")))invitations.add(doc);changed();});
    }
    private static String failure(Task<?> task){return task.getException()==null?"The request failed or was cancelled.":task.getException().getMessage();}
    private void track(Task<?> task,Consumer<String> done){operations++;final String account=uid;task.addOnCompleteListener(t->{operations=Math.max(0,operations-1);if(account.equals(uid))done.accept(t.isSuccessful()?null:failure(t));});}
    void invite(String email,Consumer<String> done){if(!isDeveloper()){done.accept("Developer access is required.");return;}Map<String,Object> data=new HashMap<>();data.put("email",email.trim().toLowerCase(Locale.ROOT));data.put("senderId",uid);data.put("state","pending");data.put("acceptedBy","");data.put("createdAt",FieldValue.serverTimestamp());track(db.collection("developerInvites").add(data),done);}
    void sent(Consumer<List<DocumentSnapshot>> success,Consumer<String> error){if(!isDeveloper()){error.accept("Developer access is required.");return;}db.collection("developerInvites").whereEqualTo("senderId",uid).get(Source.SERVER).addOnCompleteListener(t->{if(!t.isSuccessful()){error.accept(failure(t));return;}List<DocumentSnapshot> pending=new ArrayList<>();for(DocumentSnapshot doc:t.getResult().getDocuments())if("pending".equals(doc.getString("state")))pending.add(doc);success.accept(pending);});}
    void revoke(DocumentSnapshot invitation,Consumer<String> done){if(!isDeveloper()){done.accept("Developer access is required.");return;}track(invitation.getReference().update("state","revoked"),done);}
    void respond(DocumentSnapshot invitation,boolean accept,Consumer<String> done){FirebaseUser user=auth.getCurrentUser();if(user==null||!ViewAs.verified(user)){done.accept("Verify your email and refresh your account first.");return;}if(accept&&isDeveloper()){done.accept("You already have developer access. You can decline this duplicate invitation.");return;}
        String account=ViewAs.uid(user);WriteBatch batch=db.batch();if(accept){Map<String,Object> member=new HashMap<>();member.put("enabled",true);member.put("email",ViewAs.email(user).toLowerCase(Locale.ROOT));member.put("invitedBy",invitation.getString("senderId"));member.put("invitationId",invitation.getId());member.put("createdAt",FieldValue.serverTimestamp());batch.set(db.collection("developers").document(account),member);batch.update(invitation.getReference(),"state","accepted","acceptedBy",account);}else batch.update(invitation.getReference(),"state","declined");
        track(batch.commit(),error->{if(error==null)refresh();done.accept(error);});
    }
}
