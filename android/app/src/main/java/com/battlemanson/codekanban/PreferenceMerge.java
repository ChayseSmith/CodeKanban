package com.battlemanson.codekanban;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Replays selections for each merge without changing the lists held by the session. */
final class PreferenceMerge {
    static final String KEEP = "keep", MANUAL = "manual";

    record Step(String key, List<UserPreference.Item> merged, List<UserPreference.Item> left,
                List<UserPreference.Item> right, boolean confirmRemaining) {}

    static final class Pending extends RuntimeException {
        final Step step;
        Pending(Step step) { this.step = step; }
    }

    private final Map<String,List<UserPreference.Pick>> picks = new HashMap<>();

    PreferenceMerge(UserPreference.Session session) {
        for (UserPreference.Pick pick : session.picks)
            picks.computeIfAbsent(pick.key(), key -> new ArrayList<>()).add(pick);
    }

    List<UserPreference.Item> sort(List<UserPreference.Item> items, String key) {
        List<List<UserPreference.Item>> runs = new ArrayList<>();
        for (UserPreference.Item item : items) runs.add(Collections.singletonList(item));
        for (int round = 0; runs.size() > 1; round++) {
            List<List<UserPreference.Item>> next = new ArrayList<>();
            for (int i = 0; i < runs.size(); i += 2) {
                List<UserPreference.Item> first = runs.get(i);
                next.add(i + 1 < runs.size() ? merge(first, runs.get(i + 1), key + "/" + round + "/" + i) : first);
            }
            runs = next;
        }
        return runs.isEmpty() ? Collections.emptyList() : runs.get(0);
    }

    List<UserPreference.Item> merge(List<UserPreference.Item> first, List<UserPreference.Item> second, String key) {
        if (first.isEmpty()) return second;
        if (second.isEmpty()) return first;
        List<UserPreference.Item> left = new ArrayList<>(first), right = new ArrayList<>(second);
        List<UserPreference.Item> merged = new ArrayList<>();
        boolean manual = false;
        for (UserPreference.Pick pick : picks.getOrDefault(key, Collections.emptyList())) {
            boolean oneSideEmpty = left.isEmpty() || right.isEmpty();
            if (oneSideEmpty && !manual && KEEP.equals(pick.token())) {
                merged.addAll(left);
                merged.addAll(right);
                return merged;
            }
            if (oneSideEmpty && !manual && MANUAL.equals(pick.token())) {
                manual = true;
                continue;
            }
            if (!oneSideEmpty || manual) {
                UserPreference.Item selected = remove(left, pick.token());
                if (selected == null) selected = remove(right, pick.token());
                if (selected != null) merged.add(selected);
            }
        }
        if (left.size() + right.size() <= 1) {
            merged.addAll(left);
            merged.addAll(right);
            return merged;
        }
        throw new Pending(new Step(key, merged, left, right, !manual && (left.isEmpty() || right.isEmpty())));
    }

    private static UserPreference.Item remove(List<UserPreference.Item> items, String token) {
        for (int i = 0; i < items.size(); i++) {
            if (items.get(i).token.equals(token)) return items.remove(i);
        }
        return null;
    }
}
