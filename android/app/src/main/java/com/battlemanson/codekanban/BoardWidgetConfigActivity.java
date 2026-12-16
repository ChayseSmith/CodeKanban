package com.battlemanson.codekanban;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class BoardWidgetConfigActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        Intent result = new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        setResult(RESULT_CANCELED, result);
        if (!BoardWidget.isWidget(this, id)) {
            finish();
            return;
        }

        JSONArray boards = BoardWidget.boards(this);
        List<JSONObject> choices = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (int i = 0; i < boards.length(); i++) {
            JSONObject board = boards.optJSONObject(i);
            if (board == null || board.optString("id").isEmpty()) continue;
            choices.add(board);
            names.add(boardName(boards, board));
        }

        AlertDialog.Builder dialog = new AlertDialog.Builder(this).setTitle(R.string.board_widget_choose)
                .setNegativeButton(android.R.string.cancel, (d, which) -> finish()).setOnCancelListener(d -> finish());
        if (choices.isEmpty()) dialog.setMessage(R.string.board_widget_no_boards);
        else dialog.setItems(names.toArray(new String[0]), (d, which) -> chooseColumn(id, result, choices.get(which)));
        dialog.show();
    }

    private String boardName(JSONArray boards, JSONObject board) {
        String name = board.optString("name");
        java.util.Set<String> seen = new java.util.HashSet<>();
        seen.add(board.optString("id"));
        String parent = board.optString("parent");
        while (!parent.isEmpty() && seen.add(parent)) {
            JSONObject ancestor = BoardWidget.find(boards, parent);
            if (ancestor == null) break;
            name = ancestor.optString("name") + " / " + name;
            parent = ancestor.optString("parent");
        }
        return name;
    }

    private void chooseColumn(int id, Intent result, JSONObject board) {
        List<String> ids = new ArrayList<>();
        List<String> names = new ArrayList<>();
        ids.add("");
        names.add(getString(R.string.board_widget_all_columns));
        JSONArray columns = BoardWidget.array(board, "columns");
        for (int i = 0; i < columns.length(); i++) {
            JSONObject column = columns.optJSONObject(i);
            if (column == null || column.optString("id").isEmpty()) continue;
            ids.add(column.optString("id"));
            names.add(column.optString("name"));
        }
        new AlertDialog.Builder(this).setTitle(R.string.board_widget_select_column).setItems(names.toArray(new String[0]),
                (d, which) -> {
                    if (BoardWidget.isWidget(this, id)) {
                        BoardWidget.configure(this, id, board.optString("id"), ids.get(which));
                        setResult(RESULT_OK, result);
                    }
                    finish();
                }).setNegativeButton(android.R.string.cancel, (d, which) -> finish())
                .setOnCancelListener(d -> finish()).show();
    }
}
