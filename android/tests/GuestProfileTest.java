package com.battlemanson.codekanban;
import org.json.*;
import java.util.*;
public final class GuestProfileTest {
    private static void check(boolean valid,String message){if(!valid)throw new AssertionError(message);}
    private static JSONObject data(String boardId)throws Exception{return new JSONObject().put("boards",new JSONArray().put(new JSONObject().put("id",boardId).put("name",boardId).put("columns",new JSONArray().put(new JSONObject().put("id","todo").put("name","To Do").put("cards",new JSONArray().put(new JSONObject().put("id","item").put("title","Saved work")))))));}
    public static void main(String[] args)throws Exception{
        check(GuestProfile.scope("developer"," Example@Email.com ").equals(GuestProfile.scope("developer","example@email.com")),"Returning with the same normalized email must reopen the same workspace");
        check(!GuestProfile.scope("developer","one@email.com").equals(GuestProfile.scope("developer","two@email.com")),"Email configurations must be isolated");
        check(!GuestProfile.scope("developer-a","same@email.com").equals(GuestProfile.scope("developer-b","same@email.com")),"Different developers must not share local guest data");
        check(GuestProfile.scope("developer","unsafe/../email").matches("guest-[a-f0-9]+-"),"Profile names must be safe and not expose email addresses");
        JSONObject first=GuestProfile.defaults(),second=GuestProfile.defaults();first.getJSONArray("boards").put(new JSONObject().put("id","private"));
        check(second.getJSONArray("boards").length()==0&&!second.has("automations")&&!second.has("defaultTemplate"),"Fresh profiles must not inherit developer boards, automations or templates");
        check(second.getJSONArray("defaults").length()==4&&second.getString("themeMode").equals("device")&&second.getString("releaseChannel").equals("stable"),"Unsigned profiles use first-run defaults");
        Map<String,String> remote=CloudRecords.encode(data("cloud")),local=CloudRecords.encode(data("unsigned"));CloudReplica merged=CloudReplica.connect(remote,local,true);
        check(CloudRecords.decode(merged.records).length()==2,"Signing in must preserve existing cloud boards and the unsigned profile's boards");
        check(!merged.pending.isEmpty()&&merged.pending.keySet().equals(local.keySet()),"Only unsigned-profile records should be queued for upload");
        check(CloudRecords.decode(CloudReplica.connect(remote,local,false).records).length()==1,"Normal cloud-only viewing must not upload local data");
        check(CloudRecords.decode(remote).length()==1&&CloudRecords.decode(local).length()==1,"Connection must not mutate input snapshots");
        System.out.println("Unsigned profile defaults, normalized persistent namespaces, developer isolation and signup merge checks passed.");
    }
}
