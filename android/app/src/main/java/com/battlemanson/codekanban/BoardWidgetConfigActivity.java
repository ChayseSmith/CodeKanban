package com.battlemanson.codekanban;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.Spinner;
import android.widget.TextView;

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

        if (choices.isEmpty()) {
            new AlertDialog.Builder(this).setTitle(R.string.board_widget_choose)
                    .setMessage(R.string.board_widget_no_boards).setPositiveButton(android.R.string.ok,(d,w)->finish())
                    .setOnCancelListener(d->finish()).show();
            return;
        }

        LinearLayout form=new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int padding=Math.round(16*getResources().getDisplayMetrics().density);
        form.setPadding(padding,padding,padding,padding);
        label(form,R.string.board_widget_choose);
        Spinner boardPicker=new Spinner(this);
        boardPicker.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,names));
        int selected=0;
        String savedBoard=BoardWidget.boardId(this,id);
        for(int i=0;i<choices.size();i++)if(savedBoard.equals(choices.get(i).optString("id")))selected=i;
        boardPicker.setSelection(selected);
        form.addView(boardPicker);
        label(form,R.string.board_widget_select_column);
        Spinner columnPicker=new Spinner(this);
        form.addView(columnPicker);
        List<String> columnIds=new ArrayList<>();
        int[] displayed={selected};
        fillColumns(columnPicker,columnIds,choices.get(selected),
                savedBoard.equals(choices.get(selected).optString("id"))?BoardWidget.columnId(this,id):"");
        boardPicker.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            @Override public void onNothingSelected(AdapterView<?> parent){}
            @Override public void onItemSelected(AdapterView<?> parent,View view,int position,long itemId){
                if(displayed[0]==position)return;
                displayed[0]=position;
                JSONObject chosen=choices.get(position);
                fillColumns(columnPicker,columnIds,chosen,
                        savedBoard.equals(chosen.optString("id"))?BoardWidget.columnId(BoardWidgetConfigActivity.this,id):"");
            }
        });

        TextView transparency=label(form,R.string.board_widget_transparency);
        SeekBar slider=new SeekBar(this);
        slider.setMax(100);
        slider.setProgress(BoardWidget.transparency(this,id));
        slider.setContentDescription(getString(R.string.board_widget_transparency_label));
        form.addView(slider);
        transparency.setText(getString(R.string.board_widget_transparency,slider.getProgress()));
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            @Override public void onProgressChanged(SeekBar seekBar,int value,boolean fromUser){
                transparency.setText(getString(R.string.board_widget_transparency,value));
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar){}
            @Override public void onStopTrackingTouch(SeekBar seekBar){}
        });
        new AlertDialog.Builder(this).setTitle(R.string.board_widget_configure).setView(form)
                .setNegativeButton(android.R.string.cancel,(d,w)->finish()).setOnCancelListener(d->finish())
                .setPositiveButton(R.string.board_widget_save,(d,w)->{
                    if(BoardWidget.isWidget(this,id)){
                        JSONObject board=choices.get(boardPicker.getSelectedItemPosition());
                        BoardWidget.configure(this,id,board.optString("id"),
                                columnIds.get(columnPicker.getSelectedItemPosition()),slider.getProgress());
                        setResult(RESULT_OK,result);
                    }
                    finish();
                }).show();
    }

    private TextView label(LinearLayout form,int resource){
        TextView label=new TextView(this);
        label.setText(resource);
        form.addView(label);
        return label;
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

    private void fillColumns(Spinner picker,List<String> ids,JSONObject board,String savedColumn) {
        ids.clear();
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
        picker.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,names));
        picker.setSelection(Math.max(0,ids.indexOf(savedColumn)));
    }
}
