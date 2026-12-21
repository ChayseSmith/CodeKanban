package com.battlemanson.codekanban;

import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Color;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

public final class BoardWidgetRows extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent intent) {
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        return new Rows(id);
    }

    private final class Rows implements RemoteViewsFactory {
        private final int id;
        private volatile List<RemoteViews> rows = java.util.Collections.emptyList();

        Rows(int id) { this.id = id; }

        @Override public void onCreate() {}
        @Override public void onDestroy() {}
        @Override public int getCount() { return rows.size(); }
        @Override public int getViewTypeCount() { return 2; }
        @Override public boolean hasStableIds() { return false; }
        @Override public long getItemId(int position) { return position; }
        @Override public RemoteViews getLoadingView() { return null; }

        @Override public RemoteViews getViewAt(int position) {
            List<RemoteViews> snapshot = rows;
            return position >= 0 && position < snapshot.size() ? snapshot.get(position) : null;
        }

        @Override public void onDataSetChanged() {
            List<RemoteViews> next = new ArrayList<>();
            String boardId = BoardWidget.boardId(BoardWidgetRows.this, id);
            String selectedColumn = BoardWidget.columnId(BoardWidgetRows.this, id);
            JSONObject data = BoardWidget.workspace(BoardWidgetRows.this);
            JSONObject board = boardId.isEmpty() ? null : BoardWidget.find(BoardWidget.array(data,"boards"), boardId);
            JSONArray columns = BoardWidget.array(board, "columns");
            Set<String> collapsed = BoardWidget.collapsed(BoardWidgetRows.this, id);
            int transparency = BoardWidget.transparency(BoardWidgetRows.this,id);
            JSONObject shared = board == null ? null : board.optJSONObject("_shared");
            boolean writable = shared == null || BoardPermissions.writable(shared.optString("role"));
            JSONObject scope = selectedColumn.isEmpty() ? board : BoardWidget.find(columns,selectedColumn);
            JSONArray buttons = BoardWidget.array(scope,"buttons");
            for (int i=0; i<buttons.length(); i++) {
                JSONObject button=buttons.optJSONObject(i);
                if(button==null)continue;
                String buttonId=button.optString("id");
                String source=selectedColumn.isEmpty()?"board":"column";
                String tint=AutomationEngine.buttonColor(data.optJSONArray("automations"),boardId,source,buttonId);
                int color=tint.isEmpty()?0xFFDBD6FF:Color.parseColor(tint);
                Intent click=writable?new Intent().setAction(BoardWidget.PRESS_BUTTON)
                        .putExtra(BoardWidget.BOARD,boardId).putExtra(BoardWidget.COLUMN,selectedColumn)
                        .putExtra(BoardWidget.BUTTON,buttonId):null;
                String label=button.optString("label");
                RemoteViews buttonRow=row(label,color,12,click,transparency);
                if(writable)buttonRow.setContentDescription(R.id.widget_row,getString(R.string.board_widget_run_button,label));
                next.add(buttonRow);
            }
            for (int index = 0; index < columns.length(); index++) {
                JSONObject column = columns.optJSONObject(index);
                if (column == null) continue;
                String columnId = column.optString("id");
                if (columnId.isEmpty() || (!selectedColumn.isEmpty() && !selectedColumn.equals(columnId))) continue;
                JSONArray cards = BoardWidget.array(column, "cards");
                boolean closed = collapsed.contains(columnId);
                String heading = getString(R.string.board_widget_column_count, column.optString("name"), cards.length());
                RemoteViews header = new RemoteViews(getPackageName(), R.layout.board_widget_column_header);
                BoardWidget.applyTransparency(header,R.id.widget_column_background,transparency);
                header.setInt(R.id.widget_column_accent, "setColorFilter", columnColor(column));
                Intent click = new Intent().putExtra(BoardWidget.BOARD, boardId).putExtra(BoardWidget.COLUMN, columnId);
                header.setTextViewText(R.id.widget_column_heading, (closed ? "▸  " : "▾  ") + heading);
                header.setOnClickFillInIntent(R.id.widget_column_heading, click);
                header.setViewVisibility(R.id.widget_new_item, writable ? android.view.View.VISIBLE : android.view.View.GONE);
                if (writable) header.setOnClickFillInIntent(R.id.widget_new_item,
                        new Intent(click).setAction(BoardWidget.NEW_ITEM));
                next.add(header);
                if (closed) continue;
                if (cards.length() == 0) next.add(row(getString(R.string.board_widget_no_items), 0xFFD3DCEB, 24, null, transparency));
                for (int i = 0; i < cards.length(); i++) {
                    JSONObject card = cards.optJSONObject(i);
                    if (card == null || card.optString("id").isEmpty()) continue;
                    next.add(row(card.optString("title"), 0xFFF1F5F9, 24,
                            new Intent().putExtra(BoardWidget.BOARD, boardId).putExtra(BoardWidget.COLUMN, columnId)
                                    .putExtra(BoardWidget.ITEM, card.optString("id")), transparency));
                }
            }
            rows = next;
        }

        private int columnColor(JSONObject column) {
            try {
                return Color.parseColor(column.optString("color"));
            } catch (IllegalArgumentException invalid) {
                return 0xFFB3A8FF;
            }
        }

        private RemoteViews row(String title, int textColor, int indent, Intent click, int transparency) {
            RemoteViews view = new RemoteViews(getPackageName(), R.layout.board_widget_row);
            view.setTextViewText(R.id.widget_row, title);
            view.setTextColor(R.id.widget_row, textColor);
            BoardWidget.applyTransparency(view,R.id.widget_row_background,transparency);

            float density = getResources().getDisplayMetrics().density;
            view.setViewPadding(R.id.widget_row, Math.round(indent * density), 0, Math.round(12 * density), 0);
            if (click != null) view.setOnClickFillInIntent(R.id.widget_row, click);
            return view;
        }
    }
}
