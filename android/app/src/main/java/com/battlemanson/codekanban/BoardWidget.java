package com.battlemanson.codekanban;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.Set;

public final class BoardWidget extends AppWidgetProvider {
    static final String COLLAPSE_ALL = "com.battlemanson.codekanban.WIDGET_COLLAPSE_ALL";
    static final String NEW_ITEM = "com.battlemanson.codekanban.NEW_WIDGET_ITEM";
    static final String OPEN_ITEM = "com.battlemanson.codekanban.OPEN_WIDGET_ITEM";
    static final String PRESS_BUTTON = "com.battlemanson.codekanban.PRESS_WIDGET_BUTTON";
    static final String BUTTON = "buttonId";
    static final String BOARD = "boardId";
    static final String COLUMN = "columnId";
    static final String ITEM = "cardId";
    private static final String PREFS = "board_widgets";

    static SharedPreferences settings(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String boardId(Context context, int id) {
        return settings(context).getString(id + ":board", "");
    }

    static String columnId(Context context, int id) {
        return settings(context).getString(id + ":column", "");
    }

    static Set<String> collapsed(Context context, int id) {
        return new HashSet<>(settings(context).getStringSet(id + ":collapsed", java.util.Collections.emptySet()));
    }

    static void setCollapsed(Context context, int id, Set<String> columns) {
        settings(context).edit().putStringSet(id + ":collapsed", columns).apply();
        AppWidgetManager.getInstance(context).notifyAppWidgetViewDataChanged(id, R.id.widget_rows);
    }

    static void collapseAll(Context context, int id) {
        String boardId = boardId(context, id);
        if (boardId.isEmpty()) return;
        String selectedColumn = columnId(context, id);
        JSONArray columns = array(find(boards(context), boardId), "columns");
        Set<String> collapsed = collapsed(context, id);
        boolean changed = false;
        for (int i = 0; i < columns.length(); i++) {
            JSONObject column = columns.optJSONObject(i);
            if (column == null) continue;
            String columnId = column.optString("id");
            if (!columnId.isEmpty() && (selectedColumn.isEmpty() || selectedColumn.equals(columnId))) {
                changed |= collapsed.add(columnId);
            }
        }
        if (changed) setCollapsed(context, id, collapsed);
    }

    static int transparency(Context context,int id) {
        return settings(context).getInt(id + ":transparency", 0);
    }

    static void applyTransparency(RemoteViews views, int imageId, int transparency) {
        views.setInt(imageId,"setImageAlpha",Math.round(255 * (100 - transparency) / 100f));
    }

    static void configure(Context context, int id, String board, String column, int transparency) {
        SharedPreferences.Editor editor = settings(context).edit();
        if (!board.equals(boardId(context, id)) || !column.equals(columnId(context, id))) {
            editor.remove(id + ":collapsed");
        }
        editor.putString(id + ":board", board).putString(id + ":column", column)
                .putInt(id + ":transparency",Math.max(0,Math.min(100,transparency))).apply();
        update(context, AppWidgetManager.getInstance(context), id, boards(context));
    }

    static JSONArray boards(Context context) { return array(workspace(context),"boards"); }

    static JSONObject workspace(Context context) {
        // Always read the primary workspace. Temporary developer sessions never populate widgets.
        File file = new File(context.getFilesDir(), "boards.json");
        if (!file.isFile()) return new JSONObject();
        try (FileInputStream input = new FileInputStream(file);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return new JSONObject(output.toString("UTF-8"));
        } catch (IOException | JSONException error) {
            Log.w("CodeKanbanWidget", "Could not read saved boards", error);
            return new JSONObject();
        }
    }

    static JSONArray array(JSONObject parent, String key) {
        JSONArray result = parent == null ? null : parent.optJSONArray(key);
        return result == null ? new JSONArray() : result;
    }

    static JSONObject find(JSONArray values, String id) {
        int index = WorkItemArchive.index(values, id);
        return index < 0 ? null : values.optJSONObject(index);
    }

    static boolean isWidget(Context context, int id) {
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        return info != null && new ComponentName(context, BoardWidget.class).equals(info.provider);
    }

    static Intent intent(Context context, Class<?> target, int id) {
        return new Intent(context, target).setData(Uri.parse("codekanban-widget://instance/" + id))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
    }

    static void refresh(Context context, JSONArray boards) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            for (int id : manager.getAppWidgetIds(new ComponentName(context, BoardWidget.class))) {
                update(context, manager, id, boards);
            }
        } catch (RuntimeException error) {
            Log.w("CodeKanbanWidget", "Could not refresh widgets", error);
        }
    }

    private static void update(Context context, AppWidgetManager manager, int id, JSONArray boards) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.board_widget);
        applyTransparency(views,R.id.widget_background,transparency(context,id));
        Intent config = intent(context, BoardWidgetConfigActivity.class, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent configure = PendingIntent.getActivity(context, id, config,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_configure, configure);
        views.setOnClickPendingIntent(R.id.widget_empty, configure);
        views.setRemoteAdapter(R.id.widget_rows, intent(context, BoardWidgetRows.class, id));
        views.setEmptyView(R.id.widget_rows, R.id.widget_empty);
        views.setPendingIntentTemplate(R.id.widget_rows, PendingIntent.getActivity(context, id,
                intent(context, BoardWidgetActionActivity.class, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE));

        String boardId = boardId(context, id);
        String columnId = columnId(context, id);
        JSONObject board = boardId.isEmpty() ? null : find(boards, boardId);
        JSONObject column = columnId.isEmpty() ? null : find(array(board, "columns"), columnId);
        String title = board == null ? context.getString(R.string.board_widget_name) : board.optString("name");
        if (column != null) title = column.optString("name") + " · " + title;
        boolean hasColumns = columnId.isEmpty() ? array(board, "columns").length() > 0 : column != null;
        views.setViewVisibility(R.id.widget_collapse_all, hasColumns ? android.view.View.VISIBLE : android.view.View.GONE);
        Intent collapseAll = intent(context, BoardWidgetActionActivity.class, id)
                .setAction(COLLAPSE_ALL).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        views.setOnClickPendingIntent(R.id.widget_collapse_all, PendingIntent.getActivity(context, id, collapseAll,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        views.setTextViewText(R.id.widget_title, title);
        int empty = boardId.isEmpty() ? R.string.board_widget_choose
                : board == null || (!columnId.isEmpty() && column == null)
                ? R.string.board_widget_unavailable : R.string.board_widget_empty;
        views.setTextViewText(R.id.widget_empty, context.getString(empty));
        manager.updateAppWidget(id, views);
        manager.notifyAppWidgetViewDataChanged(id, R.id.widget_rows);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        JSONArray boards = boards(context);
        for (int id : ids) update(context, manager, id, boards);
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        update(context, manager, id, boards(context));
    }

    @Override public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor editor = settings(context).edit();
        for (int id : ids) editor.remove(id + ":board").remove(id + ":column").remove(id + ":collapsed").remove(id + ":transparency");
        editor.apply();
    }
}
