package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class UpdateManifest {
    private static final Pattern CHANGE_ENTRY = Pattern.compile(
            "^(?:Latest change|Build \\d+(?: \\(unpublished\\))?)\\s*(?:·\\s*)?(.+)$", Pattern.DOTALL);
    final long version;
    final String name, url, sha256;
    private final List<String> changes;

    private UpdateManifest(long version, String name, String url, String sha256, List<String> changes) {
        this.version = version;
        this.name = name;
        this.url = url;
        this.sha256 = sha256;
        this.changes = changes;
    }
    static UpdateManifest parse(String json)throws Exception{
        JSONObject manifest=new JSONObject(json);long version=manifest.getLong("versionCode");String name=manifest.getString("versionName"),url=manifest.getString("apkUrl"),sha=manifest.getString("sha256");URI uri=new URI(url);
        if(version<=0||version>2100000000L||name.trim().isEmpty()||name.length()>200||!"https".equalsIgnoreCase(uri.getScheme())||!"github.com".equalsIgnoreCase(uri.getHost())||!sha.matches("(?i)[0-9a-f]{64}"))throw new IOException("Invalid release metadata.");
        List<String> changes = new ArrayList<>();
        JSONArray notes = manifest.optJSONArray("changes");
        if (notes != null) {
            for (int i = 0; i < notes.length(); i++) {
                if (notes.opt(i) instanceof String note && !note.trim().isEmpty()) changes.add(note.trim());
            }
        }
        return new UpdateManifest(version, name, url, sha, changes);
    }

    List<String> changesSince(CharSequence installedChangelog) {
        Set<String> seen = new HashSet<>();
        for (String section : installedChangelog.toString().split("\\n\\s*\\n")) {
            Matcher entry = CHANGE_ENTRY.matcher(section.trim());
            if (entry.matches()) seen.add(normalize(entry.group(1)));
        }
        List<String> newChanges = new ArrayList<>();
        for (String change : changes) {
            if (seen.add(normalize(change))) newChanges.add(change);
        }
        return newChanges;
    }

    private static String normalize(String note) {
        return note.trim().replaceAll("\\s+", " ");
    }
}
