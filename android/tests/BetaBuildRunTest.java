package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONObject;

public final class BetaBuildRunTest {
    public static void main(String[] args) throws Exception {
        JSONObject stable = run("trunk", "schedule", "completed", "success", 7);
        JSONObject skipped = run("feature", "push", "completed", "skipped", 6);
        JSONObject pull = run("feature", "pull_request", "completed", "success", 5);
        JSONObject queued = run("feature", "workflow_dispatch", "queued", null, 4);
        JSONObject previous = run("feature", "push", "completed", "success", 3);
        BetaBuildRun latest = latest(stable, skipped, pull, queued, previous);
        check(latest.number() == 4 && latest.state() == BetaBuildRun.State.QUEUED && latest.running());
        check(latest(run("feature", "push", "in_progress", null, 4)).running());
        check(latest(previous).state() == BetaBuildRun.State.SUCCEEDED);
        check(latest(run("feature", "push", "completed", "failure", 4)).state() == BetaBuildRun.State.FAILED);
        check(latest(run("feature", "push", "completed", "cancelled", 4)).state() == BetaBuildRun.State.CANCELED);
        check(latest(stable).state() == BetaBuildRun.State.NONE && !latest(stable).running());
    }

    private static JSONObject run(String branch, String event, String status, String conclusion, int number) throws Exception {
        return new JSONObject().put("head_branch", branch).put("event", event).put("status", status)
                .put("conclusion", conclusion).put("run_number", number);
    }

    private static BetaBuildRun latest(JSONObject... runs) throws Exception {
        JSONArray array = new JSONArray();
        for (JSONObject run : runs) array.put(run);
        return BetaBuildRun.latest(new JSONObject().put("workflow_runs", array), "trunk");
    }

    private static void check(boolean result) {
        if (!result) throw new AssertionError("Unexpected beta build status");
    }
}
