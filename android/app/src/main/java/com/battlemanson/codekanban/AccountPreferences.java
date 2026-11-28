package com.battlemanson.codekanban;

import org.json.*;

/** The portable subset of account settings. Never includes board data or device alarm grants. */
final class AccountPreferences {
    private static final String[] DATA={"defaultTemplate","defaults","automations"};
    static JSONObject snapshot(JSONObject data,String theme,String channel)throws JSONException{JSONObject result=new JSONObject();for(String key:DATA)if(data.has(key))result.put(key,data.get(key));result.put("themeMode",theme);result.put("releaseChannel",channel);return BoardTemplate.copy(result);}
    static JSONObject apply(JSONObject data,JSONObject settings)throws JSONException{
        String theme=settings.optString("themeMode","device"),channel=settings.optString("releaseChannel","stable");
        if(!theme.equals("device")&&!theme.equals("dark")&&!theme.equals("light"))throw new JSONException("Invalid account theme.");
        if(!channel.equals("stable")&&!channel.equals("beta"))throw new JSONException("Invalid account release channel.");
        if(settings.has("defaultTemplate"))BoardTemplate.validate(settings.getJSONObject("defaultTemplate"));
        for(String key:new String[]{"defaults","automations"})if(settings.has(key))settings.getJSONArray(key);
        JSONObject result=BoardTemplate.copy(data);for(String key:DATA){if(settings.has(key))result.put(key,settings.get(key));else result.remove(key);}return BoardTemplate.copy(result);
    }
}
