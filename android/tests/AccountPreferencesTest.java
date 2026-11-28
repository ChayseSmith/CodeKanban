package com.battlemanson.codekanban;
import org.json.*;
public final class AccountPreferencesTest {
    private static void check(boolean valid,String message){if(!valid)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        JSONObject owner=new JSONObject().put("boards",new JSONArray().put(new JSONObject().put("id","own"))).put("automations",new JSONArray().put(new JSONObject().put("id","rule"))).put("backupTree","private-folder").put("deviceId","private-device");
        JSONObject settings=AccountPreferences.snapshot(owner,"dark","beta");
        check(!settings.has("boards")&&!settings.has("backupTree")&&!settings.has("deviceId"),"Portable preferences must exclude boards and phone settings");
        owner.getJSONArray("automations").getJSONObject(0).put("id","changed");check(settings.getJSONArray("automations").getJSONObject(0).getString("id").equals("rule"),"Snapshots must not alias mutable data");
        JSONObject target=new JSONObject().put("boards",new JSONArray().put(new JSONObject().put("id","target"))).put("automations",new JSONArray());
        settings.put("boards",owner.getJSONArray("boards"));JSONObject applied=AccountPreferences.apply(target,settings);
        check(applied.getJSONArray("boards").getJSONObject(0).getString("id").equals("target"),"Settings cannot overwrite the account's boards");
        check(applied.getJSONArray("automations").length()==1&&target.getJSONArray("automations").length()==0,"Settings apply to a draft only");
        check(!AccountPreferences.apply(applied,new JSONObject()).has("automations"),"Absent rules must not retain the previous account's rules");
        try{AccountPreferences.apply(target,new JSONObject().put("themeMode","invalid"));throw new AssertionError("Invalid theme accepted");}catch(JSONException expected){}
        try{AccountPreferences.apply(target,new JSONObject().put("automations","invalid"));throw new AssertionError("Invalid rules accepted");}catch(JSONException expected){}
        System.out.println("Portable account settings, board isolation, immutable snapshots and invalid configuration checks passed.");
    }
}
