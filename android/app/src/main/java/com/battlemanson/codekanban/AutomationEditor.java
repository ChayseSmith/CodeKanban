package com.battlemanson.codekanban;

import android.app.*;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.util.*;
import java.util.function.Consumer;

/** Native rule builder: repeatable conditions and actions, without requiring JSON editing. */
final class AutomationEditor {
    private static final String[] TRIGGER_LABELS={"Work item created","Work item updated","Work item moved to a column","Conditions become true (including age)","Button tapped","Button double-tapped","Button long-pressed","Work item swiped left","Work item swiped right","Long swipe left (swipe and hold)","Long swipe right (swipe and hold)"};
    private static final String[] FIELD_LABELS={"Column name","Previous column name","Item age (hours)","Column age (hours)","Title","Description","Labels","Priority","Story points","Difficulty","Due date overdue (true/false)","All tasks complete (true/false)","Recurring configured (true/false)","Work item tag","Column tag","Board tag","User preference","Formula"};
    private static final String[] OP_LABELS={"Equals","Does not equal","Contains","At least","At most","Has a value","Has no value"};
    private static final String[] PREFERENCE_OPS={"eq","ne","gte","lte","present","absent"};
    private static final String[] PREFERENCE_OP_LABELS={"Equals","Does not equal","At least","At most","Has a value","Has no value"};
    private static final String[] ACTION_LABELS={"Set card accent color","Clear card accent color","Complete all tasks","Reopen all tasks","Add reminder after minutes","Add label","Set priority","Set story points","Set difficulty","Reset column age to zero","Set column age (hours)","Reset item age to zero","Set item age (hours)","Set title","Set description","Set due date (YYYY-MM-DD)","Clear due date","Move to column","Move to archive","Move to next column","Move to previous column","Add tag to work item","Revoke tag from work item","Add tag to column","Revoke tag from column","Add tag to board","Revoke tag from board"};
    private final Activity activity;private final JSONObject data,rule;private final int ink,muted;private final Consumer<JSONObject> saved;
    private LinearLayout conditions,actions;private EditText name,buttonId,color;private Spinner scope,trigger,match,buttonSource;private CheckBox enabled;
    private final ArrayList<String> boardIds=new ArrayList<>();
    private final Map<String,ResourceTags.Tag> tags;
    private AutomationEditor(Activity activity,JSONObject data,JSONObject rule,int ink,int muted,Consumer<JSONObject> saved){this.activity=activity;this.data=data;this.rule=rule;this.ink=ink;this.muted=muted;this.saved=saved;this.tags=ResourceTags.catalog(data);}
    static void show(Activity activity,JSONObject data,JSONObject source,int ink,int muted,Consumer<JSONObject> saved){
        try{JSONObject rule=source==null?new JSONObject().put("id",UUID.randomUUID().toString()).put("name","").put("enabled",true).put("trigger","moved").put("match","all").put("conditions",new JSONArray()).put("actions",new JSONArray()):BoardTemplate.copy(source);
            new AutomationEditor(activity,data,rule,ink,muted,saved).open();
        }catch(JSONException e){new AlertDialog.Builder(activity).setMessage(e.getMessage()).setPositiveButton("OK",null).show();}
    }
    private int dp(int n){return (int)(n*activity.getResources().getDisplayMetrics().density+.5f);}
    private LinearLayout vertical(){LinearLayout l=new LinearLayout(activity);l.setOrientation(LinearLayout.VERTICAL);return l;}
    private TextView text(String value,int size,int color){TextView t=new TextView(activity);t.setText(value);t.setTextColor(color);t.setTextSize(size);t.setPadding(0,dp(8),0,dp(8));return t;}
    private void label(LinearLayout parent,String title){TextView t=text(title,16,ink);t.setTypeface(null,Typeface.BOLD);parent.addView(t);}
    private void button(LinearLayout parent,String title,Runnable action){Button b=new Button(activity);b.setText(title);b.setOnClickListener(v->action.run());parent.addView(b);}
    private Spinner spinner(LinearLayout parent,String[] options,int selected){Spinner s=new Spinner(activity);s.setAdapter(new ArrayAdapter<String>(activity,android.R.layout.simple_spinner_dropdown_item,options));s.setSelection(Math.max(0,selected));parent.addView(s);return s;}
    private EditText input(LinearLayout parent,String value,String hint){EditText edit=new EditText(activity);edit.setText(value);edit.setHint(hint);edit.setTextColor(ink);edit.setSingleLine();parent.addView(edit);return edit;}
    private static int index(String[] options,String value){int i=Arrays.asList(options).indexOf(value);return Math.max(0,i);}
    static String triggerLabel(String trigger){
        int position=Arrays.asList(AutomationEngine.TRIGGERS).indexOf(trigger);
        return position<0?trigger:TRIGGER_LABELS[position];
    }
    private String boardPath(JSONObject board){ArrayList<String> parts=new ArrayList<>();Set<String> seen=new HashSet<>();JSONArray boards=data.optJSONArray("boards");while(board!=null&&seen.add(board.optString("id"))){parts.add(board.optString("name"));String parent=board.optString("parent");board=null;if(boards!=null)for(int i=0;i<boards.length();i++)if(parent.equals(boards.optJSONObject(i).optString("id"))){board=boards.optJSONObject(i);break;}}Collections.reverse(parts);return android.text.TextUtils.join(" / ",parts);}
    private void open()throws JSONException{
        LinearLayout form=vertical();form.setPadding(dp(20),dp(12),dp(20),dp(16));ScrollView scroll=new ScrollView(activity);scroll.addView(form);
        name=input(form,rule.optString("name"),"Automation name");enabled=new CheckBox(activity);enabled.setText("Enabled");enabled.setTextColor(ink);enabled.setChecked(rule.optBoolean("enabled",true));form.addView(enabled);
        label(form,"Color");
        color=input(form,AutomationEngine.ruleColor(rule),"Default or #RRGGBB");
        ButtonFlowLayout swatches=new ButtonFlowLayout(activity);
        for(String hex:new String[]{"#6366F1","#0D9488","#D97706","#E11D48","#2563EB","#9333EA"}){
            Button swatch=new Button(activity);
            swatch.setText("●");
            swatch.setTextColor(Color.parseColor(hex));
            swatch.setContentDescription("Use color "+hex);
            swatch.setOnClickListener(v->color.setText(hex));
            swatches.addView(swatch);
        }
        form.addView(swatches,new LinearLayout.LayoutParams(-1,-2));
        button(form,"Use default color",()->color.setText(""));
        label(form,"Apply to");ArrayList<String> boards=new ArrayList<>();boards.add("All boards");boardIds.add("");JSONArray list=data.optJSONArray("boards");if(list!=null)for(int i=0;i<list.length();i++){JSONObject board=list.getJSONObject(i);boards.add(boardPath(board));boardIds.add(board.optString("id"));}
        String selectedScope=rule.optString("boardId");if(!boardIds.contains(selectedScope)){boards.add("Unavailable board (choose another)");boardIds.add(selectedScope);}
        scope=spinner(form,boards.toArray(new String[0]),boardIds.indexOf(selectedScope));
        label(form,"When");trigger=spinner(form,TRIGGER_LABELS,index(AutomationEngine.TRIGGERS,rule.optString("trigger")));
        LinearLayout buttonOptions=vertical();form.addView(buttonOptions);label(buttonOptions,"Button ID to match");buttonId=input(buttonOptions,rule.optString("buttonId"),"e.g. reset-colors");
        label(buttonOptions,"Button location");buttonSource=spinner(buttonOptions,new String[]{"Any location","Board","Column","Work item"},index(BoardButtons.SOURCES,rule.optString("buttonSource","any")));
        button(buttonOptions,"Choose an existing button",()->chooseButton());
        buttonOptions.addView(text("Board buttons target all items directly in that board. Column buttons target items in that column. Work-item buttons target that item only. Conditions narrow that set. IDs match exactly, including letter case.",13,muted));
        buttonOptions.setVisibility(rule.optString("trigger").startsWith("button")?View.VISIBLE:View.GONE);
        trigger.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onNothingSelected(android.widget.AdapterView<?> p){}public void onItemSelected(android.widget.AdapterView<?> p,View v,int n,long id){buttonOptions.setVisibility(AutomationEngine.TRIGGERS[n].startsWith("button")?View.VISIBLE:View.GONE);}});
        form.addView(text("Age rules are checked on saves, on opening the app and every minute while visible. Existing items start aging when this feature is first installed. Actions run in list order; they do not recursively trigger other rules.",13,muted));
        label(form,"Conditions");match=spinner(form,new String[]{"All conditions must match","Any condition may match"},rule.optString("match","all").equals("any")?1:0);
        conditions=vertical();form.addView(conditions);button(form,"+ Add condition",()->condition(null,-1));
        label(form,"Actions");actions=vertical();form.addView(actions);button(form,"+ Add action",()->action(null,-1));
        form.addView(text("Column names match exactly, ignoring letter case. Board scope applies to that board only. Colors add an accent border. Automated reminders use normal notifications on the device running the automation; configure full-screen alarms in the work item afterwards.",13,muted));
        render();AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("Automation").setView(scroll).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();
        dialog.setOnShowListener(d->{dialog.getWindow().setLayout(activity.getResources().getDisplayMetrics().widthPixels-dp(24),activity.getResources().getDisplayMetrics().heightPixels-dp(72));dialog.getButton(-1).setOnClickListener(v->{try{
            String hex=color.getText().toString().trim();
            if(!hex.isEmpty()&&!hex.matches("#[0-9a-fA-F]{6}")){color.setError("Enter a hex color such as #6366F1.");return;}
            if(hex.isEmpty())rule.remove("color");else rule.put("color",hex);
            rule.put("name",name.getText().toString().trim()).put("enabled",enabled.isChecked()).put("boardId",boardIds.get(scope.getSelectedItemPosition())).put("trigger",AutomationEngine.TRIGGERS[trigger.getSelectedItemPosition()]).put("match",match.getSelectedItemPosition()==1?"any":"all");if(rule.optString("trigger").startsWith("button"))rule.put("buttonId",buttonId.getText().toString().trim()).put("buttonSource",BoardButtons.SOURCES[buttonSource.getSelectedItemPosition()]);AutomationEngine.validate(rule);saved.accept(rule);dialog.dismiss();
        }catch(Exception e){new AlertDialog.Builder(activity).setTitle("Check automation").setMessage(e.getMessage()).setPositiveButton("OK",null).show();}});});dialog.show();
    }
    private void chooseButton(){
        try{ArrayList<String> names=new ArrayList<>(),ids=new ArrayList<>(),sources=new ArrayList<>();JSONArray boards=data.getJSONArray("boards");String selected=boardIds.get(scope.getSelectedItemPosition());
            for(int b=0;b<boards.length();b++){JSONObject board=boards.getJSONObject(b);if(!selected.isEmpty()&&!selected.equals(board.optString("id")))continue;
                addButtons(board,boardPath(board)+" · Board","board",names,ids,sources);JSONArray columns=board.getJSONArray("columns");for(int c=0;c<columns.length();c++)addButtons(columns.getJSONObject(c),boardPath(board)+" · "+columns.getJSONObject(c).optString("name"),"column",names,ids,sources);
                for(WorkItemRelations.Entry entry:WorkItemRelations.entries(board))addButtons(entry.card,boardPath(board)+" · "+entry.card.optString("title"),"item",names,ids,sources);
            }
            if(names.isEmpty()){new AlertDialog.Builder(activity).setMessage("Create a board, column or work-item button first, or enter its ID here.").setPositiveButton("OK",null).show();return;}
            new AlertDialog.Builder(activity).setTitle("Choose button ID and location").setItems(names.toArray(new String[0]),(d,n)->{buttonId.setText(ids.get(n));buttonSource.setSelection(index(BoardButtons.SOURCES,sources.get(n)));}).setNegativeButton("Cancel",null).show();
        }catch(JSONException e){new AlertDialog.Builder(activity).setMessage(e.getMessage()).setPositiveButton("OK",null).show();}
    }
    private void addButtons(JSONObject owner,String location,String source,List<String> names,List<String> ids,List<String> sources)throws JSONException{JSONArray buttons=owner.optJSONArray("buttons");if(buttons==null)return;for(int i=0;i<buttons.length();i++){JSONObject b=buttons.getJSONObject(i);names.add(b.optString("label")+" ["+b.optString("id")+"] · "+location);ids.add(b.optString("id"));sources.add(source);}}
    private void render(){try{
        conditions.removeAllViews();JSONArray cs=rule.getJSONArray("conditions");if(cs.length()==0)conditions.addView(text("No conditions: match every work item in scope.",14,muted));
        for(int i=0;i<cs.length();i++){final int n=i;JSONObject c=cs.getJSONObject(i);TextView row=text(conditionSummary(c),15,ink);conditions.addView(row);row.setOnClickListener(v->condition(c,n));}
        actions.removeAllViews();JSONArray as=rule.getJSONArray("actions");if(as.length()==0)actions.addView(text("Add an action to finish this rule.",14,muted));
        for(int i=0;i<as.length();i++){final int n=i;JSONObject a=as.getJSONObject(i);TextView row=text((i+1)+". "+ACTION_LABELS[index(AutomationEngine.ACTIONS,a.optString("type"))]+(a.optString("value").isEmpty()?"":": "+(AutomationEngine.tagAction(a.optString("type"))==null?a.optString("value"):tagName(a.optString("value")))),15,ink);actions.addView(row);row.setOnClickListener(v->action(a,n));}
    }catch(JSONException e){throw new IllegalStateException(e);}}
    private String conditionSummary(JSONObject condition) {
        String field=condition.optString("field"), op=condition.optString("op"), value=condition.optString("value");
        if(field.equals("formula"))return "Formula · "+value;
        String label=FIELD_LABELS[index(AutomationEngine.FIELDS,field)]+" "+OP_LABELS[index(AutomationEngine.OPS,op)].toLowerCase(Locale.ROOT);
        return AutomationEngine.presenceOperator(op)?label:label+" "+(AutomationEngine.tagField(field)==null?value:tagName(value));
    }

    private void condition(JSONObject source,int position){
        LinearLayout form=vertical();form.setPadding(dp(20),dp(10),dp(20),dp(12));Spinner field=spinner(form,FIELD_LABELS,index(AutomationEngine.FIELDS,source==null?"column":source.optString("field"))),op=spinner(form,Arrays.copyOf(OP_LABELS,5),index(AutomationEngine.OPS,source==null||"userPreference".equals(source.optString("field"))?"eq":source.optString("op")));
        Spinner preferenceOp=spinner(form,PREFERENCE_OP_LABELS,index(PREFERENCE_OPS,source==null?"eq":source.optString("op")));
        boolean existingFormula=source!=null&&"formula".equals(source.optString("field"));
        EditText value=input(form,source==null||existingFormula?"":source.optString("value"),"Comparison value");
        EditText formula=input(form,existingFormula?source.optString("value"):"","Enter a true/false formula");
        formula.setSingleLine(false);
        formula.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        formula.setMinLines(2);
        TextView formulaHelp=text("Examples\nthis.user_preference >= 5\nthis.column not in [\"Completed\", \"Intend\"]\nthis.board.name == \"Projects\"\nthis.tasks[0].done == true\nany(this.children, it.priority >= 3)\n\nUse .length for lists, exists(this.due) to check for a property, and and/or to combine checks. Use double quotes around text.",13,muted);
        form.addView(formulaHelp);
        String[] conditionTag={source!=null&&AutomationEngine.tagField(source.optString("field"))!=null?source.optString("value"):""};
        Button tag=tagPicker(conditionTag[0],id->conditionTag[0]=id);
        Spinner tagOp=spinner(form,new String[]{"Has tag","Does not have tag"},source!=null&&"ne".equals(source.optString("op"))?1:0);
        form.addView(tag);
        int columnButtonIndex=form.getChildCount();
        button(form,"Choose a column name",()->{try{Set<String> names=new LinkedHashSet<>();JSONArray boards=data.getJSONArray("boards");String boardId=boardIds.get(scope.getSelectedItemPosition());for(int b=0;b<boards.length();b++){JSONObject board=boards.getJSONObject(b);if(!boardId.isEmpty()&&!boardId.equals(board.optString("id")))continue;JSONArray columns=board.getJSONArray("columns");for(int c=0;c<columns.length();c++)names.add(columns.getJSONObject(c).optString("name"));}String[] options=names.toArray(new String[0]);new AlertDialog.Builder(activity).setTitle("Column name").setItems(options,(d,n)->{op.setSelection(0);value.setText(options[n]);}).setNegativeButton("Cancel",null).show();}catch(JSONException e){value.setError(e.getMessage());}});
        Runnable showConditionInputs=()->{
            String selected=AutomationEngine.FIELDS[field.getSelectedItemPosition()];
            boolean tagged=AutomationEngine.tagField(selected)!=null, expression=selected.equals("formula");
            boolean preference=selected.equals("userPreference");
            boolean presence=preference&&AutomationEngine.presenceOperator(PREFERENCE_OPS[preferenceOp.getSelectedItemPosition()]);
            tag.setVisibility(tagged?View.VISIBLE:View.GONE);
            tagOp.setVisibility(tagged?View.VISIBLE:View.GONE);
            value.setVisibility(tagged||expression||presence?View.GONE:View.VISIBLE);
            op.setVisibility(tagged||expression||preference?View.GONE:View.VISIBLE);
            preferenceOp.setVisibility(preference?View.VISIBLE:View.GONE);
            formula.setVisibility(expression?View.VISIBLE:View.GONE);
            formulaHelp.setVisibility(expression?View.VISIBLE:View.GONE);
            form.getChildAt(columnButtonIndex).setVisibility(selected.equals("column")||selected.equals("previousColumn")?View.VISIBLE:View.GONE);
        };
        AdapterView.OnItemSelectedListener conditionInputs=new AdapterView.OnItemSelectedListener(){
            @Override public void onItemSelected(AdapterView<?> parent,View view,int index,long id){showConditionInputs.run();}
            @Override public void onNothingSelected(AdapterView<?> parent){}
        };
        field.setOnItemSelectedListener(conditionInputs);
        preferenceOp.setOnItemSelectedListener(conditionInputs);
        showConditionInputs.run();
        form.addView(text("For stale work items: Column age At least 48 hours (2 days). Column age resets to zero on every move, including returning to a previous column or moving to another board. Ordinary edits do not reset it. Use Conditions become true to check as time passes. Tap a condition or action to edit or remove it.",13,muted));
        ScrollView scroll=new ScrollView(activity);
        scroll.addView(form);
        AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("Condition").setView(scroll).setNegativeButton("Cancel",null).setNeutralButton(position<0?null:"Remove",(d,w)->{rule.optJSONArray("conditions").remove(position);render();}).setPositiveButton("Done",null).create();
        dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{
            String selected=AutomationEngine.FIELDS[field.getSelectedItemPosition()];
            boolean tagged=AutomationEngine.tagField(selected)!=null, expression=selected.equals("formula");
            if(tagged&&conditionTag[0].isEmpty()){tag.setError("Choose a tag");return;}
            try{
                String operator=expression?"eq":tagged?(tagOp.getSelectedItemPosition()==0?"eq":"ne"):
                        selected.equals("userPreference")?PREFERENCE_OPS[preferenceOp.getSelectedItemPosition()]:
                        AutomationEngine.OPS[op.getSelectedItemPosition()];
                String comparison=expression?formula.getText().toString().trim():tagged?conditionTag[0]:
                        AutomationEngine.presenceOperator(operator)?"":value.getText().toString();
                if(expression)AutomationFormula.validate(comparison);
                JSONObject condition=new JSONObject().put("field",selected).put("op",operator).put("value",comparison);
                JSONArray cs=rule.getJSONArray("conditions");
                if(position<0)cs.put(condition);else cs.put(position,condition);
                render();dialog.dismiss();
            }catch(JSONException e){(expression?formula:value).setError(e.getMessage());}
        }));
        dialog.show();
    }
    private String tagName(String id) {
        ResourceTags.Tag tag=tags.get(id);
        return tag==null?"Unavailable tag":tag.name();
    }
    private Button tagPicker(String initial,Consumer<String> selected) {
        Button button=new Button(activity);
        button.setText(initial.isEmpty()?"Choose tag":tagName(initial));
        button.setOnClickListener(v->{
            List<ResourceTags.Tag> choices=new ArrayList<>(tags.values());
            String[] names=choices.stream().map(ResourceTags.Tag::name).toArray(String[]::new);
            AlertDialog.Builder picker=new AlertDialog.Builder(activity).setTitle("Choose tag").setNegativeButton("Cancel",null);
            if(choices.isEmpty())picker.setMessage("Create a tag in the Tags tab first.");
            else picker.setItems(names,(d,index)->{
                ResourceTags.Tag tag=choices.get(index);
                button.setText(tag.name());
                button.setError(null);
                selected.accept(tag.id());
            });
            picker.show();
        });
        return button;
    }
    private static boolean actionNeedsValue(String type) {
        return !AutomationEngine.ARCHIVE.equals(type) && !AutomationEngine.MOVE_NEXT_COLUMN.equals(type)
                && !AutomationEngine.MOVE_PREVIOUS_COLUMN.equals(type);
    }
    private void action(JSONObject source,int position){
        LinearLayout form=vertical();form.setPadding(dp(20),dp(10),dp(20),dp(12));Spinner type=spinner(form,ACTION_LABELS,index(AutomationEngine.ACTIONS,source==null?"completeTasks":source.optString("type")));
        EditText value=input(form,source==null?"":source.optString("value"),"Column name, color, hours, minutes, text or date");
        String[] chosenTag={source!=null&&AutomationEngine.tagAction(source.optString("type"))!=null?source.optString("value"):""};
        Button tag=tagPicker(chosenTag[0],id->chosenTag[0]=id);
        form.addView(tag);
        Runnable showValue = () -> {
            String action=AutomationEngine.ACTIONS[type.getSelectedItemPosition()];
            boolean tagged=AutomationEngine.tagAction(action)!=null;
            tag.setVisibility(tagged?View.VISIBLE:View.GONE);
            value.setVisibility(!tagged&&actionNeedsValue(action)?View.VISIBLE:View.GONE);
        };
        type.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int index, long id) { showValue.run(); }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
        showValue.run();
        form.addView(text("Reset column age restarts its stale timer at zero. Set age uses hours, including decimals (0.5 = 30 minutes). Reset age, clear color, clear due date and complete/reopen tasks need no value. Move to column uses a unique column name on the current board. Next and previous use the order of columns on the board. Move to archive ends automation processing for that item. Color: #EF4444. Reminder delay: minutes. Due date: YYYY-MM-DD. Add Clear card accent color and Reset column age to the same button rule to clear staleness until it ages again.",13,muted));
        AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("Action").setView(form).setNegativeButton("Cancel",null).setNeutralButton(position<0?null:"Remove",(d,w)->{rule.optJSONArray("actions").remove(position);render();}).setPositiveButton("Done",null).create();
        dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{try{String selected=AutomationEngine.ACTIONS[type.getSelectedItemPosition()];if(AutomationEngine.tagAction(selected)!=null&&chosenTag[0].isEmpty()){tag.setError("Choose a tag");return;}JSONObject a=new JSONObject().put("type",selected).put("value",AutomationEngine.tagAction(selected)!=null?chosenTag[0]:actionNeedsValue(selected)?value.getText().toString().trim():"");JSONArray as=rule.getJSONArray("actions");if(position<0)as.put(a);else as.put(position,a);render();dialog.dismiss();}catch(JSONException e){value.setError(e.getMessage());}}));dialog.show();
    }
}
