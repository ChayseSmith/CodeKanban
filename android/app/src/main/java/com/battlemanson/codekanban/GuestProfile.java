package com.battlemanson.codekanban;

import org.json.*;
import java.util.Locale;

/** Stable local workspace for a developer's unsigned email profile; never an Auth UID. */
final class GuestProfile {
    static String email(String value){return value.trim().toLowerCase(Locale.ROOT);}
    static String scope(String developer,String email){return "guest-"+CloudRecords.id("unsigned-profile",developer,email(email))+"-";}
    static JSONObject defaults()throws JSONException{return new JSONObject().put("boards",new JSONArray()).put("defaults",new JSONArray().put("Backlog").put("To Do").put("Doing").put("Done")).put("themeMode","device").put("releaseChannel","stable");}
}
