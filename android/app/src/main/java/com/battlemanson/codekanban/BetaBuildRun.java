package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

record BetaBuildRun(long number, State state) {
    enum State {
        QUEUED("Queued"), BUILDING("Building"), SUCCEEDED("Succeeded"), FAILED("Failed"),
        CANCELED("Canceled"), FINISHED("Finished"), NONE("No recent beta builds");

        final String label;
        State(String label) { this.label = label; }
    }

    boolean running() { return state == State.BUILDING || state == State.QUEUED; }

    static BetaBuildRun latest(JSONObject response, String defaultBranch) throws JSONException {
        JSONArray runs = response.getJSONArray("workflow_runs");
        for (int i = 0; i < runs.length(); i++) {
            JSONObject run = runs.getJSONObject(i);
            String branch = run.optString("head_branch");
            String event = run.optString("event");
            String conclusion = run.optString("conclusion");
            if (branch.isEmpty() || branch.equals(defaultBranch) || "skipped".equals(conclusion)
                    || (!"push".equals(event) && !"workflow_dispatch".equals(event))) continue;
            State state;
            switch (run.optString("status")) {
                case "queued": case "pending": case "requested": case "waiting": state = State.QUEUED; break;
                case "in_progress": state = State.BUILDING; break;
                case "completed":
                    switch (conclusion) {
                        case "success": state = State.SUCCEEDED; break;
                        case "failure": case "timed_out": case "action_required":
                        case "startup_failure": case "stale": state = State.FAILED; break;
                        case "cancelled": state = State.CANCELED; break;
                        default: state = State.FINISHED;
                    }
                    break;
                default: continue;
            }
            return new BetaBuildRun(run.getLong("run_number"), state);
        }
        return new BetaBuildRun(0, State.NONE);
    }
}
