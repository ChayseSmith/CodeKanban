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
    static synchronized DeveloperAccess get(Context context){if(instance==null)instance=new DeveloperAccess();return instance;}
    private final FirebaseAuth auth=FirebaseAuth.getInstance();private final FirebaseFirestore db=FirebaseFirestore.getInstance();
    private WeakReference<Host> host=new WeakReference<>(null);private ListenerRegistration membership,inbox;private String uid="";private boolean developer;
    private final List<DocumentSnapshot> invitations=new ArrayList<>();
    private DeveloperAccess(){auth.addAuthStateListener(a->{stop();if(host.get()!=null)start();});}
    boolean isDeveloper(){FirebaseUser user=auth.getCurrentUser();return developer&&user!=null&&uid.equals(user.getUid());}
    int invitationCount(){return invitations.size();}
    List<DocumentSnapshot> invitations(){return new ArrayList<>(invitations);}
    void attach(Host next){host=new WeakReference<>(next);start();}
    void detach(Host old){if(host.get()==old){host=new WeakReference<>(null);stop();}}
    private void changed(){Host current=host.get();if(current!=null)current.developerAccessChanged();}
    private void stop(){if(membership!=null)membership.remove();if(inbox!=null)inbox.remove();membership=inbox=null;uid="";developer=false;invitations.clear();changed();}
    void refresh(){stop();start();}
    private void start(){FirebaseUser user=auth.getCurrentUser();if(user==null||membership!=null)return;uid=user.getUid();final String account=uid;
        membership=db.collection("developers").document(account).addSnapshotListener(MetadataChanges.INCLUDE,(document,error)->{if(!account.equals(uid))return;boolean allowed=error==null&&document!=null&&document.exists()&&!document.getMetadata().isFromCache()&&!document.getMetadata().hasPendingWrites()&&Boolean.TRUE.equals(document.get("enabled"));if(allowed!=developer){developer=allowed;changed();}});
        if(user.isEmailVerified()&&user.getEmail()!=null)inbox=db.collection("developerInvites").whereEqualTo("email",user.getEmail().toLowerCase(Locale.ROOT)).addSnapshotListener(MetadataChanges.INCLUDE,(snapshot,error)->{if(!account.equals(uid))return;invitations.clear();if(error==null&&snapshot!=null&&!snapshot.getMetadata().isFromCache()&&!snapshot.getMetadata().hasPendingWrites())for(DocumentSnapshot doc:snapshot.getDocuments())if("pending".equals(doc.getString("state")))invitations.add(doc);changed();});
    }
    private static String failure(Task<?> task){return task.getException()==null?"The request failed or was cancelled.":task.getException().getMessage();}
    void invite(String email,Consumer<String> done){if(!isDeveloper()){done.accept("Developer access is required.");return;}Map<String,Object> data=new HashMap<>();data.put("email",email.trim().toLowerCase(Locale.ROOT));data.put("senderId",uid);data.put("state","pending");data.put("acceptedBy","");data.put("createdAt",FieldValue.serverTimestamp());db.collection("developerInvites").add(data).addOnCompleteListener(t->done.accept(t.isSuccessful()?null:failure(t)));}
    void sent(Consumer<List<DocumentSnapshot>> success,Consumer<String> error){if(!isDeveloper()){error.accept("Developer access is required.");return;}db.collection("developerInvites").whereEqualTo("senderId",uid).get(Source.SERVER).addOnCompleteListener(t->{if(!t.isSuccessful()){error.accept(failure(t));return;}List<DocumentSnapshot> pending=new ArrayList<>();for(DocumentSnapshot doc:t.getResult().getDocuments())if("pending".equals(doc.getString("state")))pending.add(doc);success.accept(pending);});}
    void revoke(DocumentSnapshot invitation,Consumer<String> done){if(!isDeveloper()){done.accept("Developer access is required.");return;}invitation.getReference().update("state","revoked").addOnCompleteListener(t->done.accept(t.isSuccessful()?null:failure(t)));}
    void respond(DocumentSnapshot invitation,boolean accept,Consumer<String> done){FirebaseUser user=auth.getCurrentUser();if(user==null||!user.isEmailVerified()){done.accept("Verify your email and refresh your account first.");return;}if(accept&&isDeveloper()){done.accept("You already have developer access. You can decline this duplicate invitation.");return;}
        String account=user.getUid();WriteBatch batch=db.batch();if(accept){Map<String,Object> member=new HashMap<>();member.put("enabled",true);member.put("email",user.getEmail().toLowerCase(Locale.ROOT));member.put("invitedBy",invitation.getString("senderId"));member.put("invitationId",invitation.getId());member.put("createdAt",FieldValue.serverTimestamp());batch.set(db.collection("developers").document(account),member);batch.update(invitation.getReference(),"state","accepted","acceptedBy",account);}else batch.update(invitation.getReference(),"state","declined");
        batch.commit().addOnCompleteListener(t->{if(!account.equals(uid)){done.accept("Account changed; refresh and check the invitation.");return;}if(t.isSuccessful())refresh();done.accept(t.isSuccessful()?null:failure(t));});
    }
}
