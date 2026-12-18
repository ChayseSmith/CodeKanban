package com.battlemanson.codekanban;

import android.app.*;
import android.content.Context;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

/** Native query controls; only the results redraw during typing, preserving keyboard/focus. */
final class WorkItemQueryControls {
    private final Activity activity;private final WorkItemQuery query;private final Runnable changed;private final LinearLayout body;private final TextView heading;private final int ink,muted;private boolean expanded;
    private final Map<String,String> boardChoices;
    private final java.util.function.Consumer<WorkItemQuery.Sort> saveSort;

    WorkItemQueryControls(Activity activity,LinearLayout parent,WorkItemQuery query,boolean expanded,Runnable changed,java.util.function.Consumer<Boolean> expansion,int ink,int muted,Map<String,String> boardChoices,java.util.function.Consumer<WorkItemQuery.Sort> saveSort){this.activity=activity;this.query=query;this.changed=changed;this.expanded=expanded;this.ink=ink;this.muted=muted;this.boardChoices=boardChoices;this.saveSort=saveSort;
        heading=new TextView(activity);heading.setTextColor(ink);heading.setTextSize(16);heading.setTypeface(null,1);heading.setPadding(dp(12),dp(14),dp(12),dp(14));heading.setMinHeight(dp(48));heading.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);heading.setFocusable(true);parent.addView(heading);body=new LinearLayout(activity);body.setOrientation(LinearLayout.VERTICAL);body.setPadding(dp(12),0,dp(12),dp(12));parent.addView(body);heading.setOnClickListener(v->{this.expanded=!this.expanded;expansion.accept(this.expanded);summary();});render();}
    private int dp(int size){return Math.round(size*activity.getResources().getDisplayMetrics().density);}
    private void summary(){heading.setText((expanded?"▾  ":"▸  ")+"Search, filter, and sort"+(query.active()?" (active)":""));heading.setContentDescription((expanded?"Collapse":"Expand")+" Search, filter, and sort"+(query.active()?", active":""));body.setVisibility(expanded?View.VISIBLE:View.GONE);}
    private void change(){summary();changed.run();}
    private void sortChanged(){if(saveSort!=null)saveSort.accept(query.order());change();}

    static String[] sortChoices(){
        String[] choices=new String[WorkItemQuery.LABELS.length+1];
        choices[0]="Board order";
        System.arraycopy(WorkItemQuery.LABELS,0,choices,1,WorkItemQuery.LABELS.length);
        return choices;
    }
    static int sortIndex(String field){return field.isEmpty()?0:index(WorkItemQuery.FIELDS,field)+1;}
    static String sortField(int index){return index==0?"":WorkItemQuery.FIELDS[index-1];}

    private void chooseParentBoards(){
        List<String> ids=new ArrayList<>(boardChoices.keySet());
        if(ids.isEmpty())return;
        Set<String> selected=new LinkedHashSet<>(query.parentBoards);
        boolean[] checked=new boolean[ids.size()];
        for(int i=0;i<ids.size();i++)checked[i]=selected.contains(ids.get(i));
        new AlertDialog.Builder(activity).setTitle("Parent boards and their child boards")
                .setMultiChoiceItems(boardChoices.values().toArray(new String[0]),checked,(dialog,i,on)->{
                    if(on)selected.add(ids.get(i));else selected.remove(ids.get(i));
                }).setNegativeButton("Cancel",null).setPositiveButton("Apply",(dialog,which)->{
                    query.parentBoards.clear();
                    query.parentBoards.addAll(selected);
                    render();
                    change();
                }).show();
    }

    private String filterValue(WorkItemQuery.Rule rule){
        if(rule.field.equals("tags")&&(rule.operator.equals("eq")||rule.operator.equals("ne"))){
            ResourceTags.Tag tag=query.tags.get(rule.value);
            return tag==null?"Unavailable tag":tag.name();
        }
        return rule.value;
    }

    private static String comparisonLabel(String operator){return operator.equals("ne")?"Does not have tag":WorkItemQuery.comparison(operator);}
    private void label(LinearLayout parent,String label){TextView text=new TextView(activity);text.setText(label);text.setTextColor(muted);text.setPadding(0,dp(10),0,dp(4));parent.addView(text);}
    private void button(LinearLayout parent,String label,Runnable action){Button button=new Button(activity);button.setText(label);button.setAllCaps(false);button.setOnClickListener(v->action.run());parent.addView(button);}
    private Spinner spinner(LinearLayout parent,String label,String[] choices,int initial,java.util.function.IntConsumer change){label(parent,label);Spinner spinner=new Spinner(activity);spinner.setAdapter(new ArrayAdapter<String>(activity,android.R.layout.simple_spinner_dropdown_item,choices));spinner.setSelection(initial);parent.addView(spinner);spinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){int previous=initial;public void onNothingSelected(AdapterView<?> p){}public void onItemSelected(AdapterView<?> p,View v,int position,long id){if(position!=previous){previous=position;change.accept(position);}}});return spinner;}
    private static int index(String[] array,String value){for(int i=0;i<array.length;i++)if(array[i].equals(value))return i;return 0;}
    private void render(){body.removeAllViews();label(body,"Search all work item fields");EditText search=new EditText(activity);search.setSingleLine();search.setInputType(InputType.TYPE_CLASS_TEXT);search.setHint("Search board work items");search.setText(query.search);body.addView(search);search.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int start,int count,int after){}public void afterTextChanged(Editable s){}public void onTextChanged(CharSequence s,int start,int before,int count){query.search=s.toString();change();}});
        if(boardChoices!=null)button(body,query.parentBoards.isEmpty()?"Parent boards: All":"Parent boards: "+query.parentBoards.size()+" selected",this::chooseParentBoards);
        for(int i=0;i<query.rules.size();i++){final int position=i;WorkItemQuery.Rule rule=query.rules.get(i);button(body,WorkItemQuery.label(rule.field)+" · "+comparisonLabel(rule.operator)+(needsValue(rule.operator)?" · "+filterValue(rule):""),()->edit(position));button(body,"Remove filter "+(i+1),()->{query.rules.remove(position);render();change();});}
        if(!query.rules.isEmpty())label(body,"All filters must match.");button(body,"Add filter",()->edit(-1));int selected=sortIndex(query.sort);
        final Spinner[] direction={null};
        spinner(body,"Sort by",sortChoices(),selected,i->{query.sort=sortField(i);if(direction[0]!=null)direction[0].setEnabled(!query.sort.isEmpty());sortChanged();});
        direction[0]=spinner(body,"Sort direction",new String[]{"Ascending","Descending"},query.direction.equals("desc")?1:0,i->{query.direction=i==0?"asc":"desc";sortChanged();});
        direction[0].setEnabled(!query.sort.isEmpty());
        if(saveSort!=null)button(body,"Use default sort",()->{saveSort.accept(null);render();change();});
        button(body,"Clear search and filters",()->{query.clearFilters();render();change();});
        summary();
    }
    private static boolean needsValue(String operator){return !operator.equals("empty")&&!operator.equals("filled")&&!operator.equals("overdue");}
    private void edit(int position){WorkItemQuery.Rule original=position<0?new WorkItemQuery.Rule("priority","eq",""):query.rules.get(position);WorkItemQuery.Rule draft=new WorkItemQuery.Rule(original.field,original.operator,original.value);LinearLayout form=new LinearLayout(activity);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(16),0,dp(16),dp(16));LinearLayout comparisons=new LinearLayout(activity);comparisons.setOrientation(LinearLayout.VERTICAL);
        spinner(form,"Filter field",WorkItemQuery.LABELS,index(WorkItemQuery.FIELDS,draft.field),i->{draft.field=WorkItemQuery.FIELDS[i];draft.operator=draft.field.equals("tags")&&query.tags.isEmpty()?"empty":"eq";draft.value="";ruleComparison(comparisons,draft);});form.addView(comparisons);ruleComparison(comparisons,draft);ScrollView scroll=new ScrollView(activity);scroll.addView(form);new AlertDialog.Builder(activity).setTitle(position<0?"Add filter":"Edit filter").setView(scroll).setNegativeButton("Cancel",null).setPositiveButton("Apply",(dialog,which)->{if(position<0)query.rules.add(draft);else query.rules.set(position,draft);render();change();}).show();
    }
    private void ruleComparison(LinearLayout parent,WorkItemQuery.Rule draft){parent.removeAllViews();List<String> ops=new ArrayList<>(),names=new ArrayList<>();for(int i=0;i<WorkItemQuery.OPERATORS.length;i++){String op=WorkItemQuery.OPERATORS[i];if(draft.field.equals("tags")&&(op.equals("gte")||op.equals("lte")||op.equals("eq")&&query.tags.isEmpty()))continue;if(op.equals("overdue")&&!draft.field.equals("dueDate"))continue;ops.add(op);names.add(op.equals("empty")&&draft.field.equals("dueDate")?"No due date":op.equals("eq")&&draft.field.equals("tags")?"Has tag":WorkItemQuery.COMPARISONS[i]);}
        if(draft.field.equals("tags")&&!query.tags.isEmpty()){ops.add("ne");names.add("Does not have tag");}
        if(!ops.contains(draft.operator))draft.operator=ops.get(0);
        LinearLayout value=new LinearLayout(activity);value.setOrientation(LinearLayout.VERTICAL);spinner(parent,"Comparison",names.toArray(new String[0]),ops.indexOf(draft.operator),i->{draft.operator=ops.get(i);if(draft.field.equals("tags"))draft.value="";ruleValue(value,draft);});parent.addView(value);ruleValue(value,draft);}
    private void ruleValue(LinearLayout parent,WorkItemQuery.Rule draft){parent.removeAllViews();if(!needsValue(draft.operator))return;
        if(draft.field.equals("tags")&&(draft.operator.equals("eq")||draft.operator.equals("ne"))&&!query.tags.isEmpty()){
            List<ResourceTags.Tag> choices=new ArrayList<>(query.tags.values());
            int selected=0;
            for(int i=0;i<choices.size();i++)if(choices.get(i).id().equals(draft.value)){selected=i;break;}
            draft.value=choices.get(selected).id();
            String[] names=choices.stream().map(ResourceTags.Tag::name).toArray(String[]::new);
            spinner(parent,"Tag",names,selected,i->draft.value=choices.get(i).id());
            return;
        }
        label(parent,"Filter value");EditText input=new EditText(activity);input.setSingleLine();boolean date=draft.field.equals("dueDate")&&!draft.operator.equals("contains");input.setInputType(WorkItemQuery.numeric(draft.field)&&!draft.operator.equals("contains")?InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL|InputType.TYPE_NUMBER_FLAG_SIGNED:InputType.TYPE_CLASS_TEXT);input.setText(draft.value);if(date)input.setHint("yyyy-MM-ddTHH:mm");parent.addView(input);input.addTextChangedListener(new TextWatcher(){public void beforeTextChanged(CharSequence s,int start,int count,int after){}public void afterTextChanged(Editable s){}public void onTextChanged(CharSequence s,int start,int before,int count){draft.value=s.toString();}});
        if(date)button(parent,"Choose date and time",()->{Calendar time=Calendar.getInstance();Long parsed=WorkItemQuery.date(draft.value);if(parsed!=null)time.setTimeInMillis(parsed);new DatePickerDialog(activity,(picker,y,m,d)->{time.set(y,m,d);new TimePickerDialog(activity,(clock,h,min)->{time.set(Calendar.HOUR_OF_DAY,h);time.set(Calendar.MINUTE,min);time.set(Calendar.SECOND,0);time.set(Calendar.MILLISECOND,0);input.setText(LocalDateTime.ofInstant(time.toInstant(),ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm")));},time.get(Calendar.HOUR_OF_DAY),time.get(Calendar.MINUTE),android.text.format.DateFormat.is24HourFormat(activity)).show();},time.get(Calendar.YEAR),time.get(Calendar.MONTH),time.get(Calendar.DAY_OF_MONTH)).show();});
    }
}
