package com.battlemanson.codekanban;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.Set;

public final class BoardWidgetActionActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        handle(getIntent());
        finish();
    }

    private void handle(Intent click) {
        int id = click.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!BoardWidget.isWidget(this, id)) return;
        if (BoardWidget.COLLAPSE_ALL.equals(click.getAction())) {
            BoardWidget.collapseAll(this, id);
            return;
        }
        String boardId = BoardWidget.boardId(this, id);
        String selectedColumn = BoardWidget.columnId(this, id);
        String columnId = click.getStringExtra(BoardWidget.COLUMN);
        if (boardId.isEmpty() || !boardId.equals(click.getStringExtra(BoardWidget.BOARD))
                || columnId == null || (!selectedColumn.isEmpty() && !selectedColumn.equals(columnId))) return;
        if (BoardWidget.PRESS_BUTTON.equals(click.getAction())) {
            if (!selectedColumn.equals(columnId)||ViewAs.active())return;
            String buttonId=click.getStringExtra(BoardWidget.BUTTON);
            if(buttonId==null||!BoardButtons.validId(buttonId))return;
            BoardButtons.Event event=new BoardButtons.Event(boardId,columnId.isEmpty()?"board":"column",
                    columnId.isEmpty()?boardId:columnId,buttonId,"tap");
            try {
                if(MainActivity.runWidgetButton(this,event))
                    Toast.makeText(this,R.string.board_widget_automation_applied,Toast.LENGTH_SHORT).show();
            } catch(Exception error) {
                android.util.Log.w("CodeKanbanWidget","Could not run widget button",error);
                Toast.makeText(this,R.string.board_widget_automation_failed,Toast.LENGTH_SHORT).show();
            }
            return;
        }
        JSONObject board = BoardWidget.find(BoardWidget.boards(this), boardId);
        JSONObject column = BoardWidget.find(BoardWidget.array(board, "columns"), columnId);
        if (column == null) return;

        String cardId = click.getStringExtra(BoardWidget.ITEM);
        boolean creating = BoardWidget.NEW_ITEM.equals(click.getAction());
        if (!creating && cardId == null) {
            Set<String> collapsed = BoardWidget.collapsed(this, id);
            if (!collapsed.remove(columnId)) collapsed.add(columnId);
            BoardWidget.setCollapsed(this, id, collapsed);
            return;
        }
        if (ViewAs.active()) {
            Toast.makeText(this, R.string.board_widget_view_as, Toast.LENGTH_LONG).show();
            return;
        }
        if (!creating && BoardWidget.find(BoardWidget.array(column, "cards"), cardId) == null) {
            Toast.makeText(this, R.string.board_widget_item_missing, Toast.LENGTH_SHORT).show();
            return;
        }
        startActivity(new Intent(this, MainActivity.class).setAction(creating ? BoardWidget.NEW_ITEM : BoardWidget.OPEN_ITEM)
                .putExtra(BoardWidget.BOARD, boardId).putExtra(BoardWidget.COLUMN, columnId).putExtra(BoardWidget.ITEM, cardId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }
}
