package com.battlemanson.codekanban;

import java.util.Arrays;
import java.util.Collections;
import org.json.JSONArray;
import org.json.JSONObject;

public final class UpdateManifestTest {
    public static void main(String[] args) throws Exception {
        JSONObject metadata = new JSONObject()
                .put("versionCode", 1000068)
                .put("versionName", "0.1.0 (build 1000068)")
                .put("apkUrl", "https://github.com/example/project/releases/download/android-1000068/code-kanban.apk")
                .put("sha256", "0123456789abcdef".repeat(4));
        String installed = "December 17, 2026\n\nLatest change · Tags are now available.\n\n"
                + "Build 1000065 (unpublished) · An earlier change.\n\nBuild 1000002\n• First release\n• Updates";
        check(UpdateManifest.parse(metadata.toString()).changesSince(installed).isEmpty(), "legacy feed");
        metadata.put("changes", new JSONArray()
                .put("See changes before installing.")
                .put("A change from a skipped build.")
                .put("Tags are now available.")
                .put("An earlier change.")
                .put("• First release\n• Updates")
                .put("A change from a skipped build.")
                .put(JSONObject.NULL)
                .put(17));
        UpdateManifest manifest = UpdateManifest.parse(metadata.toString());
        check(manifest.version == 1000068, "build number");
        check(manifest.changesSince(installed).equals(Arrays.asList(
                "See changes before installing.", "A change from a skipped build.")), "new changes in release order");
        check(manifest.changesSince("Build 1000068 · See changes before installing.\n\n" + installed
                + "\n\nBuild 1000067 · A change from a skipped build.").equals(Collections.emptyList()),
                "identical source rebuilt under a newer build number");
        System.out.println("Update manifest compatibility and changelog checks passed.");
    }

    private static void check(boolean result, String message) {
        if (!result) throw new AssertionError(message);
    }
}
