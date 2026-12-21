package com.battlemanson.codekanban;

import android.app.*;
import android.content.ClipData;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.ColorFilter;
import android.graphics.drawable.Drawable;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity implements CloudSync.Host, CloudSharing.Host, DeveloperAccess.Host, AccountSettings.Host, UserPreferenceDialog.Host {
    private AlertDialog currentCardEditor;
    private UserPreferenceDialog preferenceRanking;
    private AccountSettings accountSettings;private boolean applyingAccountSettings;
    private DeveloperAccess developerAccess;private boolean developerExpanded,developerUiDirty;private AlertDialog developerInviteDialog,firestoreUsageDialog;
    private final Map<String,WorkItemQuery> boardQueries=new HashMap<>();private final Set<String> expandedQueries=new HashSet<>();
    private CloudSharing sharing;
    private CloudSync cloudSync;private boolean applyingCloud,cloudExpanded;private TextView cloudStatusLabel;
    private Map<String,ResourceTags.Tag> visibleTags = Collections.emptyMap();
    private String selectedTag = "";
    private int INK, MUTED, ACCENT, BG, SURFACE, BORDER; private boolean dark;
    private BoardButtons.Event pendingButtonEvent;
    private AutomationEngine.Swipe pendingSwipe;
    private JSONObject automationBaseline;private boolean suppressAutomationOnce;
    private final Runnable automationTick=new Runnable(){@Override public void run(){if(hasWindowFocus())evaluateAutomations();updateHandler.postDelayed(this,60_000);}};
    private JSONObject data; private String current="", tab="boards"; private LinearLayout root, content; private ScrollView boardScroll;
    private boolean skipNextUpdateCheck, defaultColumnsExpanded, updatesExpanded, backupExpanded;
    private final BetaBuildStatus betaBuildStatus = new BetaBuildStatus(this);
    private TextView betaBuildRow;
    private final android.os.Handler updateHandler=new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable betaUpdateCheck=new Runnable(){@Override public void run(){new UpdateManager(MainActivity.this).checkPeriodically();updateHandler.postDelayed(this,UpdatePolling.INTERVAL);}};
    @Override public android.content.SharedPreferences getSharedPreferences(String name,int mode){return super.getSharedPreferences(ViewAs.scope()+name,mode);}
    private File boardsFile(){return ViewAs.boardsFile(this);}
    private String themeMode(){return getPreferences(MODE_PRIVATE).getString("themeMode","device");}
    private static final int PICK_BACKUP_FOLDER=1001,PICK_RESTORE_FILE=1002;
    private static final int PICK_ALARM_SOUND=1003;
    private JSONObject soundChoice;private TextView soundChoiceLabel;
    private static final ExecutorService BACKUPS=Executors.newSingleThreadExecutor();
    private static final java.util.concurrent.atomic.AtomicLong BACKUP_SEQUENCE=new java.util.concurrent.atomic.AtomicLong();
    private record ColumnDrop(View surface, JSONObject style, java.util.function.Function<JSONObject, JSONObject> destination) {}
    private record AllWorkGroup(String column, String board) {}
    private final Map<View,ColumnDrop> dropColumns=new LinkedHashMap<>();
    private final Set<String> collapsedAllWorkColumns = new HashSet<>();
    private final Set<AllWorkGroup> collapsedAllWorkGroups = new HashSet<>();
    private boolean allWorkGroupByBoard = true;
    private final Map<String,View> cardViews=new HashMap<>();
    private final Set<String> expandedChildren=new HashSet<>(), expandedTasks=new HashSet<>();
    private final Map<View,JSONObject> dropBoards=new LinkedHashMap<>(); private LinearLayout dragBoardTargets,nestedBoardsSection;
    private final String[] palette={"#6366f1","#0d9488","#f59e0b","#e11d48","#0284c7","#9333ea"};
    private int dp(float n){return (int)(n*getResources().getDisplayMetrics().density+.5f);}
    private JSONObject obj(){return new JSONObject();} private JSONArray arr(){return new JSONArray();}
    private JSONObject put(JSONObject o,String k,Object v){try{o.put(k,v);}catch(JSONException e){throw new IllegalStateException(e);}return o;}
    private String id(){return UUID.randomUUID().toString();}
    private JSONArray array(JSONObject o,String k){JSONArray a=o.optJSONArray(k);if(a==null){a=arr();put(o,k,a);}return a;}
    private JSONObject at(JSONArray a,int i){return a.optJSONObject(i);}
    private JSONObject find(JSONArray a,String id){for(int i=0;i<a.length();i++){JSONObject o=at(a,i);if(o!=null&&id.equals(o.optString("id")))return o;}return null;}
    private JSONObject board(){return find(array(data,"boards"),current);}
    private JSONObject col(JSONObject b,String id){return find(array(b,"columns"),id);}
    private void remove(JSONArray a,String id){for(int i=0;i<a.length();i++)if(id.equals(at(a,i).optString("id"))){a.remove(i);return;}}
    @Override public void onCreate(Bundle state){
        dark="dark".equals(themeMode())||("device".equals(themeMode())&&(getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES);
        setTheme(dark?android.R.style.Theme_Material_NoActionBar:android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(state);
        INK=Color.parseColor(dark?"#F1F5F9":"#1E293B");
        MUTED=Color.parseColor(dark?"#A8B5C8":"#64748B");
        ACCENT=Color.parseColor(dark?"#B3A8FF":"#4338CA");
        BG=Color.parseColor(dark?"#101522":"#F5F7FC");
        SURFACE=Color.parseColor(dark?"#1C2535":"#FFFFFF");
        BORDER=Color.parseColor(dark?"#354154":"#E1E6F0");
        getWindow().setStatusBarColor(dark?BG:Color.rgb(38,32,102));
        getWindow().setNavigationBarColor(dark?BG:Color.WHITE);
        int systemUi=dark?0:View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        if(!dark&&android.os.Build.VERSION.SDK_INT>=35)systemUi|=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        getWindow().getDecorView().setSystemUiVisibility(systemUi);
        skipNextUpdateCheck=getIntent()!=null&&"com.battlemanson.codekanban.OPEN_REMINDER".equals(getIntent().getAction());
        if(ViewAs.active()){try{if(!boardsFile().exists()){data=ViewAs.seed();String theme=data.optString("themeMode","device"),channel=data.optString("releaseChannel","stable");getPreferences(MODE_PRIVATE).edit().putString("themeMode",theme).apply();getSharedPreferences("app_updates",MODE_PRIVATE).edit().putString("channel",channel).apply();try(FileOutputStream out=new FileOutputStream(boardsFile())){out.write(data.toString().getBytes(StandardCharsets.UTF_8));}if(!theme.equals(themeMode()))throw new IOException("Could not initialize viewed settings");}}catch(Exception e){resetCloud();ViewAs.end();recreate();return;}}
        load();workspaceActivity=new java.lang.ref.WeakReference<>(this);if(data!=null)try{automationBaseline=BoardTemplate.copy(data);}catch(JSONException e){error("Could not initialize automations",e.getMessage());}migrateLegacyReminders();if(data!=null)try{if(ReminderSubscriptions.prepare(this,data,false))save();}catch(JSONException e){error("Could not initialize reminder subscriptions",e.getMessage());}if(getIntent().getBooleanExtra("settingsOpen",false)){tab="settings";getIntent().removeExtra("settingsOpen");}cloudSync=CloudSync.get(this);sharing=CloudSharing.get(this);developerAccess=DeveloperAccess.get(this);accountSettings=new AccountSettings(this);preferenceRanking=new UserPreferenceDialog(this,this);ViewAs.onRevoked(message->{endViewing(true);Toast.makeText(this,message,Toast.LENGTH_LONG).show();});show();openReminder(getIntent());
    }
    @Override protected void onResume(){super.onResume();if(refreshAfterWidget){refreshAfterWidget=false;refreshKeepingScroll();}betaBuildStatus.resume();ViewAs.register();if(accountSettings!=null)accountSettings.attach();if(developerAccess!=null)developerAccess.attach(this);if(cloudSync!=null&&data!=null)cloudSync.attach(this);if(sharing!=null&&data!=null)sharing.attach(this);UpdateManager.attach(this);updateHandler.removeCallbacks(betaUpdateCheck);updateHandler.postDelayed(betaUpdateCheck,UpdatePolling.INTERVAL);updateHandler.removeCallbacks(automationTick);updateHandler.postDelayed(automationTick,60_000);evaluateAutomations();syncReminders();if(ViewAs.active()&&!ViewAs.guest()&&cloudSync!=null&&!cloudSync.linked()&&!cloudSync.busy())cloudSync.link(ViewAs.uploadOnConnect());openWidgetItem(getIntent());UpdateManager updates=new UpdateManager(this);boolean pending=updates.resumePending();if(skipNextUpdateCheck)skipNextUpdateCheck=false;else if(!pending&&data!=null)updates.checkOnResume();}
    @Override protected void onPause(){betaBuildStatus.pause();super.onPause();}
    @Override protected void onStop(){if(preferenceRanking!=null)preferenceRanking.suspend();if(accountSettings!=null)accountSettings.detach();if(developerAccess!=null)developerAccess.detach(this);if(sharing!=null)sharing.detach(this);if(cloudSync!=null)cloudSync.detach(this);updateHandler.removeCallbacks(automationTick);updateHandler.removeCallbacks(betaUpdateCheck);UpdateManager.detach(this);super.onStop();}
    @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] grantResults){super.onRequestPermissionsResult(requestCode,permissions,grantResults);if(requestCode==2001)syncReminders();}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(intent!=null&&"com.battlemanson.codekanban.OPEN_REMINDER".equals(intent.getAction()))skipNextUpdateCheck=true;openReminder(intent);}
    private void openReminder(Intent intent){if(intent!=null&&ReminderSubscriptions.OPEN.equals(intent.getAction())){tab="reminders";show();intent.setAction(null);return;}if(intent==null||!"com.battlemanson.codekanban.OPEN_REMINDER".equals(intent.getAction())||data==null)return;String boardId=intent.getStringExtra("boardId"),id=intent.getStringExtra("cardId");if(boardId!=null&&id!=null){JSONObject b=find(array(data,"boards"),boardId);if(b!=null)revealCard(b,id);}intent.setAction(null);}
    private static java.lang.ref.WeakReference<MainActivity> workspaceActivity=new java.lang.ref.WeakReference<>(null);
    private boolean refreshAfterWidget;

    static boolean runWidgetButton(android.content.Context context,BoardButtons.Event event)throws Exception{
        MainActivity activity=workspaceActivity.get();
        if(activity==null||activity.isDestroyed()||activity.isFinishing()||activity.data==null)
            return BoardWidgetAutomation.run(context,event);
        if(activity.currentCardEditor!=null&&activity.currentCardEditor.isShowing()){
            Toast.makeText(context,R.string.board_widget_editor_open,Toast.LENGTH_SHORT).show();
            return false;
        }
        if(!BoardButtons.exists(activity.data,event))return false;
        if(activity.sharing!=null&&!activity.sharing.writable(event.board))throw new JSONException("This board is read-only.");
        long before=BoardWidgetAutomation.runs(activity.data);
        activity.pendingButtonEvent=event;
        if(!activity.save())return false;
        boolean applied=BoardWidgetAutomation.runs(activity.data)>before;
        activity.refreshAfterWidget=true;
        return applied;
    }

    private void openWidgetItem(Intent intent) {
        if (intent == null) return;
        boolean creating = BoardWidget.NEW_ITEM.equals(intent.getAction());
        if (!creating && !BoardWidget.OPEN_ITEM.equals(intent.getAction())) return;
        intent.setAction(null);
        skipNextUpdateCheck = true;
        if (ViewAs.active() || data == null) return;
        String boardId = intent.getStringExtra(BoardWidget.BOARD);
        String cardId = intent.getStringExtra(BoardWidget.ITEM);
        if (boardId == null) return;
        if (currentCardEditor != null && currentCardEditor.isShowing()) {
            Toast.makeText(this, R.string.board_widget_editor_open, Toast.LENGTH_SHORT).show();
            return;
        }
        if (creating) {
            String columnId = intent.getStringExtra(BoardWidget.COLUMN);
            if (columnId != null) newWorkItem(boardId, columnId);
            return;
        }
        if (cardId == null) return;
        JSONObject board = find(array(data, "boards"), boardId);
        try {
            WorkItemRelations.Entry entry = board == null ? null : WorkItemRelations.find(board, cardId);
            if (entry == null) {
                Toast.makeText(this, R.string.board_widget_item_missing, Toast.LENGTH_SHORT).show();
                return;
            }
            Runnable reveal = () -> {
                JSONObject liveBoard = find(array(data, "boards"), boardId);
                if (liveBoard != null) revealCard(liveBoard, cardId);
            };
            reveal.run();
            editCard(board, entry.column, entry.card, reveal);
        } catch (JSONException error) {
            error("Could not open work item", error.getMessage());
        }
    }
    private void syncReminders(){if(ViewAs.active())return;try{ReminderScheduler.sync(this,data);if(data!=null)ReminderSubscriptions.discover(this,data);}catch(Exception e){android.util.Log.e("CodeKanbanReminder","Could not schedule reminders",e);}}
    private void load(){
        android.util.AtomicFile file=new android.util.AtomicFile(boardsFile());
        try(FileInputStream in=file.openRead()){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[4096];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);data=new JSONObject(out.toString("UTF-8"));}
        catch(FileNotFoundException e){data=obj();array(data,"boards");put(data,"defaults",new JSONArray(Arrays.asList("Backlog","To Do","Doing","Done")));}
        catch(Exception e){new AlertDialog.Builder(this).setTitle("Unable to open boards").setMessage("Your saved data could not be read. It has not been replaced. Close the app and recover it before continuing.\n\n"+e.getMessage()).setPositiveButton("Close",(d,w)->finish()).setCancelable(false).show();data=null;}
    }
    private void migrateLegacyReminders(){
        if(data==null)return;boolean changed=false;
        try{JSONArray boards=data.optJSONArray("boards");if(boards==null)return;for(int b=0;b<boards.length();b++){JSONObject board=boards.optJSONObject(b);if(board==null)continue;JSONArray cols=board.optJSONArray("columns");if(cols==null)continue;for(int c=0;c<cols.length();c++){JSONObject col=cols.optJSONObject(c);JSONArray cards=col==null?null:col.optJSONArray("cards");if(cards==null)continue;for(int i=0;i<cards.length();i++){JSONObject card=cards.optJSONObject(i),template=card==null?null:card.optJSONObject("templateData");JSONArray old=template==null?null:template.optJSONArray("reminders");if(card==null||card.has("reminders")||old==null)continue;JSONArray copied=new JSONArray(old.toString());for(int j=0;j<copied.length();j++)copied.getJSONObject(j).put("id",id());card.put("reminders",copied);changed=true;}}}if(changed)save();}catch(JSONException e){android.util.Log.e("CodeKanbanReminder","Could not migrate template reminders",e);}
    }
    private boolean save(){
        android.util.AtomicFile file=new android.util.AtomicFile(boardsFile());
        try{if(ViewAs.guest()){put(data,"themeMode",themeMode());put(data,"releaseChannel",getSharedPreferences("app_updates",MODE_PRIVATE).getString("channel","stable"));}JSONObject draft=BoardTemplate.copy(data);long now=System.currentTimeMillis();
            if(suppressAutomationOnce){AutomationEngine.initialize(draft,now);suppressAutomationOnce=false;}else evaluateDraft(draft,automationBaseline==null?BoardTemplate.copy(data):automationBaseline,now,pendingButtonEvent,pendingSwipe);
            if(sharing!=null&&!applyingCloud&&automationBaseline!=null)try{sharing.checkWrites(automationBaseline,draft);}catch(JSONException denied){data=BoardTemplate.copy(automationBaseline);throw denied;}
            ReminderSubscriptions.prepare(this,draft,false);JSONObject baseline=BoardTemplate.copy(draft);
            BoardWidgetAutomation.write(file,draft);
            AutomationEngine.adopt(data,draft);automationBaseline=baseline;
        }catch(Exception e){Toast.makeText(this,"Could not save: "+e.getMessage(),Toast.LENGTH_LONG).show();return false;}finally{pendingButtonEvent=null;pendingSwipe=null;}
        if(!ViewAs.active()){queueBackup();BoardWidget.refresh(this, array(data, "boards"));}syncReminders();if(accountSettings!=null&&!applyingAccountSettings)accountSettings.localSaved();if(cloudSync!=null&&!applyingCloud)cloudSync.localSaved(data);if(sharing!=null&&!applyingCloud)sharing.localSaved(data);return true;
    }
    private boolean evaluateDraft(JSONObject draft, JSONObject baseline, long now,
                                  BoardButtons.Event button, AutomationEngine.Swipe swipe) throws JSONException {
        return BoardWidgetAutomation.evaluate(this,sharing,draft,baseline,now,button,swipe);
    }
    private void evaluateAutomations(){
        if(data==null||automationBaseline==null)return;
        try{JSONObject draft=BoardTemplate.copy(data);if(evaluateDraft(draft,automationBaseline,System.currentTimeMillis(),null,null)&&save())show();}
        catch(Exception e){android.util.Log.e("CodeKanbanAutomation","Could not evaluate automations",e);}
    }
    private Drawable workItemBackground(JSONObject card,int stroke){String color=card.optString("automationColor");int fill=BG;if(!color.isEmpty()){int accent=parseColor(color);float blend=dark?.18f:.10f;fill=Color.rgb(Math.round(Color.red(BG)*(1-blend)+Color.red(accent)*blend),Math.round(Color.green(BG)*(1-blend)+Color.green(accent)*blend),Math.round(Color.blue(BG)*(1-blend)+Color.blue(accent)*blend));}return shape(fill,stroke!=0?stroke:color.isEmpty()?0:parseColor(color));}
    private GradientDrawable shape(int color,int stroke){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(16));if(stroke!=0)d.setStroke(dp(1),stroke);return d;}
    private Drawable columnBackground(JSONObject column,boolean highlighted){return roundedAccentBackground(parseColor(column.optString("color")),highlighted);}
    private Drawable roundedAccentBackground(int color,boolean highlighted){
        return new Drawable(){final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            @Override public void draw(Canvas canvas){
                Rect bounds=getBounds();float radius=Math.min(dp(16),Math.min(bounds.width(),bounds.height())/2f);
                paint.setStyle(Paint.Style.FILL);paint.setColor(SURFACE);canvas.drawRoundRect(bounds.left,bounds.top,bounds.right,bounds.bottom,radius,radius,paint);
                float border=dp(highlighted?2:1),edge=border/2;
                paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(border);paint.setColor(highlighted?color:BORDER);
                canvas.drawRoundRect(bounds.left+edge,bounds.top+edge,bounds.right-edge,bounds.bottom-edge,Math.max(0,radius-edge),Math.max(0,radius-edge),paint);
                float width=Math.min(dp(4),Math.min(bounds.width(),bounds.height())),inset=width/2,curve=Math.max(0,radius-inset);
                float left=bounds.left+inset,top=bounds.top+inset,bottom=bounds.bottom-inset;
                android.graphics.Path accent=new android.graphics.Path();accent.moveTo(left+curve,top);
                if(curve>0)accent.arcTo(new android.graphics.RectF(left,top,left+2*curve,top+2*curve),270,-90);
                accent.lineTo(left,bottom-curve);
                if(curve>0)accent.arcTo(new android.graphics.RectF(left,bottom-2*curve,left+2*curve,bottom),180,-90);
                paint.setStrokeWidth(width);paint.setStrokeCap(Paint.Cap.BUTT);paint.setColor(color);canvas.drawPath(accent,paint);
            }
            @Override public void getOutline(android.graphics.Outline outline){outline.setRoundRect(getBounds(),dp(16));}
            @Override public void setAlpha(int alpha){} @Override public void setColorFilter(ColorFilter filter){} @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
        };
    }
    private TextView text(String s,int size,int color,boolean bold){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);if(bold)t.setTypeface(null,Typeface.BOLD);return t;}
    private LinearLayout vertical(){LinearLayout l=new LinearLayout(this);l.setOrientation(1);return l;}
    private void pad(View v,int n){v.setPadding(dp(n),dp(n),dp(n),dp(n));}
    private TextView action(String title,Runnable r){TextView t=text(title,15,ACCENT,true);pad(t,12);t.setGravity(Gravity.CENTER);t.setOnClickListener(v->r.run());return t;}
    private void show(){dropColumns.clear();dropBoards.clear();cardViews.clear();dragBoardTargets=null;nestedBoardsSection=null;betaBuildRow=null;if(data==null){betaBuildStatus.bind(null);return;}visibleTags=ResourceTags.catalog(data);root=vertical();root.setBackgroundColor(BG);
        root.setOnApplyWindowInsetsListener((view,insets)->{
            int left,top,right,bottom;
            if(android.os.Build.VERSION.SDK_INT>=30){
                int types=WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout();
                if(android.os.Build.VERSION.SDK_INT>=35)types|=WindowInsets.Type.ime();
                android.graphics.Insets safe=insets.getInsets(types);
                left=safe.left;top=safe.top;right=safe.right;bottom=safe.bottom;
            }else{left=insets.getSystemWindowInsetLeft();top=insets.getSystemWindowInsetTop();right=insets.getSystemWindowInsetRight();bottom=insets.getSystemWindowInsetBottom();}
            view.setPadding(left,top,right,bottom);return insets;
        });
        setContentView(root);root.requestApplyInsets();
        LinearLayout header=vertical();header.setBackgroundColor(SURFACE);header.setPadding(dp(20),dp(18),dp(20),dp(12));root.addView(header);
        LinearLayout brandRow=new LinearLayout(this);brandRow.setGravity(Gravity.CENTER_VERTICAL);header.addView(brandRow);
        TextView brand=text("CODE KANBAN",12,ACCENT,true);brandRow.addView(brand,new LinearLayout.LayoutParams(0,-2,1));
        LinearLayout identity=vertical();identity.setGravity(Gravity.RIGHT);brandRow.addView(identity);
        if(ViewAs.active()){TextView viewing=action("\uD83D\uDC41  "+ViewAs.email(),()->{});viewing.setOnClickListener(this::viewingMenu);viewing.setTextSize(12);viewing.setMaxWidth(dp(250));viewing.setMaxLines(1);viewing.setEllipsize(android.text.TextUtils.TruncateAt.END);viewing.setContentDescription("Viewing as "+ViewAs.email()+". Open viewing options");identity.addView(viewing);}
        if("beta".equals(getSharedPreferences("app_updates",MODE_PRIVATE).getString("channel","stable"))){TextView build=text("Build "+BuildConfig.VERSION_CODE,12,MUTED,false);build.setGravity(Gravity.RIGHT);identity.addView(build);}
        String title=tab.equals("boards")?(board()==null?"Your boards":board().optString("name")):tab.equals("all")?"Across boards":tab.equals("tags")?"Tags":tab.equals("reminders")?"Reminders":tab.equals("automations")?"Automations":"Settings";
        LinearLayout titleRow=new LinearLayout(this);titleRow.setGravity(Gravity.CENTER_VERTICAL);header.addView(titleRow);if(tab.equals("boards")&&board()!=null){TextView icon=boardIcon(board(),22);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(dp(36),dp(36));p.rightMargin=dp(10);titleRow.addView(icon,p);}TextView h=text(title,27,INK,true);titleRow.addView(h,new LinearLayout.LayoutParams(0,-2,1));TextView sub=text(tab.equals("boards")?(board()==null?"Organize work, your way":"Board · "+path(board())):tab.equals("all")?"Work items from every board":tab.equals("tags")?"Organize boards, columns and work items":tab.equals("reminders")?"Manage alerts on this device":tab.equals("automations")?"Rules for your boards and work items":"Appearance, templates, updates and backups",13,MUTED,false);header.addView(sub);
        HorizontalScrollView scroll=new HorizontalScrollView(this);scroll.setHorizontalScrollBarEnabled(false);LinearLayout nav=new LinearLayout(this);scroll.addView(nav);header.addView(scroll);
        nav.addView(action("Boards",()->{if(tab.equals("boards"))current="";tab="boards";show();}));nav.addView(action("All work",()->{tab="all";show();}));nav.addView(action("Tags",()->{tab="tags";selectedTag="";show();}));nav.addView(action("Reminders",()->{tab="reminders";show();}));nav.addView(action("Automations",()->{tab="automations";show();}));nav.addView(action("Settings",()->{tab="settings";show();}));
        ScrollView sv=new ScrollView(this);boardScroll=sv;sv.setFillViewport(true);root.addView(sv,new LinearLayout.LayoutParams(-1,0,1));content=vertical();content.setPadding(dp(16),dp(16),dp(16),dp(28));sv.addView(content);
        if(ViewAs.active()&&!ViewAs.guest()&&!cloudSync.linked()){empty("Connecting to the viewed user’s boards…\n"+cloudSync.status());button("Retry connection",()->cloudSync.link(ViewAs.uploadOnConnect()));betaBuildStatus.bind(null);return;}
        if(tab.equals("settings"))settings();else if(tab.equals("all"))all();else if(tab.equals("tags"))tagsView();else if(tab.equals("reminders"))remindersView();else if(tab.equals("automations"))automationsView();else if(board()==null)boards();else boardView();
        betaBuildStatus.bind(betaBuildRow);
        if(preferenceRanking!=null)root.post(()->{if(hasWindowFocus())preferenceRanking.resume();});
    }
    private String path(JSONObject b){ArrayList<String> parts=new ArrayList<>();HashSet<String> seen=new HashSet<>();while(b!=null&&seen.add(b.optString("id"))){parts.add(b.optString("name"));b=find(array(data,"boards"),b.optString("parent"));}Collections.reverse(parts);return android.text.TextUtils.join(" / ",parts);}
    private void section(String s){TextView t=text(s,18,INK,true);t.setPadding(dp(4),dp(18),dp(4),dp(10));content.addView(t);}
    private LinearLayout tile(){return tile(content);}
    private LinearLayout tile(LinearLayout parent){LinearLayout l=vertical();pad(l,16);l.setBackground(shape(SURFACE,BORDER));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);parent.addView(l,p);return l;}
    private void button(String s,Runnable r){button(content,s,r);}
    private void button(LinearLayout parent,String s,Runnable r){TextView b=action(s,r);b.setTextColor(dark?Color.rgb(26,20,69):Color.WHITE);b.setBackground(shape(ACCENT,0));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);parent.addView(b,p);}
    private void empty(String s){empty(content,s);}
    private void empty(LinearLayout parent,String s){TextView t=text(s,15,MUTED,false);pad(t,16);parent.addView(t);}
    private void boards(){if(ViewAs.guest()){button("Sign up to sync this profile",()->unsignedAccount(true));}button("+ Create board",()->newBoard(""));JSONArray boards=array(data,"boards");int count=0;for(int i=0;i<boards.length();i++){JSONObject b=at(boards,i);if(!b.optString("parent").isEmpty())continue;boardTile(content,b);count++;}if(count==0)empty("Create your first board to start organizing work.");}
    private int boardIconColor(JSONObject board){try{return Color.parseColor(board.optString("boardColor","#8B80FF"));}catch(Exception e){return Color.parseColor("#8B80FF");}}
    private TextView boardIcon(JSONObject board,int size){int color=boardIconColor(board);TextView icon=text("▦",size,color,true);try{MdiIcons library=MdiIcons.load(this);MdiIcons.Icon selected=library.get(board.optString("boardIcon",MdiIcons.DEFAULT));if(selected!=null){icon.setTypeface(library.font);icon.setText(selected.glyph());}}catch(Exception e){android.util.Log.e("CodeKanban","Unable to load board icons",e);}icon.setGravity(Gravity.CENTER);icon.setIncludeFontPadding(false);icon.setBackground(shape(BoardIconPicker.iconBackdrop(color),0));icon.setContentDescription("Board icon");return icon;}
    private void boardTile(LinearLayout parent,JSONObject b){LinearLayout tile=tile(parent),row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);tile.addView(row);TextView icon=boardIcon(b,26);LinearLayout.LayoutParams iconSize=new LinearLayout.LayoutParams(dp(44),dp(44));iconSize.rightMargin=dp(12);row.addView(icon,iconSize);LinearLayout labels=vertical();row.addView(labels,new LinearLayout.LayoutParams(0,-2,1));labels.addView(text(b.optString("name"),18,INK,true));labels.addView(text(countCards(b)+" work items  ·  "+childCount(b.optString("id"))+" nested boards",13,MUTED,false));tile.setOnClickListener(v->openBoard(b.optString("id")));tile.setOnLongClickListener(v->{boardContext(b);return true;});}
    private void boardContext(JSONObject board){new AlertDialog.Builder(this).setTitle(board.optString("name")).setItems(new String[]{"Rename","Set Icon","Delete"},(d,choice)->{if(choice==0)renameBoard(board);else if(choice==1)boardContextIcon(board);else confirmDeleteBoard(board);}).show();}
    private void refreshKeepingScroll(){refreshAtScroll(boardScroll==null?0:boardScroll.getScrollY());}
    private void refreshAtScroll(int y){show();boardScroll.post(()->boardScroll.scrollTo(0,y));}
    private void boardContextIcon(JSONObject board){BoardIconPicker.show(this,board.optString("boardIcon",MdiIcons.DEFAULT),boardIconColor(board),INK,MUTED,SURFACE,BORDER,ACCENT,(name,color)->{Object oldIcon=board.opt("boardIcon"),oldColor=board.opt("boardColor");put(board,"boardIcon",name);put(board,"boardColor",String.format(Locale.ROOT,"#%06X",color&0xffffff));if(!save()){if(oldIcon==null)board.remove("boardIcon");else put(board,"boardIcon",oldIcon);if(oldColor==null)board.remove("boardColor");else put(board,"boardColor",oldColor);}refreshKeepingScroll();});}
    private void editBoardDescription(JSONObject board){
        String boardId=board.optString("id");
        LinearLayout form=vertical();
        pad(form,16);
        EditText input=field(form,"Description",board.optString("description",""),true);
        input.setMinLines(3);
        AlertDialog editor=new AlertDialog.Builder(this).setTitle("Board description")
                .setView(form).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();
        editor.setOnShowListener(d->editor.getButton(-1).setOnClickListener(v->{
            JSONObject live=find(array(data,"boards"),boardId);
            if(live==null||live.has("_shared")&&(sharing==null||!sharing.owner(boardId))){
                input.setError("Board settings are no longer editable.");
                return;
            }
            String description=input.getText().toString().trim();
            if(description.equals(live.optString("description",""))){editor.dismiss();return;}
            Object previous=live.opt("description");
            if(description.isEmpty())live.remove("description");else put(live,"description",description);
            if(!save()){
                if(previous==null)live.remove("description");else put(live,"description",previous);
                return;
            }
            editor.dismiss();
            refreshKeepingScroll();
        }));
        editor.show();
    }
    private void renameBoard(JSONObject board){input("Rename board","Board name",board.optString("name"),name->{String before=board.optString("name");put(board,"name",name);if(!save())put(board,"name",before);refreshKeepingScroll();});}
    private int countCards(JSONObject b){int n=0;JSONArray a=array(b,"columns");for(int i=0;i<a.length();i++)n+=array(at(a,i),"cards").length();return n;}
    private int childCount(String parent){int n=0;JSONArray a=array(data,"boards");for(int i=0;i<a.length();i++)if(parent.equals(at(a,i).optString("parent")))n++;return n;}
    private JSONObject template() throws JSONException {
        JSONObject template=data.optJSONObject("defaultTemplate");
        if(template==null){template=BoardTemplate.fromLegacy(array(data,"defaults"),palette);put(data,"defaultTemplate",template);}
        BoardTemplate.validate(template);return template;
    }
    private void newBoard(String parent){if(parent.startsWith("shared:")){newSharedBoard(parent);return;}input("Create board","Board name","",name->{try{JSONObject b=BoardTemplate.createBoard(template(),name,parent);array(data,"boards").put(b);if(save()){current=b.optString("id");show();}}catch(JSONException e){error("Invalid default template",e.getMessage());}});}
    private void openBoard(String id){current=id;show();JSONObject b=board();if(b!=null)checkDefault(b,false);}
    private void checkDefault(JSONObject b,boolean force){if(b.has("_shared")&&!force)return;try{JSONObject t=template();if(!force&&(b.optBoolean("skipDefaultPrompt")||BoardTemplate.matches(b,t)))return;
        new AlertDialog.Builder(this).setTitle("Apply default board layout?").setMessage("This board's columns differ from your default. Matching columns keep their work items. Work items in other columns move to the first default column. Starter items are not added.").setPositiveButton("Apply",(d,w)->{try{JSONArray before=b.getJSONArray("columns");boolean skipped=b.optBoolean("skipDefaultPrompt");put(b,"columns",BoardTemplate.migrate(b,template()));put(b,"skipDefaultPrompt",false);if(!save()){put(b,"columns",before);put(b,"skipDefaultPrompt",skipped);}show();}catch(JSONException e){error("Could not apply default",e.getMessage());}}).setNegativeButton("Don't ask again",(d,w)->{put(b,"skipDefaultPrompt",true);save();}).setNeutralButton("Later",null).show();
        }catch(JSONException e){error("Invalid default template",e.getMessage());}}
    private void error(String title,String message){new AlertDialog.Builder(this).setTitle(title).setMessage(message).setPositiveButton("OK",null).show();}
    private JSONObject newColumn(String name,String color){return put(put(put(put(obj(),"id",id()),"name",name),"color",color),"cards",arr());}
    private void boardView(){dropColumns.clear();dropBoards.clear();cardViews.clear();JSONObject b=board();if(b==null){current="";show();return;}
        LinearLayout row=new LinearLayout(this);row.addView(action("‹ Back",()->{if(b.optString("parent").isEmpty()){current="";show();}else openBoard(b.optString("parent"));}));row.addView(action("⋮",()->boardMenu(b)));content.addView(row);
        String description=b.optString("description","");
        if(!description.trim().isEmpty()){
            TextView summary=text(description,15,INK,false);
            summary.setPadding(dp(12),0,dp(12),dp(8));
            content.addView(summary);
        }
        renderTagChips(content,b);
        LinearLayout controls=vertical();content.addView(controls);
        TextView buttonsToggle=action((b.optBoolean("boardButtonsCollapsed",true)?"▸":"▾")+"  Board buttons",()->{boolean before=b.optBoolean("boardButtonsCollapsed",true);put(b,"boardButtonsCollapsed",!before);if(!save())put(b,"boardButtonsCollapsed",before);refreshKeepingScroll();});buttonsToggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);buttonsToggle.setContentDescription((b.optBoolean("boardButtonsCollapsed",true)?"Expand":"Collapse")+" Board buttons");content.addView(buttonsToggle);
        if(!b.optBoolean("boardButtonsCollapsed",true)){LinearLayout buttons=vertical();content.addView(buttons);renderCustomButtons(buttons,b,"board",b);}
        JSONArray boards=array(data,"boards");
        nestedBoardsSection=renderNestedBoards(b,boards);
        dragBoardTargets=vertical();dragBoardTargets.setVisibility(View.GONE);content.addView(dragBoardTargets);TextView hint=text("DROP ON A BOARD TO MOVE",13,MUTED,true);pad(hint,10);dragBoardTargets.addView(hint);for(int i=0;i<boards.length();i++){JSONObject target=at(boards,i);if(target==b)continue;LinearLayout destination=new LinearLayout(this);destination.setGravity(Gravity.CENTER_VERTICAL);pad(destination,10);destination.setBackground(shape(SURFACE,BORDER));TextView icon=boardIcon(target,20);LinearLayout.LayoutParams iconSize=new LinearLayout.LayoutParams(dp(34),dp(34));iconSize.rightMargin=dp(10);destination.addView(icon,iconSize);destination.addView(text(path(target),16,INK,true),new LinearLayout.LayoutParams(0,-2,1));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(8);dragBoardTargets.addView(destination,p);dropBoards.put(destination,target);}
        LinearLayout columnHeader=new LinearLayout(this);columnHeader.setGravity(Gravity.CENTER_VERTICAL);TextView heading=text("Columns",18,INK,true);columnHeader.addView(heading,new LinearLayout.LayoutParams(0,-2,1));columnHeader.addView(action("Collapse all",()->collapseAllColumns(b)));content.addView(columnHeader);
        LinearLayout results=vertical();content.addView(results);WorkItemQuery query=boardQuery(b);String key="board:"+b.optString("id");new WorkItemQueryControls(this,controls,query,expandedQueries.contains(key),()->renderBoardColumns(b,results,query),open->{if(open)expandedQueries.add(key);else expandedQueries.remove(key);},INK,MUTED,null,order->saveBoardSort(b,query,order));renderBoardColumns(b,results,query);
        JSONArray cols=array(b,"columns");if(sharing==null||sharing.writable(b.optString("id")))button("+ Add column",()->input("Add column","Column name","",name->{cols.put(newColumn(name,palette[cols.length()%palette.length]));save();show();}));
    }
    private LinearLayout renderNestedBoards(JSONObject board,JSONArray boards){
        String boardId=board.optString("id");
        List<JSONObject> children=new ArrayList<>();
        for(int i=0;i<boards.length();i++){
            JSONObject child=at(boards,i);
            if(boardId.equals(child.optString("parent")))children.add(child);
        }

        LinearLayout box=tile();
        int color=boardIconColor(board);
        box.setBackground(roundedAccentBackground(color,false));
        LinearLayout header=new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setMinimumHeight(dp(48));
        box.addView(header);
        TextView chevron=text("",20,INK,true);
        header.addView(chevron);
        header.addView(text("●  ",20,color,true));
        header.addView(text("Nested boards  "+children.size(),17,INK,true),new LinearLayout.LayoutParams(0,-2,1));
        if(!board.has("_shared")||(sharing!=null&&sharing.owner(boardId))){
            TextView add=action("+",()->newBoard(boardId));
            add.setMinWidth(dp(48));
            add.setMinHeight(dp(48));
            add.setContentDescription("New nested board");
            header.addView(add);
        }

        LinearLayout body=vertical();
        box.addView(body);
        for(JSONObject child:children)boardTile(body,child);
        if(children.isEmpty())empty(body,"No nested boards yet.");

        android.content.SharedPreferences preferences=getSharedPreferences("nested_board_sections",MODE_PRIVATE);
        Runnable update=()->{
            boolean collapsed=preferences.getBoolean(boardId,true);
            body.setVisibility(collapsed?View.GONE:View.VISIBLE);
            chevron.setText(collapsed?"▸  ":"▾  ");
            header.setContentDescription((collapsed?"Expand":"Collapse")+" nested boards, "+children.size());
        };
        header.setOnClickListener(v->{
            preferences.edit().putBoolean(boardId,!preferences.getBoolean(boardId,true)).apply();
            update.run();
        });
        update.run();
        return box;
    }
    private void collapseAllColumns(JSONObject board){
        JSONArray columns=array(board,"columns");ArrayList<JSONObject> changed=new ArrayList<>();ArrayList<Object> previous=new ArrayList<>();
        for(int i=0;i<columns.length();i++){JSONObject column=at(columns,i);if(column!=null&&!column.optBoolean("collapsed")){changed.add(column);previous.add(column.has("collapsed")?column.opt("collapsed"):null);put(column,"collapsed",true);}}
        if(changed.isEmpty())return;
        if(!save()){for(int i=0;i<changed.size();i++){if(previous.get(i)==null)changed.get(i).remove("collapsed");else put(changed.get(i),"collapsed",previous.get(i));}return;}
        int scrollY=boardScroll.getScrollY();show();boardScroll.post(()->boardScroll.scrollTo(0,scrollY));
    }
    @Override public JSONObject preferenceBoard(String id){return data==null?null:find(array(data,"boards"),id);}
    @Override public boolean preferenceWritable(String id){if(ViewAs.active()&&!ViewAs.guest()&&(cloudSync==null||!cloudSync.linked()))return false;return sharing==null||sharing.writable(id);}
    @Override public boolean preferenceSave(UserPreference.Session session,String snapshot,Map<String,Long> ranks){JSONObject previous=data;try{JSONObject board=preferenceBoard(session.boardId);if(board==null||!preferenceWritable(session.boardId))throw new JSONException("Board unavailable or write access was removed. Your choices are retained.");if(cloudSync!=null&&cloudSync.incoming(board)||sharing!=null&&sharing.incoming(board)||!snapshot.equals(CloudRecords.canonical(board)))throw new JSONException("The board changed during comparison. Pause, then resume User preference to include the latest changes.");JSONObject draft=BoardTemplate.copy(data),target=find(array(draft,"boards"),session.boardId);UserPreference.apply(target,session.columnId,ranks);data=draft;if(!save()){data=previous;return false;}refreshKeepingScroll();return true;}catch(Exception error){data=previous;error("Could not save user preference",error.getMessage());return false;}}
    private void clearUserPreference(String boardId,String columnId){new AlertDialog.Builder(this).setTitle("Clear user preference?").setMessage(columnId.isEmpty()?"Reset preference ranks to zero for all active work items on this board?":"Reset preference ranks to zero for active work items in this column?").setNegativeButton("Cancel",null).setPositiveButton("Clear",(d,w)->{try{JSONObject board=preferenceBoard(boardId);if(board==null)throw new JSONException("Board no longer exists.");List<UserPreference.Item> items=UserPreference.items(board,columnId);Map<String,Long> ranks=new LinkedHashMap<>();for(UserPreference.Item item:items)ranks.put(item.id,0L);if(preferenceSave(new UserPreference.Session(boardId,columnId,items),CloudRecords.canonical(board),ranks)){new PreferenceProgress(this).discard(boardId,columnId);Toast.makeText(this,"User preference cleared",Toast.LENGTH_SHORT).show();}}catch(Exception error){error("Could not clear user preference",error.getMessage());}}).show();}
    private void boardMenu(JSONObject b){String bid=b.optString("id");boolean owner=!b.has("_shared")||sharing.owner(bid);ArrayList<String> options=new ArrayList<>();ArrayList<Runnable> actions=new ArrayList<>();if(owner){options.addAll(Arrays.asList("Rename board","Edit description","Set Icon","Apply default layout","Use columns as default"));actions.add(()->renameBoard(b));actions.add(()->editBoardDescription(b));actions.add(()->boardContextIcon(b));actions.add(()->checkDefault(b,true));actions.add(()->useBoardAsDefault(b));}if(canTag(b,ResourceTags.Scope.BOARD)){options.add("Manage board tags");actions.add(()->chooseTags(b,null,b,ResourceTags.Scope.BOARD));}options.add("Archive");actions.add(()->showArchive(b));options.add("Board permissions");actions.add(()->boardPermissions(b));if(preferenceWritable(bid)){options.add("User preference");actions.add(()->preferenceRanking.start(bid,""));options.add("Clear user preference");actions.add(()->clearUserPreference(bid,""));}if(owner){options.add("Delete board");actions.add(()->confirmDeleteBoard(b));}new AlertDialog.Builder(this).setTitle(b.optString("name")).setItems(options.toArray(new String[0]),(d,w)->actions.get(w).run()).show();}
    private void confirmDeleteBoard(JSONObject board){if(board.has("_shared")&&!sharing.owner(board.optString("id"))){error("Owner access required","Only the owner can delete a shared board.");return;}
        new AlertDialog.Builder(this).setTitle("Delete board?").setMessage("Delete “"+board.optString("name")+"”? This deletes the board, all nested boards, and their work items.").setNegativeButton("Cancel",null).setPositiveButton("Delete",(dialog,which)->{
            JSONObject previous=data;String previousCurrent=current;
            try{data=BoardTemplate.copy(data);deleteTree(board.optString("id"));if(!current.isEmpty()&&board()==null)current=board.optString("parent");if(!save()){data=previous;current=previousCurrent;return;}show();}
            catch(JSONException e){data=previous;current=previousCurrent;error("Could not delete board",e.getMessage());}
        }).show();
    }
    private void deleteTree(String id){JSONArray bs=array(data,"boards");ArrayList<String> children=new ArrayList<>();for(int i=0;i<bs.length();i++)if(id.equals(at(bs,i).optString("parent")))children.add(at(bs,i).optString("id"));for(String child:children)deleteTree(child);remove(bs,id);}
    private android.content.SharedPreferences sortPreferences(){return getSharedPreferences("work_item_sort",MODE_PRIVATE);}

    private WorkItemQuery.Sort defaultSort(){
        android.content.SharedPreferences settings=sortPreferences();
        return new WorkItemQuery.Sort(settings.getString("default/field",""),settings.getString("default/direction","asc"));
    }

    private WorkItemQuery boardQuery(JSONObject board){
        String id=board.optString("id"),key="board/"+id+"/";
        WorkItemQuery query=boardQueries.computeIfAbsent("board:"+id,unused->new WorkItemQuery());
        android.content.SharedPreferences settings=sortPreferences();
        query.setSort(settings.contains(key+"field")?
                new WorkItemQuery.Sort(settings.getString(key+"field",""),settings.getString(key+"direction","asc")):defaultSort());
        query.tags=visibleTags;
        return query;
    }

    private void saveBoardSort(JSONObject board, WorkItemQuery query, WorkItemQuery.Sort order){
        String key="board/"+board.optString("id")+"/";
        android.content.SharedPreferences.Editor settings=sortPreferences().edit();
        if(order==null){
            settings.remove(key+"field").remove(key+"direction").apply();
            query.setSort(defaultSort());
        }else settings.putString(key+"field",order.field()).putString(key+"direction",order.direction()).apply();
    }
    private void renderBoardColumns(JSONObject board,LinearLayout results,WorkItemQuery query){results.removeAllViews();dropColumns.clear();cardViews.clear();JSONArray columns=array(board,"columns");int count=0;long now=System.currentTimeMillis();for(int i=0;i<columns.length();i++){JSONObject column=at(columns,i);List<WorkItemQuery.Row> matches=query.apply(WorkItemQuery.rows(board,column),now);if(!query.showColumn(matches))continue;count++;columnView(board,column,matches,results);}if(count==0&&query.filtering())empty(results,"No matching work items. Clear search or filters to show all columns.");}
    private void columnView(JSONObject b,JSONObject c,List<WorkItemQuery.Row> matches,LinearLayout results){
        LinearLayout box=tile(results);box.setBackground(columnBackground(c,false));dropColumns.put(box,new ColumnDrop(box,c,sourceBoard->sourceBoard==b?c:null));LinearLayout head=new LinearLayout(this);head.setGravity(Gravity.CENTER_VERTICAL);box.addView(head);
        TextView toggle=text(c.optBoolean("collapsed")?"▸  ":"▾  ",20,INK,true);head.addView(toggle);
        TextView dot=text("●  ",20,parseColor(c.optString("color")),true);head.addView(dot);
        TextView title=text(c.optString("name")+"  "+matches.size(),17,INK,true);head.addView(title,new LinearLayout.LayoutParams(0,-2,1));if (sharing == null || sharing.writable(b.optString("id"))) {
            TextView add = action("+", () -> newWorkItem(b.optString("id"), c.optString("id")));
            add.setContentDescription(getString(R.string.new_work_item));
            head.addView(add);
        }
        head.addView(action("⋮",()->columnMenu(b,c)));
        LinearLayout body=vertical();box.addView(body);body.setVisibility(c.optBoolean("collapsed")?View.GONE:View.VISIBLE);
        head.setContentDescription((c.optBoolean("collapsed")?"Expand ":"Collapse ")+c.optString("name"));
        head.setOnClickListener(v->{boolean was=c.optBoolean("collapsed"),next=!was;put(c,"collapsed",next);if(!save()){put(c,"collapsed",was);return;}body.setVisibility(next?View.GONE:View.VISIBLE);toggle.setText(next?"▸  ":"▾  ");head.setContentDescription((next?"Expand ":"Collapse ")+c.optString("name"));});
        renderTagChips(body,c);
        renderCustomButtons(body,b,"column",c);
        for(WorkItemQuery.Row match:matches){JSONObject card=match.card;LinearLayout cardView=boardCard(b,c,card);LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(7);body.addView(swipeableCard(cardView,b,c,card),p);cardViews.put(card.optString("id"),cardView);}
    }
    private void newWorkItem(String boardId, String columnId) {
        JSONObject board = find(array(data, "boards"), boardId);
        if (board == null || col(board, columnId) == null) {
            error("Column unavailable", "Choose a column that is still on this board.");
            return;
        }
        if (sharing != null && !sharing.writable(boardId)) {
            error("Read-only board", "You need write access to add work items.");
            return;
        }
        input(getString(R.string.new_work_item), "Title", "", name -> mutateBoard(board, draft -> {
            if (sharing != null && !sharing.writable(boardId)) throw new JSONException("Write access was removed.");
            JSONObject column = col(draft, columnId);
            if (column == null) throw new JSONException("Column no longer exists.");
            JSONObject card = new JSONObject().put("id", id()).put("title", name)
                    .put("tasks", new JSONArray()).put("comments", new JSONArray());
            array(column, "cards").put(card);
        }));
    }
    private LinearLayout boardCard(JSONObject board,JSONObject column,JSONObject card){
        LinearLayout view=vertical();view.setPadding(dp(12),dp(12),dp(12),dp(12));view.setBackground(workItemBackground(card,0));
        TextView title=text(card.optString("title"),16,INK,true);view.addView(title);
        renderTagChips(view,card);
        String description=card.optString("description","").split("\\n",-1)[0].trim();if(!description.isEmpty()){TextView snippet=text(description,14,MUTED,false);snippet.setMaxLines(2);snippet.setEllipsize(android.text.TextUtils.TruncateAt.END);snippet.setPadding(0,dp(5),0,0);view.addView(snippet);}
        String labels=card.optString("labels","").trim();if(!labels.isEmpty()){TextView tags=text("Labels  "+labels,13,ACCENT,true);tags.setPadding(0,dp(7),0,0);view.addView(tags);}
        StringBuilder detail=new StringBuilder();appendCardField(detail,"Due",card.optString("due"));appendCardField(detail,"Points",card.optString("points"));appendCardField(detail,"Priority",card.optString("priority"));appendCardField(detail,"Difficulty",card.optString("difficulty"));
        JSONObject metadata=card.optJSONObject("templateData");appendCardField(detail,"Preference",card.optString("userPreference",metadata==null?"":metadata.optString("userPreference","")));appendCardField(detail,"ADO",card.optString("ado"));appendCardField(detail,"SM",card.optString("sm"));
        if(detail.length()>0){TextView fields=text(detail.toString(),13,MUTED,false);fields.setPadding(0,dp(7),0,0);view.addView(fields);}
        JSONArray tasks=array(card,"tasks");if(tasks.length()>0){
            String key=board.optString("id")+"/"+card.optString("id");boolean open=expandedTasks.contains(key);
            TextView heading=text("",14,ACCENT,true);heading.setPadding(0,dp(8),0,dp(6));view.addView(heading);
            LinearLayout taskBody=vertical();taskBody.setVisibility(open?View.VISIBLE:View.GONE);view.addView(taskBody);
            Runnable updateHeading=()->{int done=0;for(int i=0;i<tasks.length();i++)if(at(tasks,i).optBoolean("done"))done++;heading.setText((taskBody.getVisibility()==View.VISIBLE?"▾  ":"▸  ")+"Tasks ("+done+"/"+tasks.length()+")");heading.setContentDescription((taskBody.getVisibility()==View.VISIBLE?"Collapse":"Expand")+" tasks for "+card.optString("title"));};
            updateHeading.run();heading.setOnClickListener(v->{boolean expand=taskBody.getVisibility()!=View.VISIBLE;taskBody.setVisibility(expand?View.VISIBLE:View.GONE);if(expand)expandedTasks.add(key);else expandedTasks.remove(key);updateHeading.run();});
            for(int pass=0;pass<2;pass++)for(int i=0;i<tasks.length();i++){JSONObject task=at(tasks,i);boolean done=task.optBoolean("done");if(done!=(pass==1))continue;CheckBox check=new CheckBox(this);check.setText(task.optString("title"));check.setTextColor(done?MUTED:INK);check.setTextSize(14);check.setChecked(done);if(done)check.setPaintFlags(check.getPaintFlags()|android.graphics.Paint.STRIKE_THRU_TEXT_FLAG);taskBody.addView(check);check.setOnLongClickListener(v->{v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);taskMenu(task,()->mutateBoard(board,draft->WorkItemRelations.taskToCard(draft,card.optString("id"),task.optString("id"))),()->new AlertDialog.Builder(this).setTitle("Delete task?").setNegativeButton("Cancel",null).setPositiveButton("Delete",(d,w)->mutateBoard(board,draft->{WorkItemRelations.Entry owner=WorkItemRelations.find(draft,card.optString("id"));if(owner==null)throw new JSONException("Work item not found.");remove(array(owner.card,"tasks"),task.optString("id"));})).show());return true;});check.setEnabled(sharing==null||sharing.writable(board.optString("id")));check.setOnCheckedChangeListener((button,checked)->{boolean before=task.optBoolean("done");put(task,"done",checked);if(!save()){put(task,"done",before);button.setOnCheckedChangeListener(null);button.setChecked(before);show();}else{button.setTextColor(checked?MUTED:INK);button.setPaintFlags(checked?button.getPaintFlags()|android.graphics.Paint.STRIKE_THRU_TEXT_FLAG:button.getPaintFlags()&~android.graphics.Paint.STRIKE_THRU_TEXT_FLAG);updateHeading.run();}});}
        }
        try{
            String parentId=card.optString("parentId","");if(!parentId.isEmpty()){WorkItemRelations.Entry parent=WorkItemRelations.find(board,parentId);if(parent!=null){TextView parentLink=text("↳ Parent: "+parent.card.optString("title"),14,ACCENT,true);parentLink.setPadding(0,dp(9),0,dp(4));parentLink.setOnClickListener(v->revealCard(board,parent.card.optString("id")));view.addView(parentLink);}else{TextView missing=text("Parent unavailable",13,MUTED,false);missing.setPadding(0,dp(8),0,0);view.addView(missing);}}
            ArrayList<WorkItemRelations.Entry> children=new ArrayList<>();for(WorkItemRelations.Entry entry:WorkItemRelations.entries(board))if(!card.optString("id").equals(entry.card.optString("id"))&&card.optString("id").equals(entry.card.optString("parentId")))children.add(entry);
            if(!children.isEmpty())addChildSection(view,board,card,children);
        }catch(JSONException e){TextView warning=text("Relationships unavailable",13,MUTED,false);view.addView(warning);}
        renderCustomButtons(view,board,"item",card);
        view.setOnClickListener(v->editCard(board,column,card));view.setOnLongClickListener(v->{v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);cardMenu(board,column,card);return true;});return view;
    }
    private void appendCardField(StringBuilder line,String label,String value){if(value==null||value.trim().isEmpty()||"null".equals(value))return;if(line.length()>0)line.append("  ·  ");line.append(label).append(": ").append(value.trim());}
    private void addChildSection(LinearLayout cardView,JSONObject board,JSONObject card,ArrayList<WorkItemRelations.Entry> children){
        String key=board.optString("id")+"/"+card.optString("id");boolean initiallyOpen=expandedChildren.contains(key);
        TextView toggle=text((initiallyOpen?"▾  ":"▸  ")+"Children ("+children.size()+")",14,ACCENT,true);toggle.setPadding(0,dp(10),0,dp(6));cardView.addView(toggle);
        LinearLayout content=vertical();content.setVisibility(initiallyOpen?View.VISIBLE:View.GONE);cardView.addView(content);
        JSONArray columns=array(board,"columns");for(WorkItemRelations.Entry child:children){
            TextView link=text(child.card.optString("title"),14,INK,true);link.setPadding(dp(4),dp(5),0,dp(3));link.setOnClickListener(v->revealCard(board,child.card.optString("id")));link.setOnLongClickListener(v->{v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);cardMenu(board,child.column,child.card);return true;});content.addView(link);
            int index=0;for(int i=0;i<columns.length();i++)if(at(columns,i)==child.column){index=i;break;}int progress=WorkItemRelations.columnProgress(index,columns.length());
            ProgressBar bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(100);bar.setProgress(progress);bar.setProgressTintList(ColorStateList.valueOf(parseColor(child.column.optString("color"))));bar.setContentDescription("Column "+(index+1)+" of "+columns.length()+": "+child.column.optString("name"));LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,dp(6));p.bottomMargin=dp(8);content.addView(bar,p);
        }
        toggle.setContentDescription((initiallyOpen?"Collapse":"Expand")+" children of "+card.optString("title"));toggle.setOnClickListener(v->{boolean open=content.getVisibility()!=View.VISIBLE;content.setVisibility(open?View.VISIBLE:View.GONE);if(open)expandedChildren.add(key);else expandedChildren.remove(key);toggle.setText((open?"▾  ":"▸  ")+"Children ("+children.size()+")");toggle.setContentDescription((open?"Collapse":"Expand")+" children of "+card.optString("title"));});
    }
    private void revealCard(JSONObject board,String id){
        boardQuery(board).clear();try{WorkItemRelations.Entry entry=WorkItemRelations.find(board,id);if(entry==null){Toast.makeText(this,"Work item not found",Toast.LENGTH_SHORT).show();return;}if(entry.column.optBoolean("collapsed")){put(entry.column,"collapsed",false);if(!save()){put(entry.column,"collapsed",true);return;}}
            current=board.optString("id");tab="boards";show();View target=cardViews.get(id);if(target==null)return;ScrollView scroll=boardScroll;
            target.getViewTreeObserver().addOnGlobalLayoutListener(new android.view.ViewTreeObserver.OnGlobalLayoutListener(){@Override public void onGlobalLayout(){target.getViewTreeObserver().removeOnGlobalLayoutListener(this);if(scroll!=boardScroll||!target.isAttachedToWindow())return;Rect bounds=new Rect();target.getDrawingRect(bounds);scroll.offsetDescendantRectToMyCoords(target,bounds);scroll.smoothScrollTo(0,Math.max(0,bounds.top-dp(12)));target.setBackground(shape(BG,ACCENT));target.announceForAccessibility("Work item "+entry.card.optString("title"));target.postDelayed(()->target.setBackground(workItemBackground(entry.card,0)),1200);}});target.requestLayout();
        }catch(JSONException e){error("Could not find work item",e.getMessage());}
    }
    private int parseColor(String s){try{return Color.parseColor(s);}catch(Exception e){return ACCENT;}}
    private void taskMenu(JSONObject task,Runnable convert,Runnable delete){
        new AlertDialog.Builder(this).setTitle(task.optString("title")).setItems(new String[]{"Convert to work item","Delete task"},(d,n)->{if(n==0)convert.run();else delete.run();}).show();
    }
    private void cardMenu(JSONObject b,JSONObject c,JSONObject card){if(sharing!=null&&!sharing.writable(b.optString("id"))){editCard(b,c,card);return;}
        boolean child=!card.optString("parentId").isEmpty();ArrayList<String> actions=new ArrayList<>(Arrays.asList("Edit","Move to column","Move to board","Set or clear parent","Convert task to work item","Convert work item to task","Manage buttons"));if(child)actions.add("Transpose");actions.add("Manage tags");actions.add("Archive");actions.add("Delete");
        new AlertDialog.Builder(this).setTitle(card.optString("title")).setItems(actions.toArray(new String[0]),(dialog,choice)->{
            if(choice==0)editCard(b,c,card);
            else if(choice==1)moveCard(b,c,card);
            else if(choice==2)chooseBoard(b,card);
            else if(choice==3)chooseParent(b,card);
            else if(choice==4)chooseTaskToConvert(b,card);
            else if(choice==5)convertToTask(b,card);
            else if(choice==6)manageButtons(b.optString("id"),"item",card.optString("id"));
            else if(child&&choice==7)mutateBoard(b,draft->WorkItemRelations.transpose(draft,card.optString("id")));
            else if(choice==actions.size()-3)chooseTags(b,c,card,ResourceTags.Scope.ITEM);
            else if(choice==actions.size()-2)mutateBoard(b,draft->WorkItemArchive.archive(draft,card.optString("id"),System.currentTimeMillis()));
            else new AlertDialog.Builder(this).setTitle("Delete work item?").setMessage("This permanently deletes the item and removes its children's parent links.").setNegativeButton("Cancel",null).setPositiveButton("Delete",(d,w)->mutateBoard(b, draft->{WorkItemRelations.Entry entry=WorkItemRelations.find(draft,card.optString("id"));if(entry==null)throw new JSONException("Work item not found.");if(WorkItemRelations.hasArchivedChild(draft,card.optString("id")))throw new JSONException("This item has archived children; deleting it is not supported yet.");for(WorkItemRelations.Entry item:WorkItemRelations.entries(draft))if(card.optString("id").equals(item.card.optString("parentId")))item.card.remove("parentId");WorkItemRelations.remove(entry.column,entry.card);})).show();
        }).show();
    }
    private void showArchive(JSONObject board) {
        JSONArray cards = WorkItemArchive.cards(board);
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle("Archive · " + board.optString("name")).setNegativeButton("Close", null);
        if (cards.length() == 0) {
            dialog.setMessage("No archived work items.").show();
            return;
        }
        String[] titles = new String[cards.length()];
        for (int i = 0; i < titles.length; i++) titles[i] = at(cards, i).optString("title");
        dialog.setItems(titles, (d, i) -> showArchivedItem(board, at(cards, i))).show();
    }

    private void showArchivedItem(JSONObject board, JSONObject archived) {
        try {
            JSONObject card = WorkItemArchive.details(board, archived);
            LinearLayout panel = vertical();
            pad(panel, 16);
            ScrollView scroll = new ScrollView(this);
            scroll.addView(panel);
            if (!card.optString("description").isEmpty()) editorNote(panel, "Description", card.optString("description"));
            if (!card.optString("labels").isEmpty()) editorNote(panel, "Labels", card.optString("labels"));
            JSONArray tasks = array(card, "tasks");
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = at(tasks, i);
                editorNote(panel, task.optBoolean("done") ? "Completed task" : "Task", task.optString("title"));
            }
            String comments = WorkItemComments.text(WorkItemComments.read(card));
            if (!comments.isEmpty()) editorNote(panel, "Comments", comments);
            renderTagChips(panel,card);
            renderArchiveHistory(panel, card);
            AlertDialog.Builder dialog = new AlertDialog.Builder(this).setTitle(card.optString("title"))
                    .setView(scroll).setNegativeButton("Back", (d, w) -> showArchive(board));
            if (sharing == null || sharing.writable(board.optString("id"))) {
                dialog.setPositiveButton("Restore", (d, w) -> restoreArchivedItem(board, archived));
            }
            dialog.show();
        } catch (JSONException e) {
            error("Could not open archived work item", e.getMessage());
        }
    }

    private void restoreArchivedItem(JSONObject board, JSONObject card) {
        JSONArray columns = array(board, "columns");
        String columnId = card.optString("listId");
        if (WorkItemArchive.index(columns, columnId) >= 0) {
            restoreArchivedItem(board, card, columnId);
            return;
        }
        String[] names = new String[columns.length()];
        for (int i = 0; i < names.length; i++) names[i] = at(columns, i).optString("name");
        new AlertDialog.Builder(this).setTitle("Choose a column on this board")
                .setItems(names, (d, i) -> restoreArchivedItem(board, card, at(columns, i).optString("id")))
                .setNegativeButton("Cancel", (d, w) -> showArchivedItem(board, card)).show();
    }

    private void restoreArchivedItem(JSONObject board, JSONObject card, String columnId) {
        mutateBoard(board, draft -> WorkItemArchive.restore(draft, card.optString("id"), columnId, System.currentTimeMillis()));
    }

    private void renderArchiveHistory(LinearLayout panel, JSONObject card) {
        JSONArray history = array(card, "archiveHistory");
        for (int i = history.length() - 1; i >= 0; i--) {
            JSONObject event = at(history, i);
            editorNote(panel, event.optString("action"), java.text.DateFormat.getDateTimeInstance()
                    .format(new java.util.Date(event.optLong("at"))));
        }
        JSONArray moves = array(card, "columnHistory");
        for (int i = moves.length() - 1; i >= 0; i--) {
            JSONObject move = at(moves, i);
            editorNote(panel, move.optString("toColumnTitle", "Column change"), move.optString("at"));
        }
        if (history.length() == 0 && moves.length() == 0) editorNote(panel, "History", "No history recorded.");
    }

    interface BoardMutation{void apply(JSONObject board) throws JSONException;}
    private void mutateBoard(JSONObject original,BoardMutation action){JSONObject previous=data;try{JSONObject draft=new JSONObject(data.toString());JSONObject board=find(array(draft,"boards"),original.optString("id"));if(board==null)throw new JSONException("Board not found.");action.apply(board);data=draft;if(!save())data=previous;show();}catch(JSONException e){data=previous;error("Could not update work item",e.getMessage());}}
    private void chooseParent(JSONObject board,JSONObject card){try{ArrayList<WorkItemRelations.Entry> choices=new ArrayList<>();for(WorkItemRelations.Entry e:WorkItemRelations.entries(board))if(WorkItemRelations.canParent(board,card.optString("id"),e.card.optString("id")))choices.add(e);CharSequence[] names=new CharSequence[choices.size()+1];names[0]="No parent";for(int i=0;i<choices.size();i++){WorkItemRelations.Entry choice=choices.get(i);names[i+1]=columnChoiceLabel(choice.card.optString("title")+" · "+choice.column.optString("name"),choice.column);}new AlertDialog.Builder(this).setTitle("Choose parent").setItems(names,(d,n)->mutateBoard(board,draft->WorkItemRelations.setParent(draft,card.optString("id"),n==0?"":choices.get(n-1).card.optString("id")))).show();}catch(JSONException e){error("Cannot choose parent",e.getMessage());}}
    private void chooseTaskToConvert(JSONObject board,JSONObject card){JSONArray tasks=array(card,"tasks");if(tasks.length()==0){error("No tasks","Add a checklist task first.");return;}String[] names=new String[tasks.length()];for(int i=0;i<names.length;i++)names[i]=at(tasks,i).optString("title");new AlertDialog.Builder(this).setTitle("Convert task to work item").setItems(names,(d,n)->{String id=at(tasks,n).optString("id");mutateBoard(board,draft->WorkItemRelations.taskToCard(draft,card.optString("id"),id));}).show();}
    private void convertToTask(JSONObject board,JSONObject card){new AlertDialog.Builder(this).setTitle("Convert to task?").setMessage("The item becomes a checklist task on its parent. Only its title and completion state are kept; description, labels, comments and other fields will be removed. The item must have a parent and no tasks or children.").setNegativeButton("Cancel",null).setPositiveButton("Convert",(d,w)->mutateBoard(board,draft->WorkItemRelations.cardToTask(draft,card.optString("id")))).show();}
    private void chooseBoard(JSONObject source,JSONObject card){JSONArray boards=array(data,"boards");ArrayList<JSONObject> targets=new ArrayList<>();for(int i=0;i<boards.length();i++)if(at(boards,i)!=source)targets.add(at(boards,i));if(targets.isEmpty()){error("No other boards","Create another board first.");return;}String[] names=new String[targets.size()];for(int i=0;i<names.length;i++)names[i]=path(targets.get(i));new AlertDialog.Builder(this).setTitle("Move to board").setItems(names,(d,n)->moveAcrossBoards(source,targets.get(n),card)).show();}
    private void moveAcrossBoards(JSONObject source,JSONObject destination,JSONObject card){
        if(!card.optString("parentId").isEmpty()){new AlertDialog.Builder(this).setTitle("Move parent family?").setMessage("Move the root parent and all descendants, or move this item and its descendants and detach it from its parent.").setNegativeButton("Cancel",null).setNeutralButton("This item",(d,w)->applyBoardMove(source,destination,card,false)).setPositiveButton("Root family",(d,w)->applyBoardMove(source,destination,card,true)).show();}
        else applyBoardMove(source,destination,card,false);
    }
    private void applyBoardMove(JSONObject source,JSONObject destination,JSONObject card,boolean root){JSONObject previous=data;try{JSONObject draft=new JSONObject(data.toString());JSONObject from=find(array(draft,"boards"),source.optString("id")),to=find(array(draft,"boards"),destination.optString("id"));if(from==null||to==null)throw new JSONException("Board no longer exists.");WorkItemRelations.moveFamily(from,to,card.optString("id"),root);data=draft;if(!save()){data=previous;return;}show();Toast.makeText(this,"Moved to "+path(find(array(data,"boards"),destination.optString("id"))),Toast.LENGTH_SHORT).show();}catch(JSONException e){data=previous;error("Could not move work item",e.getMessage());}}
    private View swipeableCard(View cardView,JSONObject board,JSONObject column,JSONObject card){
        FrameLayout wrapper=new FrameLayout(this);
        TextView indicator=text("",14,ACCENT,true);
        indicator.setMaxLines(3);
        indicator.setEllipsize(android.text.TextUtils.TruncateAt.END);
        indicator.setPadding(dp(8),0,dp(8),0);
        indicator.setVisibility(View.INVISIBLE);
        indicator.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        wrapper.addView(indicator,new FrameLayout.LayoutParams(-1,-2,Gravity.CENTER_VERTICAL));
        wrapper.addView(cardView,new FrameLayout.LayoutParams(-1,-2));
        cardView.setOnTouchListener(new CardTouch(board,column,card,indicator));
        return wrapper;
    }

    /** A horizontal swipe runs a rule; holding first reserves the gesture for card pickup. */
    private final class CardTouch implements View.OnTouchListener {
        private final JSONObject board,from,card;
        private final int slop = ViewConfiguration.get(MainActivity.this).getScaledTouchSlop();
        private final int holdSlop = Math.max(slop, dp(14));
        private final int dragSlop = Math.max(2 * slop, dp(18));
        private final TextView swipeIndicator;
        private String previewTrigger;
        private View source,highlight; private TextView ghost;
        private boolean held,moved,cancelled,scrollScheduled,swiping,swipeReady; private float downX,downY,holdX,holdY,x,y; private long touchStartedAt;
        private final Rect scrollBounds = new Rect();
        private final int[] screenOrigin = new int[2];
        private ScrollView dragScroll;
        private View boardTargets,hiddenNestedBoards;
        private ViewTreeObserver.OnPreDrawListener settleDragLayout;
        private int dragLayoutOffset;
        private long lastScrollFrame;
        private float scrollRemainder;
        private final Runnable pickup=this::pickUpCard;
        private final Runnable longSwipePreview = () -> {
            if (swiping && source != null && source.isAttachedToWindow()) {
                updateSwipe(source,x-downX,android.os.SystemClock.uptimeMillis()-touchStartedAt);
            }
        };
        private void pickUpCard(){
            if(cancelled||source==null||!source.isAttachedToWindow())return;
            held=true;
            holdX=x;
            holdY=y;
            source.getParent().requestDisallowInterceptTouchEvent(true);
            source.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            source.setAlpha(.45f);
        }
        private final Runnable scrollTick = this::scrollDrag;
        private float dragScrollSpeed() {
            if (dragScroll == null || dragScroll != boardScroll || !held || !moved || settleDragLayout != null
                    || !screenBounds(root,scrollBounds)) return 0f;
            return DragAutoScroll.speedFraction(y,scrollBounds.top,scrollBounds.bottom) * dp(1600);
        }
        private void scheduleDragScroll() {
            if (scrollScheduled || dragScrollSpeed() == 0f) return;
            lastScrollFrame = android.os.SystemClock.uptimeMillis();
            scrollRemainder = 0f;
            scrollScheduled = true;
            dragScroll.postOnAnimation(scrollTick);
        }
        private void scrollDrag() {
            scrollScheduled = false;
            float speed = dragScrollSpeed();
            if (speed == 0f || !dragScroll.canScrollVertically(speed < 0 ? -1 : 1)) return;
            long now = android.os.SystemClock.uptimeMillis();
            if (scrollRemainder * speed < 0) scrollRemainder = 0f;
            scrollRemainder += speed * Math.min(32L,now-lastScrollFrame) / 1000f;
            lastScrollFrame = now;
            int delta = (int)scrollRemainder;
            scrollRemainder -= delta;
            if (delta != 0) {
                dragScroll.scrollBy(0,delta);
                updateTarget();
            }
            scrollScheduled = true;
            dragScroll.postOnAnimation(scrollTick);
        }
        CardTouch(JSONObject board,JSONObject from,JSONObject card,TextView swipeIndicator){
            this.board=board;this.from=from;this.card=card;
            this.swipeIndicator=swipeIndicator;
        }
        @Override public boolean onTouch(View view,android.view.MotionEvent event){
            switch(event.getActionMasked()){
                case android.view.MotionEvent.ACTION_DOWN:
                    source=view;held=false;moved=false;cancelled=false;swiping=false;swipeReady=false;previewTrigger=null;touchStartedAt=event.getEventTime();downX=x=event.getRawX();downY=y=event.getRawY();
                    view.postDelayed(pickup,ViewConfiguration.getLongPressTimeout());return true;
                case android.view.MotionEvent.ACTION_MOVE:
                    if(cancelled)return true;
                    x=event.getRawX();y=event.getRawY();
                    float dx=x-downX,dy=y-downY;
                    if (held) {
                        if (!moved && Math.hypot(x-holdX,y-holdY)>dragSlop) {
                            moved=true;
                            if (preferenceWritable(board.optString("id"))) createGhost();
                        }
                        if (ghost != null) {positionGhost();updateTarget();scheduleDragScroll();}
                        return true;
                    }
                    if(!moved&&Math.hypot(dx,dy)>holdSlop){
                        moved=true;
                        view.removeCallbacks(pickup);
                        if(Math.abs(dx)>Math.abs(dy)*1.5f&&(sharing==null||sharing.writable(board.optString("id")))){
                            swiping=true;
                            view.getParent().requestDisallowInterceptTouchEvent(true);
                            long wait = touchStartedAt + AutomationEngine.QUICK_SWIPE_MS + 1
                                    - android.os.SystemClock.uptimeMillis();
                            if (wait > 0) view.postDelayed(longSwipePreview,wait);
                        }
                    }
                    if(swiping){
                        updateSwipe(view,dx,android.os.SystemClock.uptimeMillis()-touchStartedAt);
                        return true;
                    }
                    return true;
                case android.view.MotionEvent.ACTION_UP:
                    if(cancelled)return true;
                    x=event.getRawX();y=event.getRawY();view.removeCallbacks(pickup);
                    if(swiping){
                        float distance=x-downX;
                        boolean committed=Math.abs(distance)>=swipeThreshold(view);
                        String trigger=AutomationEngine.swipeTrigger(distance,event.getEventTime()-touchStartedAt);
                        cleanup();
                        if(committed)runSwipe(board,card,trigger);
                        return true;
                    }
                    if (ghost != null) finishDrag(view);
                    else if (held) {
                        boolean openMenu = !moved && Math.hypot(x-holdX,y-holdY)<=dragSlop;
                        cleanup();
                        if (openMenu) cardMenu(board,from,card);
                    } else {cleanup();if(!moved)view.performClick();}
                    return true;
                case android.view.MotionEvent.ACTION_POINTER_DOWN:
                case android.view.MotionEvent.ACTION_CANCEL:
                    cancelled=true;view.removeCallbacks(pickup);cleanup();return true;
                default:return true;
            }
        }
        private float swipeThreshold(View view){
            return Math.min(dp(88),view.getWidth()*.35f);
        }
        private void updateSwipe(View view,float distance,long elapsedMs){
            float limit=Math.min(dp(116),view.getWidth()*.45f);
            view.setTranslationX(Math.max(-limit,Math.min(limit,distance)));
            boolean left=distance<0;
            String trigger=AutomationEngine.swipeTrigger(distance,elapsedMs);
            boolean triggerChanged=!trigger.equals(previewTrigger);
            if(triggerChanged){
                previewTrigger=trigger;
                FrameLayout.LayoutParams preview=new FrameLayout.LayoutParams(Math.round(limit),-2,
                        Gravity.CENTER_VERTICAL|(left?Gravity.RIGHT:Gravity.LEFT));
                swipeIndicator.setLayoutParams(preview);
                swipeIndicator.setGravity(left?Gravity.RIGHT:Gravity.LEFT);
                android.text.SpannableStringBuilder label=new android.text.SpannableStringBuilder();
                try{
                    List<AutomationEngine.SwipePreview> previews=AutomationEngine.swipePreviews(data,
                            automationBaseline==null?data:automationBaseline,
                            new AutomationEngine.Item(board,from,card),trigger,System.currentTimeMillis());
                    for(AutomationEngine.SwipePreview entry:previews){
                        if(label.length()>0)label.append(", ");
                        int start=label.length();
                        label.append(entry.name());
                        if(label.length()>start&&!entry.color().isEmpty())label.setSpan(
                                new android.text.style.ForegroundColorSpan(parseColor(entry.color())),
                                start,label.length(),android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                    }
                }catch(JSONException error){
                    android.util.Log.w("CodeKanbanAutomation","Could not preview swipe automations",error);
                }
                swipeIndicator.setText(label);
                swipeIndicator.setVisibility(label.length()==0?View.INVISIBLE:View.VISIBLE);
            }
            boolean ready=Math.abs(distance)>=swipeThreshold(view);
            swipeIndicator.setAlpha(ready?1f:.55f);
            if(ready&&(!swipeReady||triggerChanged))view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            swipeReady=ready;
        }
        private void createGhost(){
            dragScroll = boardScroll;
            adjustDragLayout();
            ghost=text(card.optString("title"),16,INK,true);pad(ghost,14);ghost.setBackground(shape(SURFACE,ACCENT));ghost.setElevation(dp(12));
            int width=Math.min(source.getWidth(),root.getWidth()-dp(32));
            ghost.measure(View.MeasureSpec.makeMeasureSpec(Math.max(1,width),View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(dp(100),View.MeasureSpec.AT_MOST));
            ghost.layout(0,0,ghost.getMeasuredWidth(),ghost.getMeasuredHeight());root.getOverlay().add(ghost);positionGhost();
        }
        private void positionGhost(){if(ghost==null)return;int[] loc=new int[2];root.getLocationOnScreen(loc);ghost.setTranslationX(x-loc[0]-ghost.getWidth()/2f);ghost.setTranslationY(y-loc[1]-ghost.getHeight()/2f);}
        private void adjustDragLayout() {
            hiddenNestedBoards = nestedBoardsSection;
            boardTargets = dropBoards.isEmpty() ? null : dragBoardTargets;
            if (hiddenNestedBoards == null && boardTargets == null) return;
            int scrollY = dragScroll.getScrollY();
            int hiddenHeight = 0;
            if (hiddenNestedBoards != null) {
                LinearLayout.LayoutParams params = (LinearLayout.LayoutParams) hiddenNestedBoards.getLayoutParams();
                hiddenHeight = hiddenNestedBoards.getHeight() + params.topMargin + params.bottomMargin;
                hiddenNestedBoards.setVisibility(View.GONE);
            }
            final int removedHeight = hiddenHeight;
            settleDragLayout = () -> {
                dragScroll.getViewTreeObserver().removeOnPreDrawListener(settleDragLayout);
                settleDragLayout = null;
                if (dragScroll != boardScroll || !held) return true;
                // Preserve the column position when the panels above it change height.
                dragLayoutOffset = (boardTargets == null ? 0 : boardTargets.getHeight()) - removedHeight;
                dragScroll.scrollTo(0,scrollY + dragLayoutOffset);
                updateTarget();
                scheduleDragScroll();
                return true;
            };
            dragScroll.getViewTreeObserver().addOnPreDrawListener(settleDragLayout);
            if (boardTargets != null) boardTargets.setVisibility(View.VISIBLE);
        }
        private boolean screenBounds(View view, Rect bounds) {
            if (!view.isShown() || !view.getGlobalVisibleRect(bounds)) return false;
            view.getRootView().getLocationOnScreen(screenOrigin);
            bounds.offset(screenOrigin[0],screenOrigin[1]);
            return true;
        }
        private void finishDrag(View view) {
            updateTarget();
            ColumnDrop column = dropColumns.get(highlight);
            JSONObject destination = column == null ? null : column.destination().apply(board);
            JSONObject otherBoard = dropBoards.get(highlight);
            int restoredScroll = dragScroll.getScrollY() - dragLayoutOffset;
            cleanup();
            if (!preferenceWritable(board.optString("id")) || preferenceBoard(board.optString("id")) != board) return;
            if (otherBoard != null) {
                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                moveAcrossBoards(board, otherBoard, card);
            } else if (destination == null) {
                String hint = "all".equals(tab) ? "Drop on a column on this work item's board" : "Drop on a column or board to move";
                Toast.makeText(MainActivity.this,hint,Toast.LENGTH_SHORT).show();
            } else if (destination != from && transferCard(from,destination,card)) {
                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                refreshAtScroll(restoredScroll);
            }
        }
        private void highlightTarget(View target, boolean active) {
            if (target == null) return;
            ColumnDrop column = dropColumns.get(target);
            if (column != null) column.surface().setBackground(columnBackground(column.style(),active));
            else if (dropBoards.containsKey(target)) target.setBackground(shape(SURFACE,active?ACCENT:BORDER));
        }
        private void updateTarget(){
            View target = null;
            Rect bounds = new Rect();
            for (Map.Entry<View,ColumnDrop> candidate : dropColumns.entrySet()) {
                if (candidate.getValue().destination().apply(board) != null && screenBounds(candidate.getKey(), bounds)
                        && bounds.contains((int)x,(int)y)) {
                    target = candidate.getKey();
                    break;
                }
            }
            if (target == null) for (View boardTarget : dropBoards.keySet()) {
                if (screenBounds(boardTarget,bounds) && bounds.contains((int)x,(int)y)) {
                    target = boardTarget;
                    break;
                }
            }
            if (target == highlight) return;
            highlightTarget(highlight,false);
            highlight = target;
            highlightTarget(highlight,true);
            if (highlight != null) source.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        }
        private void cleanup(){
            swiping=false;
            if(source!=null){source.removeCallbacks(pickup);source.removeCallbacks(longSwipePreview);source.setAlpha(1f);source.setTranslationX(0f);if(source.getParent()!=null)source.getParent().requestDisallowInterceptTouchEvent(false);}
            swipeIndicator.setVisibility(View.INVISIBLE);
            if (dragScroll != null) {
                dragScroll.removeCallbacks(scrollTick);
                if (settleDragLayout != null) dragScroll.getViewTreeObserver().removeOnPreDrawListener(settleDragLayout);
                settleDragLayout = null;
                if (boardTargets != null) boardTargets.setVisibility(View.GONE);
                if (hiddenNestedBoards != null) hiddenNestedBoards.setVisibility(View.VISIBLE);
                if (dragLayoutOffset != 0) {
                    ScrollView scroll = dragScroll;
                    int restoredScroll = scroll.getScrollY() - dragLayoutOffset;
                    scroll.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
                        @Override public boolean onPreDraw() {
                            scroll.getViewTreeObserver().removeOnPreDrawListener(this);
                            if (scroll == boardScroll) scroll.scrollTo(0,restoredScroll);
                            return true;
                        }
                    });
                }
            }
            dragScroll = null;
            boardTargets = null;
            hiddenNestedBoards = null;
            dragLayoutOffset = 0;
            scrollScheduled = false;
            highlightTarget(highlight,false);highlight=null;
            if(ghost!=null){root.getOverlay().remove(ghost);ghost=null;}held=false;
        }
    }
    private void columnMenu(JSONObject b,JSONObject c){if(sharing!=null&&!sharing.writable(b.optString("id"))){error("Read-only board","You can view this board but cannot change its columns.");return;}new AlertDialog.Builder(this).setTitle(c.optString("name")).setItems(new String[]{"Rename","Change color","Manage buttons","User preference","Clear user preference","Manage tags","Delete column"},(d,w)->{if(w==0)input("Rename column","Name",c.optString("name"),s->{put(c,"name",s);save();show();});else if(w==1)new AlertDialog.Builder(this).setTitle("Column color").setItems(new String[]{"Indigo","Teal","Amber","Rose","Blue","Purple"},(x,n)->{put(c,"color",palette[n]);save();show();}).show();else if(w==2)manageButtons(b.optString("id"),"column",c.optString("id"));else if(w==3)preferenceRanking.start(b.optString("id"),c.optString("id"));else if(w==4)clearUserPreference(b.optString("id"),c.optString("id"));else if(w==5)chooseTags(b,c,c,ResourceTags.Scope.COLUMN);else if(array(b,"columns").length()==1)Toast.makeText(this,"Keep at least one column",Toast.LENGTH_SHORT).show();else new AlertDialog.Builder(this).setTitle("Delete column?").setMessage("Its work items will be deleted, and children in other columns will be detached.").setNegativeButton("Cancel",null).setPositiveButton("Delete",(x,n)->mutateBoard(b,draft->{JSONObject removed=find(array(draft,"columns"),c.optString("id"));if(removed==null)throw new JSONException("Column not found.");Set<String> ids=new HashSet<>();JSONArray cards=array(removed,"cards");for(int i=0;i<cards.length();i++){String id=at(cards,i).optString("id");if(WorkItemRelations.hasArchivedChild(draft,id))throw new JSONException("A work item has archived children; deleting this column is not supported yet.");ids.add(id);}for(WorkItemRelations.Entry item:WorkItemRelations.entries(draft))if(ids.contains(item.card.optString("parentId")))item.card.remove("parentId");remove(array(draft,"columns"),c.optString("id"));})).show();}).show();}
    private boolean canTag(JSONObject board,ResourceTags.Scope scope){
        return sharing==null||(scope==ResourceTags.Scope.BOARD?sharing.owner(board.optString("id")):sharing.writable(board.optString("id")));
    }

    private void renderTagChips(LinearLayout container,JSONObject resource){
        ButtonFlowLayout chips=null;
        for(String id:ResourceTags.ids(resource)){
            ResourceTags.Tag tag=visibleTags.get(id);
            if(tag==null)continue;
            if(chips==null){chips=new ButtonFlowLayout(this);container.addView(chips,new LinearLayout.LayoutParams(-1,-2));}
            TextView label=text(tag.name(),13,INK,true);
            label.setBackground(shape(SURFACE,parseColor(tag.color())));
            label.setPadding(dp(9),dp(4),dp(9),dp(4));
            chips.addView(label);
        }
    }

    private void tagsView(){
        ResourceTags.Tag selected=visibleTags.get(selectedTag);
        if(selected==null){
            button("New tag",()->editTag(null));
            if(visibleTags.isEmpty())empty("No tags yet.");
            for(ResourceTags.Tag tag:visibleTags.values()){
                LinearLayout row=tile();
                row.setBackground(roundedAccentBackground(parseColor(tag.color()),false));
                row.addView(text(tag.name(),17,INK,true));
                if(!tag.description().isEmpty())row.addView(text(tag.description(),14,MUTED,false));
                row.setOnClickListener(v->{selectedTag=tag.id();show();});
            }
            return;
        }
        content.addView(action("‹ All tags",()->{selectedTag="";show();}));
        LinearLayout detail=tile();
        detail.setBackground(roundedAccentBackground(parseColor(selected.color()),false));
        detail.addView(text(selected.name(),18,INK,true));
        if(!selected.description().isEmpty())detail.addView(text(selected.description(),14,MUTED,false));
        detail.addView(action("Edit tag",()->editTag(selected)));
        List<ResourceTags.Target> matches=new ArrayList<>();
        for(ResourceTags.Target target:ResourceTags.targets(data)){
            if(ResourceTags.has(target.resource(),selected.id()))matches.add(target);
        }
        if(matches.isEmpty())empty("This tag is not assigned to any resources.");
        for(ResourceTags.Scope scope:new ResourceTags.Scope[]{ResourceTags.Scope.BOARD,ResourceTags.Scope.COLUMN,ResourceTags.Scope.ITEM}){
            boolean heading=false;
            for(ResourceTags.Target target:matches){
                if(target.scope()!=scope)continue;
                if(!heading){section(scope==ResourceTags.Scope.BOARD?"Boards":scope==ResourceTags.Scope.COLUMN?"Columns":"Work items");heading=true;}
                LinearLayout row=tile();
                row.addView(text(scope==ResourceTags.Scope.BOARD?path(target.board()):
                        target.resource().optString(scope==ResourceTags.Scope.COLUMN?"name":"title"),16,INK,true));
                if(scope!=ResourceTags.Scope.BOARD){
                    String location=path(target.board());
                    if(target.archived())location+=" · Archive";
                    else if(scope==ResourceTags.Scope.ITEM)location+=" · "+target.column().optString("name");
                    row.addView(text(location,13,MUTED,false));
                }
                row.setOnClickListener(v->openTaggedResource(target));
            }
        }
    }

    private void openTaggedResource(ResourceTags.Target target){
        JSONObject board=target.board(), resource=target.resource();
        if(target.scope()==ResourceTags.Scope.ITEM&&!target.archived()){
            revealCard(board,resource.optString("id"));
            return;
        }
        current=board.optString("id");
        tab="boards";
        if(target.scope()==ResourceTags.Scope.COLUMN){
            boardQuery(board).clear();
            boolean wasCollapsed=resource.optBoolean("collapsed");
            if(wasCollapsed){put(resource,"collapsed",false);if(!save())put(resource,"collapsed",true);}
        }
        show();
        if(target.archived()){showArchivedItem(board,resource);return;}
        if(target.scope()==ResourceTags.Scope.COLUMN){
            for(Map.Entry<View,ColumnDrop> entry:dropColumns.entrySet()){
                if(entry.getValue().style()!=resource)continue;
                View column=entry.getKey();
                ScrollView scroll=boardScroll;
                column.getViewTreeObserver().addOnGlobalLayoutListener(new android.view.ViewTreeObserver.OnGlobalLayoutListener(){
                    @Override public void onGlobalLayout(){
                        column.getViewTreeObserver().removeOnGlobalLayoutListener(this);
                        if(scroll!=boardScroll||!column.isAttachedToWindow())return;
                        Rect bounds=new Rect();
                        column.getDrawingRect(bounds);
                        scroll.offsetDescendantRectToMyCoords(column,bounds);
                        scroll.smoothScrollTo(0,Math.max(0,bounds.top-dp(12)));
                    }
                });
                column.requestLayout();
                break;
            }
        }
    }

    private void editTag(ResourceTags.Tag previous){
        LinearLayout form=vertical();
        pad(form,16);
        ScrollView scroll=new ScrollView(this);
        scroll.addView(form);
        EditText name=field(form,"Name",previous==null?"":previous.name(),false);
        EditText description=field(form,"Description",previous==null?"":previous.description(),true);
        EditText color=field(form,"Color (hex)",previous==null?palette[0]:previous.color(),false);
        ButtonFlowLayout colors=new ButtonFlowLayout(this);
        for(String option:palette){
            TextView swatch=action("●",()->color.setText(option));
            swatch.setTextColor(parseColor(option));
            swatch.setContentDescription("Select "+option);
            colors.addView(swatch);
        }
        form.addView(colors,new LinearLayout.LayoutParams(-1,-2));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle(previous==null?"New tag":"Edit tag")
                .setView(scroll).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();
        dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{
            String title=name.getText().toString().trim(), hex=color.getText().toString().trim();
            if(title.isEmpty()||title.length()>80){name.setError("Enter a name up to 80 characters.");return;}
            if(!hex.matches("#[0-9a-fA-F]{6}")){color.setError("Enter a color such as #6366F1.");return;}
            String detail=description.getText().toString().trim();
            if(detail.length()>500){description.setError("Use at most 500 characters.");return;}
            String id=previous==null?id():previous.id();
            for(ResourceTags.Tag tag:ResourceTags.catalog(data).values()){
                if(!id.equals(tag.id())&&title.equalsIgnoreCase(tag.name())){name.setError("A tag already uses this name.");return;}
            }
            ResourceTags.Tag tag=new ResourceTags.Tag(id,title,detail,hex,Math.max(System.currentTimeMillis(),previous==null?0:previous.updatedAt()+1));
            if(saveTagChanges(draft->{
                ResourceTags.define(draft,tag);
                for(ResourceTags.Target target:ResourceTags.targets(draft)){
                    if(!target.archived()&&canTag(target.board(),target.scope()))ResourceTags.refreshDefinition(target.resource(),tag);
                }
            })){selectedTag=id;dialog.dismiss();show();}
        }));
        dialog.show();
    }

    private void chooseTags(JSONObject board,JSONObject column,JSONObject resource,ResourceTags.Scope scope){
        if(!canTag(board,scope)){error("Cannot edit tags","You need permission to change this resource.");return;}
        String boardId=board.optString("id"),columnId=column==null?"":column.optString("id"),resourceId=resource.optString("id");
        List<ResourceTags.Tag> choices=new ArrayList<>(ResourceTags.catalog(data).values());
        if(choices.isEmpty()){
            new AlertDialog.Builder(this).setTitle("Manage tags").setMessage("Create a tag in the Tags tab first.")
                    .setNegativeButton("Close",null).setPositiveButton("Open Tags",(d,w)->{tab="tags";selectedTag="";show();}).show();
            return;
        }
        CharSequence[] titles=new CharSequence[choices.size()];
        boolean[] before=new boolean[choices.size()];
        for(int i=0;i<choices.size();i++){
            ResourceTags.Tag tag=choices.get(i);
            android.text.SpannableString title=new android.text.SpannableString(tag.name());
            title.setSpan(new android.text.style.ForegroundColorSpan(parseColor(tag.color())),0,title.length(),android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            titles[i]=title;
            before[i]=ResourceTags.has(resource,tag.id());
        }
        boolean[] selected=before.clone();
        new AlertDialog.Builder(this).setTitle("Manage tags").setMultiChoiceItems(titles,selected,(d,i,on)->selected[i]=on)
                .setNegativeButton("Cancel",null).setPositiveButton("Save",(d,w)->{
                    if(Arrays.equals(before,selected))return;
                    if(saveTagChanges(draft->{
                        JSONObject liveBoard=find(array(draft,"boards"),boardId);
                        if(liveBoard==null||!canTag(liveBoard,scope))throw new JSONException("This resource is no longer editable.");
                        JSONObject target=liveBoard;
                        if(scope!=ResourceTags.Scope.BOARD){
                            JSONObject liveColumn=col(liveBoard,columnId);
                            if(scope==ResourceTags.Scope.COLUMN)target=liveColumn;
                            else{
                                WorkItemRelations.Entry entry=WorkItemRelations.find(liveBoard,resourceId);
                                target=entry==null?null:entry.card;
                            }
                        }
                        if(target==null)throw new JSONException("This resource is no longer available.");
                        Map<String,ResourceTags.Tag> catalog=ResourceTags.catalog(draft);
                        for(int i=0;i<choices.size();i++){
                            if(before[i]==selected[i])continue;
                            ResourceTags.Tag tag=catalog.get(choices.get(i).id());
                            if(tag==null)continue;
                            ResourceTags.assign(target,tag,selected[i]);
                            ResourceTags.define(draft,tag);
                        }
                    }))refreshKeepingScroll();
                }).show();
    }

    private boolean saveTagChanges(BoardMutation change){
        JSONObject previous=data;
        try{
            JSONObject draft=BoardTemplate.copy(data);
            change.apply(draft);
            data=draft;
            if(save())return true;
        }catch(JSONException e){error("Could not save tags",e.getMessage());}
        data=previous;
        return false;
    }

    private void all(){
        String key = "all-work";
        WorkItemQuery query = boardQueries.computeIfAbsent(key, unused -> new WorkItemQuery());
        query.tags=visibleTags;
        Map<String,String> boardChoices=new LinkedHashMap<>();
        JSONArray boards=array(data,"boards");
        for(int i=0;i<boards.length();i++){
            JSONObject board=at(boards,i);
            if(board!=null)boardChoices.put(board.optString("id"),path(board));
        }
        query.parentBoards.retainAll(boardChoices.keySet());
        LinearLayout controls = vertical(), results = vertical();
        content.addView(controls);
        Runnable render = () -> renderAllWork(results, query);
        new WorkItemQueryControls(this, controls, query, expandedQueries.contains(key), render,
                open -> { if (open) expandedQueries.add(key); else expandedQueries.remove(key); }, INK, MUTED, boardChoices, null);
        LinearLayout options = new LinearLayout(this);
        options.setGravity(Gravity.CENTER_VERTICAL);
        CheckBox group = new CheckBox(this);
        group.setText("Group by board");
        group.setTextColor(INK);
        group.setChecked(allWorkGroupByBoard);
        group.setOnCheckedChangeListener((button, checked) -> { allWorkGroupByBoard = checked; render.run(); });
        options.addView(group, new LinearLayout.LayoutParams(0, -2, 1));
        options.addView(action("Collapse all", () -> {
            for (CrossBoardColumns.Column column : CrossBoardColumns.joined(query.scopedBoards(array(data,"boards")))) {
                collapsedAllWorkColumns.add(column.key);
                for (String boardId : column.destinations.keySet()) {
                    collapsedAllWorkGroups.add(new AllWorkGroup(column.key, boardId));
                }
            }
            render.run();
        }));
        content.addView(options);
        content.addView(results);
        render.run();
    }

    private void renderAllWork(LinearLayout results, WorkItemQuery query) {
        results.removeAllViews();
        dropColumns.clear();
        List<CrossBoardColumns.Column> columns = CrossBoardColumns.joined(query.scopedBoards(array(data,"boards")));
        if (columns.isEmpty()) {
            empty(results,"No boards with columns available.");
            return;
        }
        long now = System.currentTimeMillis();
        int total = 0;
        for (CrossBoardColumns.Column column : columns) {
            List<WorkItemQuery.Row> matches = query.apply(column.rows, now);
            total += matches.size();
            LinearLayout box = tile(results), body = vertical();
            box.setBackground(columnBackground(column.firstColumn,false));
            View heading = allWorkHeader(box, body, column.firstColumn.optString("name"), matches.size(),
                    column.key, collapsedAllWorkColumns);
            ColumnDrop drop = new ColumnDrop(box,column.firstColumn,column::destination);
            dropColumns.put(heading,drop);
            if (!allWorkGroupByBoard) {
                dropColumns.put(body,drop);
                for (WorkItemQuery.Row row : matches) addAllWorkCard(body,row,true);
                continue;
            }
            Map<String,List<WorkItemQuery.Row>> byBoard = new HashMap<>();
            for (WorkItemQuery.Row row : matches) {
                byBoard.computeIfAbsent(row.board.optString("id"), id -> new ArrayList<>()).add(row);
            }
            for (String boardId : column.destinations.keySet()) {
                List<WorkItemQuery.Row> rows = byBoard.get(boardId);
                if (rows == null) continue;
                LinearLayout group = tile(body), cards = vertical();
                JSONObject board = rows.get(0).board, boardColumn = column.destination(board);
                group.setBackground(columnBackground(boardColumn,false));
                allWorkHeader(group,cards,path(board),rows.size(),new AllWorkGroup(column.key,boardId),collapsedAllWorkGroups);
                dropColumns.put(group,new ColumnDrop(group,boardColumn,source -> source == board ? boardColumn : null));
                for (WorkItemQuery.Row row : rows) addAllWorkCard(cards,row,false);
            }
        }
        if (query.filtering() && total == 0) empty(results,"No matching work items.");
    }

    private <K> View allWorkHeader(LinearLayout section, LinearLayout body, String title, int count,
                                   K key, Set<K> collapsed) {
        TextView heading = action("", () -> {
            if (!collapsed.remove(key)) collapsed.add(key);
            updateAllWorkHeading((TextView)section.getChildAt(0),body,title,count,collapsed.contains(key));
        });
        heading.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        heading.setTextColor(INK);
        section.addView(heading);
        section.addView(body);
        updateAllWorkHeading(heading,body,title,count,collapsed.contains(key));
        return heading;
    }

    private void updateAllWorkHeading(TextView heading, LinearLayout body, String title, int count, boolean closed) {
        heading.setText((closed?"▸  ":"▾  ")+title+"  ("+count+")");
        heading.setContentDescription((closed?"Expand ":"Collapse ")+title+", "+count+" work items");
        body.setVisibility(closed?View.GONE:View.VISIBLE);
    }

    private void addAllWorkCard(LinearLayout parent, WorkItemQuery.Row row, boolean showBoard) {
        if (showBoard) {
            TextView label = text(path(row.board),13,MUTED,true);
            label.setPadding(dp(12),dp(3),0,dp(3));
            parent.addView(label);
        }
        LinearLayout card = boardCard(row.board,row.column,row.card);
        LinearLayout.LayoutParams margin = new LinearLayout.LayoutParams(-1,-2);
        margin.bottomMargin = dp(7);
        parent.addView(swipeableCard(card,row.board,row.column,row.card),margin);
    }
    private void backupView(){if(ViewAs.active()){empty("Backup folders are specific to each phone and cannot be viewed or configured remotely. Return to your own account to manage this phone’s backups.");return;}
        String tree=getPreferences(MODE_PRIVATE).getString("backupTree","");
        String last=getPreferences(MODE_PRIVATE).getString("backupStatus","");
        section("Automatic backups");
        empty(tree.isEmpty()?"No backup folder selected. Your boards are currently only in app storage.":"Backup folder connected. "+(last.isEmpty()?"Waiting for a backup.":last));
        empty("Each save writes a separate snapshot to the folder you choose. Snapshots contain your boards, work items, defaults, column visibility, and theme.");
        button(tree.isEmpty()?"Choose backup folder":"Change backup folder",()->new AlertDialog.Builder(this).setTitle("Choose a backup folder").setMessage("The app will immediately back up its current data and continue after each save. After reinstalling, restore an existing snapshot before connecting a folder if you want the old boards back.").setNegativeButton("Cancel",null).setPositiveButton("Choose folder",(d,w)->{Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);startActivityForResult(intent,PICK_BACKUP_FOLDER);}).show());
        if(!tree.isEmpty())button("Back up now",()->{queueBackup();show();});
        section("Restore after reinstall");empty("Choose a previously saved code-kanban JSON snapshot. Restoring replaces the current app data. Afterwards, reconnect a backup folder for future saves.");
        button("Choose backup to restore",()->{Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json");intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivityForResult(intent,PICK_RESTORE_FILE);});
    }
    static void queueWidgetBackup(android.content.Context context,JSONObject data){
        android.content.SharedPreferences preferences=context.getSharedPreferences("MainActivity",MODE_PRIVATE);
        String tree=preferences.getString("backupTree","");
        if(tree.isEmpty())return;
        long sequence=BACKUP_SEQUENCE.incrementAndGet();
        String theme=preferences.getString("themeMode","device");
        boolean dark="dark".equals(theme)||"device".equals(theme)&&
                (context.getResources().getConfiguration().uiMode&android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                        ==android.content.res.Configuration.UI_MODE_NIGHT_YES;
        final String snapshot;
        try{snapshot=BackupStore.snapshot(data,dark,theme);}
        catch(JSONException error){return;}
        preferences.edit().putString("backupStatus","Backup in progress…").apply();
        BACKUPS.execute(()->{
            String status;
            try{
                BackupStore.write(context.getContentResolver(),Uri.parse(tree),snapshot);
                status="Last backup: "+java.text.DateFormat.getDateTimeInstance().format(new Date());
            }catch(Exception error){status="Backup failed: "+error.getMessage();}
            if(sequence==BACKUP_SEQUENCE.get()&&tree.equals(preferences.getString("backupTree","")))
                preferences.edit().putString("backupStatus",status).apply();
        });
    }
    private void queueBackup(){if(ViewAs.active())return;
        String tree=getPreferences(MODE_PRIVATE).getString("backupTree","");if(tree.isEmpty()||data==null)return;
        long sequence=BACKUP_SEQUENCE.incrementAndGet();getPreferences(MODE_PRIVATE).edit().putString("backupStatus","Backup in progress…").apply();
        final String snapshot;try{snapshot=BackupStore.snapshot(data,dark,themeMode());}catch(JSONException e){backupResult(tree,sequence,"Backup failed: "+e.getMessage(),false);return;}
        BACKUPS.execute(()->{try{BackupStore.write(getContentResolver(),Uri.parse(tree),snapshot);backupResult(tree,sequence,"Last backup: "+java.text.DateFormat.getDateTimeInstance().format(new Date()),true);}catch(Exception e){backupResult(tree,sequence,"Backup failed: "+e.getMessage(),false);}});
    }
    private void backupResult(String tree,long sequence,String status,boolean success){
        runOnUiThread(()->{if(sequence!=BACKUP_SEQUENCE.get()||!tree.equals(getPreferences(MODE_PRIVATE).getString("backupTree","")))return;getPreferences(MODE_PRIVATE).edit().putString("backupStatus",status).apply();if(!isFinishing()&&!isDestroyed()){if(!success)Toast.makeText(this,status,Toast.LENGTH_LONG).show();if(tab.equals("settings")&&backupExpanded)show();}});
    }
    @Override protected void onActivityResult(int request,int result,Intent resultData){
        super.onActivityResult(request,result,resultData);
        if(request==PICK_ALARM_SOUND){if(result==RESULT_OK&&resultData!=null&&soundChoice!=null){Uri picked=resultData.getParcelableExtra(android.media.RingtoneManager.EXTRA_RINGTONE_PICKED_URI);if(picked!=null){put(soundChoice,"soundUri",picked.toString());if(soundChoiceLabel!=null)soundChoiceLabel.setText(soundTitle(picked));}}soundChoice=null;soundChoiceLabel=null;return;}
        if(result!=RESULT_OK||resultData==null||resultData.getData()==null)return;Uri uri=resultData.getData();
        if(request==PICK_BACKUP_FOLDER){try{int flags=resultData.getFlags()&(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);if((flags&Intent.FLAG_GRANT_WRITE_URI_PERMISSION)==0)throw new SecurityException("The folder did not grant write access.");getContentResolver().takePersistableUriPermission(uri,flags);getPreferences(MODE_PRIVATE).edit().putString("backupTree",uri.toString()).putString("backupStatus","Backup in progress…").apply();show();queueBackup();}catch(Exception e){error("Could not connect folder",e.getMessage());}}
        else if(request==PICK_RESTORE_FILE){BACKUPS.execute(()->{try{JSONObject backup=BackupStore.validate(BackupStore.read(getContentResolver(),uri));runOnUiThread(()->{if(isFinishing()||isDestroyed())return;new AlertDialog.Builder(this).setTitle("Restore this backup?").setMessage("This replaces all current boards, work items, defaults, and theme with the selected snapshot. Make a backup of the current data first if you need it.").setNegativeButton("Cancel",null).setPositiveButton("Restore",(d,w)->restoreBackup(backup)).show();});}catch(Exception e){runOnUiThread(()->{if(!isFinishing()&&!isDestroyed())error("Could not restore backup",e.getMessage());});}});}
    }
    private void restoreBackup(JSONObject backup){try{JSONObject previous=data;String previousTheme=themeMode();data=BoardTemplate.copy(backup.getJSONObject("data"));ReminderSubscriptions.prepare(this,data,true);suppressAutomationOnce=true;getPreferences(MODE_PRIVATE).edit().putString("themeMode",backup.optString("themeMode",backup.getBoolean("darkMode")?"dark":"light")).apply();if(save()){current="";tab="boards";recreate();}else{data=previous;getPreferences(MODE_PRIVATE).edit().putString("themeMode",previousTheme).apply();}}catch(JSONException e){error("Could not restore backup",e.getMessage());}}
    @Override public JSONObject cloudData(){return data;}
    @Override public void onWindowFocusChanged(boolean focused){super.onWindowFocusChanged(focused);if(focused&&accountSettings!=null)accountSettings.apply();if(focused&&cloudSync!=null)cloudSync.apply();if(focused&&sharing!=null)sharing.apply();if(focused&&ViewAs.active()&&!ViewAs.guest()&&cloudSync!=null&&!cloudSync.linked()&&!cloudSync.busy())cloudSync.link(ViewAs.uploadOnConnect());if(focused&&developerUiDirty&&"settings".equals(tab)){developerUiDirty=false;refreshKeepingScroll();}if(focused&&preferenceRanking!=null)preferenceRanking.resume();}
    @Override public void cloudStatus(){if(ViewAs.active()&&cloudSync.linked()){ViewAs.linked();if(hasWindowFocus())refreshKeepingScroll();}if(cloudStatusLabel!=null&&cloudStatusLabel.isAttachedToWindow())cloudStatusLabel.setText(cloudSummary());}
    private String cloudSummary(){com.google.firebase.auth.FirebaseUser user=cloudSync.auth.getCurrentUser();return (user==null?"Not signed in":ViewAs.email(user))+"\n"+cloudSync.status()+(sharing==null?"":"\n"+sharing.status());}
    @Override public boolean cloudApply(JSONArray boards,boolean initial){
        try{JSONArray combined=new JSONArray(boards.toString());if(data!=null){JSONArray current=data.getJSONArray("boards");for(int i=0;i<current.length();i++)if(current.getJSONObject(i).has("_shared"))combined.put(current.getJSONObject(i));}return applyIncomingBoards(combined,initial);}catch(JSONException e){error("Could not merge cloud boards",e.getMessage());return false;}
    }
    @Override public boolean sharedApply(JSONArray shared){
        if(data==null||!hasWindowFocus())return false;
        try{JSONArray combined=new JSONArray(),current=data.getJSONArray("boards");Set<String> owned=new HashSet<>();String user=cloudSync.auth.getCurrentUser()==null?"":ViewAs.uid(cloudSync.auth.getCurrentUser());for(int i=0;i<shared.length();i++){JSONObject b=shared.getJSONObject(i);if(user.equals(b.getJSONObject("_shared").optString("ownerId")))owned.add(BoardPermissions.sharedId(b));JSONObject previous=find(current,b.optString("id"));if(previous!=null){for(String key:new String[]{"boardButtonsCollapsed","skipDefaultPrompt"})if(previous.has(key))b.put(key,previous.get(key));JSONArray columns=b.getJSONArray("columns"),old=previous.getJSONArray("columns");for(int c=0;c<columns.length();c++){JSONObject before=find(old,columns.getJSONObject(c).optString("id"));if(before!=null&&before.has("collapsed"))columns.getJSONObject(c).put("collapsed",before.get("collapsed"));}}}
            for(int i=0;i<current.length();i++){JSONObject b=current.getJSONObject(i);if(!b.has("_shared")&&!owned.contains(b.optString("id"))){if(owned.contains(b.optString("parent")))b=BoardTemplate.copy(b).put("parent",BoardPermissions.localId(b.optString("parent")));combined.put(b);}}for(int i=0;i<shared.length();i++)combined.put(shared.getJSONObject(i));boolean saved=applyIncomingBoards(combined,false);if(saved&&cloudSync!=null)cloudSync.localSaved(data);return saved;
        }catch(JSONException e){error("Could not merge shared boards",e.getMessage());return false;}
    }
    private boolean applyIncomingBoards(JSONArray boards,boolean initial){
        if(data==null||!hasWindowFocus())return false;JSONObject previous=data;
        try{if(!initial&&CloudRecords.canonical(data.getJSONArray("boards")).equals(CloudRecords.canonical(boards)))return true;
            if(initial&&!ViewAs.active()){android.util.AtomicFile backup=new android.util.AtomicFile(new File(getFilesDir(),"before-cloud-link.json"));FileOutputStream out=backup.startWrite();try{out.write(BackupStore.snapshot(data,dark,themeMode()).getBytes(StandardCharsets.UTF_8));backup.finishWrite(out);}catch(Exception e){backup.failWrite(out);throw e;}}
            JSONObject draft=BoardTemplate.copy(data);draft.put("boards",new JSONArray(boards.toString()));ReminderSubscriptions.prepare(this,draft,true);data=draft;applyingCloud=true;suppressAutomationOnce=true;
            if(!save()){data=previous;return false;}show();return true;
        }catch(Exception e){data=previous;error("Could not receive cloud boards",e.getMessage());return false;}finally{applyingCloud=false;suppressAutomationOnce=false;}
    }
    private void disableEditor(View view){if(!(view instanceof ViewGroup))view.setEnabled(false);if(view instanceof ViewGroup){ViewGroup group=(ViewGroup)view;for(int i=0;i<group.getChildCount();i++)disableEditor(group.getChildAt(i));}}
    private void collaborationInvites(){
        sharing.invitations(list->{if(list.isEmpty()){Toast.makeText(this,"No pending invitations",Toast.LENGTH_LONG).show();return;}String[] labels=new String[list.size()];for(int i=0;i<list.size();i++)labels[i]=list.get(i).getString("boardName")+" · "+list.get(i).getString("role");new AlertDialog.Builder(this).setTitle("Board invitations").setItems(labels,(d,n)->new AlertDialog.Builder(this).setTitle(labels[n]).setMessage("Accept access to this board? Shared boards appear alongside your own boards.").setNegativeButton("Decline",(x,w)->sharing.respond(list.get(n),false,error->collaborationResult(error))).setPositiveButton("Accept",(x,w)->sharing.respond(list.get(n),true,error->collaborationResult(error))).show()).setNegativeButton("Close",null).show();},error->error("Could not load invitations",error));
    }
    private void collaborationResult(String message){if(message!=null)error("Collaboration",message);else{Toast.makeText(this,"Updated",Toast.LENGTH_SHORT).show();refreshKeepingScroll();}}
    private void boardPermissions(JSONObject b){LinearLayout panel=vertical();pad(panel,12);ScrollView scroll=new ScrollView(this);scroll.addView(panel);AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Board permissions · "+b.optString("name")).setView(scroll).setNegativeButton("Close",null).create();renderBoardPermissions(b,panel,dialog);dialog.show();}
    private void permissionAction(LinearLayout panel,AlertDialog dialog,String label,Runnable action){button(panel,label,()->{dialog.dismiss();action.run();});}
    private void renderBoardPermissions(JSONObject b,LinearLayout panel,AlertDialog dialog){
        String bid=b.optString("id");
        if(!b.has("_shared")){empty(panel,"Private board. Enable collaboration on its top-level board to share the board tree and configure inherited permissions.");permissionAction(panel,dialog,"Enable collaboration for this board tree",()->{JSONObject root=b;Set<String> seen=new HashSet<>();while(!root.optString("parent").isEmpty()&&seen.add(root.optString("id"))){JSONObject parent=find(array(data,"boards"),root.optString("parent"));if(parent==null||parent.has("_shared"))break;root=parent;}JSONObject selected=root;new AlertDialog.Builder(this).setTitle("Share board tree?").setMessage("This moves “"+selected.optString("name")+"” and its nested boards into shared cloud storage. You remain the owner. No one else gains access until you invite them. All collaborators must use an updated app, and the updated Firestore rules must be published.").setNegativeButton("Cancel",null).setPositiveButton("Enable",(d,w)->sharing.publish(data,selected.optString("id"),this::collaborationResult)).show();});return;}
        String id=BoardPermissions.sharedId(b),role=sharing.role(bid);empty(panel,"Your access: "+role+". The nearest explicit board permission takes precedence over inherited access. Only the owner can change permissions or board settings.");
        if(!sharing.owner(bid))return;
        permissionAction(panel,dialog,"Invite by email",()->{LinearLayout form=vertical();pad(form,20);EditText email=field(form,"Email","",false);email.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);Spinner roleChoice=new Spinner(this);roleChoice.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Read","Write"}));form.addView(roleChoice);form.addView(text("This creates an in-app invitation, not an email message. The recipient must sign in and verify this email, then open Cloud sync → Board invitations.",13,MUTED,false));new AlertDialog.Builder(this).setTitle("Invite collaborator").setView(form).setNegativeButton("Cancel",null).setPositiveButton("Invite",(d,w)->{String address=email.getText().toString().trim();if(!android.util.Patterns.EMAIL_ADDRESS.matcher(address).matches()){error("Invalid email","Enter a valid email address.");return;}sharing.invite(id,b.optString("name"),address,roleChoice.getSelectedItemPosition()==0?"read":"write",this::collaborationResult);}).show();});
        for(Map.Entry<String,String> member:sharing.members(id).entrySet()){String user=member.getKey(),explicit=sharing.explicitRole(id,user),effective=sharing.memberRole(id,user);permissionAction(panel,dialog,member.getValue()+" · "+effective+(explicit.equals("inherit")?" (inherited)":" (override)"),()->new AlertDialog.Builder(this).setTitle(member.getValue()).setItems(new String[]{"Inherit from parent","Read","Write","No access"},(d,n)->sharing.permission(id,user,new String[]{"inherit","read","write","none"}[n],this::collaborationResult)).show());}
        permissionAction(panel,dialog,"Pending invitations",()->sharing.sentInvites(id,list->{if(list.isEmpty()){Toast.makeText(this,"No pending invitations",Toast.LENGTH_SHORT).show();return;}String[] labels=new String[list.size()];for(int i=0;i<labels.length;i++)labels[i]=list.get(i).getString("email")+" · "+list.get(i).getString("role");new AlertDialog.Builder(this).setTitle("Revoke pending invitation").setItems(labels,(d,n)->sharing.revokeInvite(list.get(n),this::collaborationResult)).setNegativeButton("Close",null).show();},message->error("Could not load invitations",message)));
        permissionAction(panel,dialog,"New shared nested board",()->newSharedBoard(bid));
    }
    private void newSharedBoard(String parent){if(!sharing.owner(parent)){error("Owner access required","Only the owner can add nested shared boards.");return;}input("New shared nested board","Board name","",name->{try{JSONObject draft=BoardTemplate.copy(data),board=BoardTemplate.createBoard(template(),name,parent);draft.getJSONArray("boards").put(board);sharing.publish(draft,board.optString("id"),this::collaborationResult);}catch(JSONException e){error("Could not create board",e.getMessage());}});}
    private void cloudView(){
        if(ViewAs.guest()){empty("Unsigned profile · "+ViewAs.email()+"\nBoards and settings are saved separately on this phone. Sign up to keep them in a cloud account. If you already have an account with this email, sign in instead.");button("Sign up",()->unsignedAccount(true));button("Sign in",()->unsignedAccount(false));button("Stop viewing as",()->endViewing(false));return;}
        cloudStatusLabel=text(cloudSummary(),14,INK,false);pad(cloudStatusLabel,12);content.addView(cloudStatusLabel);
        empty("Sync your boards across devices using the same email/password account. Theme, release channel, templates, automation rules and reminder subscriptions stay local. Publish the supplied Firestore rules before connecting.");
        if(cloudSync.auth.getCurrentUser()==null){button("Sign in / Create account",this::cloudSignIn);}
        else{
            com.google.firebase.auth.FirebaseUser account=cloudSync.auth.getCurrentUser();
            if((!ViewAs.active()||ViewAs.managesAccount())&&!account.isEmailVerified())button("Send email verification",()->account.sendEmailVerification().addOnCompleteListener(this,t->{if(t.isSuccessful())Toast.makeText(this,"Verification email sent. Open its link, then refresh your account here.",Toast.LENGTH_LONG).show();else error("Could not send verification",t.getException().getMessage());}));
            if(!ViewAs.active()||ViewAs.managesAccount())button("Refresh account / collaboration",()->account.reload().addOnCompleteListener(this,t->{if(!t.isSuccessful()){error("Could not refresh account",t.getException().getMessage());return;}account.getIdToken(true).addOnCompleteListener(this,token->{ViewAs.refreshIdentity();sharing.refresh();developerAccess.refresh();ViewAs.register();show();});}));
            button("Board invitations",this::collaborationInvites);
            if(developerAccess.invitationCount()>0)button("Developer invitations ("+developerAccess.invitationCount()+")",this::developerInvitations);
            button("Upload / merge local boards",()->confirmCloudLink(true));button("Use cloud boards on this device",()->confirmCloudLink(false));
            if(cloudSync.linked())button("Retry sync",()->cloudSync.retry());
            if(ViewAs.active())button("End viewing session",()->endViewing(false));else button("Sign out",()->{cloudSync.signOut();show();});
        }
        if(!ViewAs.active()&&new File(getFilesDir(),"before-cloud-link.json").exists())button("Recover boards saved before connecting",()->new AlertDialog.Builder(this).setTitle("Recover local snapshot?").setMessage("This signs out and restores the local boards saved immediately before your most recent cloud connection. Cloud data stays unchanged while signed out.").setNegativeButton("Cancel",null).setPositiveButton("Recover",(d,w)->{try{String json;try(InputStream in=new FileInputStream(new File(getFilesDir(),"before-cloud-link.json"));ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] bytes=new byte[8192];int n;while((n=in.read(bytes))!=-1)out.write(bytes,0,n);json=out.toString("UTF-8");}JSONObject backup=BackupStore.validate(json);cloudSync.signOut();restoreBackup(backup);}catch(Exception e){error("Could not recover snapshot",e.getMessage());}}).show());
    }
    private void confirmCloudLink(boolean upload){
        if(cloudSync.busy()){Toast.makeText(this,"Already connecting",Toast.LENGTH_SHORT).show();return;}
        new AlertDialog.Builder(this).setTitle(upload?"Upload and merge boards?":"Use cloud boards?").setMessage(upload?"Your local boards will be uploaded to this account, and other cloud boards added to this device. If records have the same IDs, your local versions win. Only connect to an account you intend to share these boards with. A local recovery snapshot is saved first.":"This replaces this device's boards with this account's cloud boards, including an empty list if the account has none. A local recovery snapshot is saved first. Your device settings stay local.").setNegativeButton("Cancel",null).setPositiveButton("Connect",(d,w)->cloudSync.link(upload)).show();
    }
    private void unsignedAccount(boolean create){
        if(!ViewAs.guest())return;LinearLayout form=vertical();pad(form,20);EditText email=field(form,"Email",ViewAs.email(),false);email.setEnabled(false);EditText password=field(form,"Password","",false);password.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);form.addView(text(create?"Create an account with this email and upload this profile's boards and settings. Your developer account remains signed in separately.":"Sign in to the account with this email. This profile's local boards will be merged with its cloud boards; saved account settings will load.",13,MUTED,false));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle(create?"Sign up":"Sign in").setView(form).setNegativeButton("Cancel",null).setPositiveButton(create?"Sign up":"Sign in",null).create();dialog.setOnShowListener(x->dialog.getButton(-1).setOnClickListener(v->{String secret=password.getText().toString();if(secret.isEmpty()){password.setError("Enter a password");return;}dialog.setCancelable(false);dialog.getButton(-1).setEnabled(false);dialog.getButton(-2).setEnabled(false);ViewAs.signUpOrIn(secret,create,message->{if(isFinishing()||isDestroyed())return;dialog.setCancelable(true);dialog.getButton(-1).setEnabled(true);dialog.getButton(-2).setEnabled(true);if(message!=null){password.setError(message);return;}dialog.dismiss();detachCloud();resetCloud();recreate();});}));dialog.show();
    }
    private void cloudSignIn(){
        LinearLayout form=vertical();pad(form,20);EditText email=field(form,"Email","",false);email.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);EditText password=field(form,"Password","",false);password.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        form.addView(action("Reset password",()->{String address=email.getText().toString().trim();if(address.isEmpty()){email.setError("Enter your email address");return;}cloudSync.auth.sendPasswordResetEmail(address).addOnCompleteListener(this,task->{if(task.isSuccessful())Toast.makeText(this,"If this account exists, a reset email will be sent.",Toast.LENGTH_LONG).show();else error("Could not request password reset",task.getException()==null?"Try again":task.getException().getMessage());});}));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Cloud account").setView(form).setNegativeButton("Cancel",null).setNeutralButton("Create account",null).setPositiveButton("Sign in",null).create();
        dialog.setOnShowListener(d->{for(int which:new int[]{-1,-3})dialog.getButton(which).setOnClickListener(v->{String address=email.getText().toString().trim(),secret=password.getText().toString();if(address.isEmpty()||secret.isEmpty()){email.setError("Enter an email and password");return;}dialog.getButton(-1).setEnabled(false);dialog.getButton(-3).setEnabled(false);
            com.google.android.gms.tasks.Task<com.google.firebase.auth.AuthResult> task=which==-3?cloudSync.auth.createUserWithEmailAndPassword(address,secret):cloudSync.auth.signInWithEmailAndPassword(address,secret);
            task.addOnCompleteListener(this,result->{dialog.getButton(-1).setEnabled(true);dialog.getButton(-3).setEnabled(true);if(result.isSuccessful()){dialog.dismiss();show();}else password.setError(result.getException()==null?"Sign-in failed":result.getException().getMessage());});});});dialog.show();
    }
    @Override public void developerAccessChanged(){
        if(!developerAccess.isDeveloper()){
            developerExpanded=false;
            if(developerInviteDialog!=null)developerInviteDialog.dismiss();
            if(firestoreUsageDialog!=null)firestoreUsageDialog.dismiss();
        }
        developerUiDirty=true;if(hasWindowFocus()&&"settings".equals(tab)){developerUiDirty=false;refreshKeepingScroll();}
    }
    private void developerResult(String message){if(message!=null)error("Developer access",message);else{Toast.makeText(this,"Saved",Toast.LENGTH_SHORT).show();show();}}
    private void developerInvitations(){
        java.util.List<com.google.firebase.firestore.DocumentSnapshot> list=developerAccess.invitations();if(list.isEmpty())return;
        String[] labels=new String[list.size()];java.util.Arrays.fill(labels,"Developer access invitation");
        new AlertDialog.Builder(this).setTitle("Developer invitations").setItems(labels,(d,n)->new AlertDialog.Builder(this).setTitle("Accept developer access?").setMessage("This enables Developer settings and inviting other developers. It does not grant access to other users' boards or Firebase administration.").setNegativeButton("Decline",(x,w)->developerAccess.respond(list.get(n),false,this::developerResult)).setPositiveButton("Accept",(x,w)->developerAccess.respond(list.get(n),true,this::developerResult)).show()).setNegativeButton("Close",null).show();
    }
    private void inviteDeveloper(){
        if(!developerAccess.isDeveloper())return;LinearLayout form=vertical();pad(form,20);EditText email=field(form,"Email","",false);email.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        form.addView(text("Creates an in-app invitation. The recipient must verify this email and open Settings → Cloud sync → Developer invitations. Only a Firestore administrator can remove developer access.",13,MUTED,false));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Invite developers").setView(form).setNegativeButton("Cancel",null).setPositiveButton("Invite",null).create();developerInviteDialog=dialog;
        dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{String address=email.getText().toString().trim();if(!android.util.Patterns.EMAIL_ADDRESS.matcher(address).matches()){email.setError("Enter a valid email address");return;}dialog.getButton(-1).setEnabled(false);developerAccess.invite(address,message->{dialog.getButton(-1).setEnabled(true);if(message==null)dialog.dismiss();developerResult(message);});}));dialog.setOnDismissListener(d->{if(developerInviteDialog==dialog)developerInviteDialog=null;});dialog.show();
    }
    private void pendingDeveloperInvitations(){developerAccess.sent(list->{if(!developerAccess.isDeveloper())return;if(list.isEmpty()){Toast.makeText(this,"No pending invitations",Toast.LENGTH_SHORT).show();return;}String[] labels=new String[list.size()];for(int i=0;i<labels.length;i++)labels[i]=list.get(i).getString("email");new AlertDialog.Builder(this).setTitle("Your pending developer invitations").setItems(labels,(d,n)->new AlertDialog.Builder(this).setTitle("Revoke invitation?").setMessage(labels[n]).setNegativeButton("Cancel",null).setPositiveButton("Revoke",(x,w)->developerAccess.revoke(list.get(n),this::developerResult)).show()).setNegativeButton("Close",null).show();},message->error("Developer invitations",message));}
    @Override public JSONObject accountSettings(){try{return AccountPreferences.snapshot(data,themeMode(),getSharedPreferences("app_updates",MODE_PRIVATE).getString("channel","stable"));}catch(JSONException e){throw new IllegalStateException(e);}}
    @Override public boolean applyAccountSettings(JSONObject settings){
        if(!hasWindowFocus()||data==null)return false;String oldTheme=themeMode(),oldChannel=getSharedPreferences("app_updates",MODE_PRIVATE).getString("channel","stable");JSONObject previous=data;applyingAccountSettings=true;
        try{JSONObject next=AccountPreferences.apply(data,settings);String theme=settings.optString("themeMode","device"),channel=settings.optString("releaseChannel","stable");data=next;getPreferences(MODE_PRIVATE).edit().putString("themeMode",theme).apply();getSharedPreferences("app_updates",MODE_PRIVATE).edit().putString("channel",channel).apply();suppressAutomationOnce=true;if(!save()){data=previous;getPreferences(MODE_PRIVATE).edit().putString("themeMode",oldTheme).apply();getSharedPreferences("app_updates",MODE_PRIVATE).edit().putString("channel",oldChannel).apply();return false;}if(!oldTheme.equals(theme)){getIntent().putExtra("settingsOpen","settings".equals(tab));recreate();}else refreshKeepingScroll();return true;}catch(JSONException e){settingsError(e.getMessage());return false;}finally{applyingAccountSettings=false;}
    }
    @Override public void settingsError(String message){android.util.Log.w("CodeKanbanSettings",message);Toast.makeText(this,"Settings sync: "+message,Toast.LENGTH_LONG).show();}
    private boolean syncPending(){return cloudSync.pending()||sharing.pending()||developerAccess.pending()||accountSettings!=null&&accountSettings.pending();}
    private void viewAsUser(){if(ViewAs.active()||!developerAccess.isDeveloper())return;input("View as user","Account email","",email->{if(!android.util.Patterns.EMAIL_ADDRESS.matcher(email).matches()){error("Invalid email","Enter the user's account email.");return;}if(syncPending()){error("Sync in progress","Wait for pending board and settings changes to finish first.");return;}new AlertDialog.Builder(this).setTitle("View as "+email+"?").setMessage("Existing profiles open their real cloud data with their permissions. An email without a registered profile opens a separate local profile with defaults and a Sign up option. Your own boards stay hidden until you stop viewing.").setNegativeButton("Cancel",null).setPositiveButton("View as",(d,w)->{ProgressDialog progress=new ProgressDialog(this);progress.setMessage("Opening user…");progress.setCancelable(false);progress.show();ViewAs.begin(this,email,message->{progress.dismiss();if(message!=null){error("Could not view user",message);return;}detachCloud();try{JSONObject settings=ViewAs.seed();getPreferences(MODE_PRIVATE).edit().putString("themeMode",settings.optString("themeMode","device")).apply();getSharedPreferences("app_updates",MODE_PRIVATE).edit().putString("channel",settings.optString("releaseChannel","stable")).apply();}catch(JSONException ignored){}resetCloud();recreate();});}).show();});}
    private void detachCloud(){if(accountSettings!=null)accountSettings.detach();if(developerAccess!=null)developerAccess.detach(this);if(sharing!=null)sharing.detach(this);if(cloudSync!=null)cloudSync.detach(this);}
    private void resetCloud(){CloudSync.reset();CloudSharing.reset();DeveloperAccess.reset();}
    private void viewingMenu(View anchor){if(!ViewAs.active())return;PopupMenu menu=new PopupMenu(this,anchor);menu.getMenu().add("Stop viewing as");menu.setOnMenuItemClickListener(item->{endViewing(false);return true;});menu.show();}
    private void endViewing(boolean forced){if(!ViewAs.active())return;if(!forced&&syncPending()){error("Sync in progress","Wait for pending changes to finish before ending this session.");return;}detachCloud();resetCloud();ViewAs.end();getIntent().putExtra("settingsOpen",true);recreate();}
    private void editDefaultSort(){
        LinearLayout form=vertical();
        pad(form,16);
        WorkItemQuery.Sort current=defaultSort();
        Spinner field=new Spinner(this),direction=new Spinner(this);
        form.addView(text("Sort by",14,INK,true));
        field.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,WorkItemQueryControls.sortChoices()));
        field.setSelection(WorkItemQueryControls.sortIndex(current.field()));
        form.addView(field);
        form.addView(text("Sort direction",14,INK,true));
        direction.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Ascending","Descending"}));
        direction.setSelection(current.direction().equals("desc")?1:0);
        form.addView(direction);
        new AlertDialog.Builder(this).setTitle("Default board sort").setView(form)
                .setNegativeButton("Cancel",null).setPositiveButton("Save",(dialog,which)->{
                    String sort=WorkItemQueryControls.sortField(field.getSelectedItemPosition());
                    sortPreferences().edit().putString("default/field",sort)
                            .putString("default/direction",direction.getSelectedItemPosition()==1?"desc":"asc").apply();
                    refreshKeepingScroll();
                }).show();
    }

    private void settings(){
        section("Appearance");
        Spinner theme=new Spinner(this);theme.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Light Mode","Dark Mode","Follow Device"}));
        theme.setSelection("light".equals(themeMode())?0:"dark".equals(themeMode())?1:2);content.addView(theme);
        theme.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onNothingSelected(android.widget.AdapterView<?> parent){}public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){String selected=new String[]{"light","dark","device"}[position],previous=themeMode();if(!selected.equals(previous)){getPreferences(MODE_PRIVATE).edit().putString("themeMode",selected).apply();if(save()){Intent intent=getIntent();intent.putExtra("settingsOpen",true);recreate();}else getPreferences(MODE_PRIVATE).edit().putString("themeMode",previous).apply();}}});

        WorkItemQuery.Sort sort=defaultSort();
        String order=sort.field().isEmpty()?"Board order":WorkItemQuery.label(sort.field())+
                (sort.direction().equals("desc")?" · Descending":" · Ascending");
        content.addView(action("Default board sort · "+order,this::editDefaultSort));

        try{JSONObject t=template();JSONArray lists=t.getJSONArray("lists");
            TextView columnsToggle=action((defaultColumnsExpanded?"▾":"▸")+"  Default Columns",()->{defaultColumnsExpanded=!defaultColumnsExpanded;show();});columnsToggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);columnsToggle.setContentDescription((defaultColumnsExpanded?"Collapse":"Expand")+" Default Columns");content.addView(columnsToggle);
            if(defaultColumnsExpanded){
            empty("New boards copy this template. Existing boards are compared when opened. Changes here do not alter existing boards.");
            for(int i=0;i<lists.length();i++){final int index=i;JSONObject col=lists.getJSONObject(i);LinearLayout row=tile();TextView name=text("●  "+col.optString("title"),17,INK,true);row.addView(name);row.addView(text("Color: "+(col.optString("color").isEmpty()?"none":col.optString("color"))+"  ·  "+col.getJSONArray("cards").length()+" starter items",13,MUTED,false));row.setOnClickListener(v->editDefaultColumn(t,index));}
            button("+ Add default column",()->input("New default column","Column name","",name->{try{lists.put(BoardTemplate.empty(name,palette[lists.length()%palette.length]));saveTemplate(t);show();}catch(JSONException e){error("Invalid column",e.getMessage());}}));
            section("Full template");empty("Edit starter items, labels, archive and other extension template fields as JSON. Supported work-item fields appear in the editor; other fields are retained for future features.");button("Edit template JSON",()->editTemplateJson(t));
            }
        }catch(JSONException e){error("Invalid default template",e.getMessage());}

        TextView cloudToggle=action((cloudExpanded?"▾":"▸")+"  Cloud sync",()->{cloudExpanded=!cloudExpanded;show();});cloudToggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);content.addView(cloudToggle);if(cloudExpanded)cloudView();
        TextView backupToggle=action((backupExpanded?"▾":"▸")+"  Backup",()->{backupExpanded=!backupExpanded;show();});backupToggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);backupToggle.setContentDescription((backupExpanded?"Collapse":"Expand")+" Backup");content.addView(backupToggle);
        if(backupExpanded)backupView();
        TextView updatesToggle=action((updatesExpanded?"▾":"▸")+"  Updates",()->{updatesExpanded=!updatesExpanded;show();});updatesToggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);updatesToggle.setContentDescription((updatesExpanded?"Collapse":"Expand")+" Updates");content.addView(updatesToggle);
        if(updatesExpanded){
        button("Check for updates",()->{betaBuildStatus.refresh(true);new UpdateManager(this).check(true);});
        button(getString(R.string.changelog), this::showChangelog);
        TextView channelLabel=text("Release channel",16,INK,true);content.addView(channelLabel);
        Spinner channel=new Spinner(this);channel.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Stable","Beta"}));
        boolean beta = "beta".equals(getSharedPreferences("app_updates", MODE_PRIVATE).getString("channel", "stable"));
        channel.setSelection(beta ? 1 : 0);
        content.addView(channel);
        if (beta) {
            betaBuildRow = text("", 14, MUTED, false);
            betaBuildRow.setPadding(0, dp(8), 0, dp(8));
            content.addView(betaBuildRow);
        }
        channel.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onNothingSelected(android.widget.AdapterView<?> parent){}public void onItemSelected(android.widget.AdapterView<?> parent,View view,int position,long id){String selected=position==1?"beta":"stable";String previous=getSharedPreferences("app_updates",MODE_PRIVATE).getString("channel","stable");if(!selected.equals(previous)){getSharedPreferences("app_updates",MODE_PRIVATE).edit().putString("channel",selected).apply();if(ViewAs.guest())save();else if(accountSettings!=null)accountSettings.localSaved();show();new UpdateManager(MainActivity.this).check(true);}}});

        }
        if(developerAccess!=null&&developerAccess.isDeveloper()){TextView toggle=action((developerExpanded?"▾":"▸")+"  Developer settings",()->{developerExpanded=!developerExpanded;show();});toggle.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);content.addView(toggle);if(developerExpanded){if(!ViewAs.active()){
            button("View as user",this::viewAsUser);
            button("Firestore usage",this::showFirestoreUsage);
        }button("Invite developers",this::inviteDeveloper);button("Your pending developer invitations",this::pendingDeveloperInvitations);empty("Additional developer configuration will appear here in future updates. Developer access can only be removed through Firestore administration.");}}
    }
    private void showFirestoreUsage() {
        java.util.function.BooleanSupplier authorized = () -> !ViewAs.active()
                && developerAccess != null && developerAccess.isDeveloper();
        if (authorized.getAsBoolean()) {
            firestoreUsageDialog = FirestoreUsageDialog.show(this,authorized,ACCENT,INK,MUTED);
        }
    }
    private void showChangelog() {
        android.text.SpannableString entries = new android.text.SpannableString(getText(R.string.changelog_entries));
        for (android.text.Annotation heading : entries.getSpans(0, entries.length(), android.text.Annotation.class)) {
            if ("changelog".equals(heading.getKey()) && "date".equals(heading.getValue())) {
                entries.setSpan(new android.text.style.ForegroundColorSpan(ACCENT),
                        entries.getSpanStart(heading), entries.getSpanEnd(heading), android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
        }
        new AlertDialog.Builder(this)
                .setTitle(getString(R.string.changelog_title, BuildConfig.VERSION_CODE))
                .setMessage(entries)
                .setPositiveButton(android.R.string.ok, null)
                .show();
    }
    private void saveTemplate(JSONObject template){try{BoardTemplate.validate(template);JSONObject previous=data.optJSONObject("defaultTemplate");put(data,"defaultTemplate",template);if(!save())put(data,"defaultTemplate",previous);}catch(JSONException e){error("Invalid default template",e.getMessage());}}
    private void editDefaultColumn(JSONObject template,int index){try{JSONObject draft=BoardTemplate.copy(template);JSONArray lists=draft.getJSONArray("lists");JSONObject c=lists.getJSONObject(index);String[] options={"Rename","Set color (#RRGGBB)","Move up","Move down","Remove"};new AlertDialog.Builder(this).setTitle(c.optString("title")).setItems(options,(d,w)->{try{if(w==0)input("Rename column","Name",c.optString("title"),name->{put(c,"title",name);saveTemplate(draft);show();});else if(w==1)input("Column color","#RRGGBB",c.optString("color","#6366f1"),color->{if(!color.matches("#[0-9a-fA-F]{6}")){error("Invalid color","Use a color like #6366f1.");return;}put(c,"color",color);saveTemplate(draft);show();});else if(w==4){if(lists.length()==1){error("Cannot remove column","Keep at least one default column.");return;}new AlertDialog.Builder(this).setTitle("Remove default column?").setMessage("Starter items in this template column will also be removed. Existing boards will not change.").setNegativeButton("Cancel",null).setPositiveButton("Remove",(x,y)->{lists.remove(index);saveTemplate(draft);show();}).show();}else{int to=w==2?index-1:index+1;if(to>=0&&to<lists.length()){JSONObject other=lists.getJSONObject(to);lists.put(to,c);lists.put(index,other);saveTemplate(draft);show();}}}catch(JSONException e){error("Invalid template",e.getMessage());}}).show();}catch(JSONException e){error("Invalid template",e.getMessage());}}
    private void editTemplateJson(JSONObject t){EditText e=new EditText(this);e.setGravity(Gravity.TOP);e.setTextSize(13);e.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);try{e.setText(t.toString(2));}catch(JSONException ignored){}ScrollView scroll=new ScrollView(this);scroll.addView(e);AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Default template JSON").setView(scroll).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();dialog.setOnShowListener(x->dialog.getButton(-1).setOnClickListener(v->{try{JSONObject draft=new JSONObject(e.getText().toString());BoardTemplate.validate(draft);JSONObject old=data.optJSONObject("defaultTemplate");put(data,"defaultTemplate",draft);if(save()){dialog.dismiss();show();}else put(data,"defaultTemplate",old);}catch(JSONException ex){e.setError(ex.getMessage());Toast.makeText(this,ex.getMessage(),Toast.LENGTH_LONG).show();}}));dialog.show();}
    private void useBoardAsDefault(JSONObject b){new AlertDialog.Builder(this).setTitle("Use board columns as default?").setMessage("This replaces the full template with this board's column names and colors. Starter items and template settings will be removed.").setNegativeButton("Cancel",null).setPositiveButton("Use columns",(d,w)->{try{JSONArray lists=new JSONArray(),cols=b.getJSONArray("columns");for(int i=0;i<cols.length();i++){JSONObject c=cols.getJSONObject(i);lists.put(BoardTemplate.empty(c.getString("name"),c.optString("color")));}JSONObject t=new JSONObject().put("lists",lists).put("archive",new JSONObject().put("lists",new JSONArray()).put("cards",new JSONArray())).put("settings",new JSONObject().put("labels",new JSONArray()));saveTemplate(t);Toast.makeText(this,"Default updated",Toast.LENGTH_SHORT).show();}catch(JSONException e){error("Could not set default",e.getMessage());}}).show();}
    interface TextResult{void done(String s);}
    private void input(String title,String hint,String value,TextResult result){EditText e=new EditText(this);e.setSingleLine();e.setHint(hint);e.setText(value);AlertDialog dialog=new AlertDialog.Builder(this).setTitle(title).setView(e).setNegativeButton("Cancel",null).setPositiveButton("Save",null).create();dialog.setOnShowListener(x->dialog.getButton(-1).setOnClickListener(v->{String s=e.getText().toString().trim();if(s.isEmpty()){e.setError("Required");return;}dialog.dismiss();result.done(s);}));dialog.show();}
    private EditText field(LinearLayout l,String label,String value,boolean multi){TextView t=text(label,13,MUTED,true);t.setPadding(0,dp(12),0,0);l.addView(t);EditText e=new EditText(this);e.setText(value);if(multi){e.setMinLines(2);e.setGravity(Gravity.TOP);e.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);}else e.setSingleLine();l.addView(e);return e;}
    /** Returns the body of an independently expandable work-item section. */
    private LinearLayout editorSection(LinearLayout container,String name,boolean initiallyOpen){
        LinearLayout section=vertical();section.setBackground(shape(SURFACE,BORDER));
        LinearLayout.LayoutParams margin=new LinearLayout.LayoutParams(-1,-2);margin.topMargin=dp(10);container.addView(section,margin);
        LinearLayout header=new LinearLayout(this);header.setGravity(Gravity.CENTER_VERTICAL);header.setPadding(dp(14),dp(14),dp(14),dp(14));section.addView(header);
        TextView label=text(name,17,INK,true);header.addView(label,new LinearLayout.LayoutParams(0,-2,1));TextView arrow=text(initiallyOpen?"▾":"▸",20,MUTED,true);header.addView(arrow);
        LinearLayout body=vertical();body.setPadding(dp(14),0,dp(14),dp(14));body.setVisibility(initiallyOpen?View.VISIBLE:View.GONE);section.addView(body);
        header.setContentDescription((initiallyOpen?"Collapse ":"Expand ")+name);header.setOnClickListener(v->{boolean open=body.getVisibility()!=View.VISIBLE;body.setVisibility(open?View.VISIBLE:View.GONE);arrow.setText(open?"▾":"▸");header.setContentDescription((open?"Collapse ":"Expand ")+name);});
        return body;
    }
    private void editorNote(LinearLayout body,String title,String description){
        TextView heading=text(title,14,INK,true);heading.setPadding(0,dp(16),0,dp(4));body.addView(heading);
        TextView note=text(description,13,MUTED,false);body.addView(note);
    }
    interface DateTimeResult{void selected(long millis);}
    private void pickDateTime(long initial,DateTimeResult callback){
        Calendar selected=Calendar.getInstance();selected.setTimeInMillis(initial);
        new DatePickerDialog(this,(picker,year,month,day)->{
            selected.set(Calendar.YEAR,year);selected.set(Calendar.MONTH,month);selected.set(Calendar.DAY_OF_MONTH,day);
            new TimePickerDialog(this,(clock,hour,minute)->{selected.set(Calendar.HOUR_OF_DAY,hour);selected.set(Calendar.MINUTE,minute);selected.set(Calendar.SECOND,0);selected.set(Calendar.MILLISECOND,0);callback.selected(selected.getTimeInMillis());},selected.get(Calendar.HOUR_OF_DAY),selected.get(Calendar.MINUTE),android.text.format.DateFormat.is24HourFormat(this)).show();
        },selected.get(Calendar.YEAR),selected.get(Calendar.MONTH),selected.get(Calendar.DAY_OF_MONTH)).show();
    }
    private String localDateTime(long time){return new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.getDefault()).format(new Date(time));}
    private void notificationAccess(){
        if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},2001);return;}
        try{Intent intent=new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName());startActivity(intent);}catch(Exception e){error("Notification settings unavailable",e.getMessage());}
    }
    private void exactAlarmAccess(){
        if(android.os.Build.VERSION.SDK_INT<31)return;
        try{startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,Uri.parse("package:"+getPackageName())));}catch(Exception e){error("Alarm settings unavailable",e.getMessage());}
    }
    private void fullScreenAccess(){if(android.os.Build.VERSION.SDK_INT<34)return;try{startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,Uri.parse("package:"+getPackageName())));}catch(Exception e){error("Full-screen alarm settings unavailable",e.getMessage());}}
    private boolean fullScreenReady(){
        NotificationManager notifications=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel alarmChannel=notifications==null?null:notifications.getNotificationChannel(AlarmService.CHANNEL);
        if(!ReminderScheduler.notificationsAllowed(this)||(notifications!=null&&!notifications.areNotificationsEnabled())||(alarmChannel!=null&&alarmChannel.getImportance()==NotificationManager.IMPORTANCE_NONE)){new AlertDialog.Builder(this).setTitle("Allow alarm notifications").setMessage("Notifications must be enabled for full-screen alarms. Enable them, then return and tap Done again.").setNegativeButton("Cancel",null).setPositiveButton("Settings",(d,w)->notificationAccess()).show();return false;}
        AlarmManager alarms=(AlarmManager)getSystemService(ALARM_SERVICE);
        if(android.os.Build.VERSION.SDK_INT>=31&&alarms!=null&&!alarms.canScheduleExactAlarms()){new AlertDialog.Builder(this).setTitle("Allow exact alarms").setMessage("Exact alarm access is required for full-screen alarms. Enable it, then return and tap Done again.").setNegativeButton("Cancel",null).setPositiveButton("Settings",(d,w)->exactAlarmAccess()).show();return false;}
        if(android.os.Build.VERSION.SDK_INT>=34&&notifications!=null&&!notifications.canUseFullScreenIntent()){new AlertDialog.Builder(this).setTitle("Allow full-screen alarms").setMessage("Allow Code Kanban to show full-screen alarms, then return and tap Done again.").setNegativeButton("Cancel",null).setPositiveButton("Settings",(d,w)->fullScreenAccess()).show();return false;}
        return true;
    }
    private String soundTitle(Uri uri){try{android.media.Ringtone ringtone=android.media.RingtoneManager.getRingtone(this,uri);return ringtone==null?"Default alarm sound":ringtone.getTitle(this);}catch(Exception e){return "Selected alarm sound";}}
    private void renderCustomButtons(LinearLayout parent,JSONObject board,String source,JSONObject owner){
        JSONArray buttons=owner.optJSONArray("buttons");String bid=board.optString("id"),ownerId=owner.optString("id");
        boolean editBoard=source.equals("board")&&(sharing==null||sharing.owner(bid));ButtonFlowLayout flow=new ButtonFlowLayout(this);if(editBoard||buttons!=null&&buttons.length()>0)parent.addView(flow,new LinearLayout.LayoutParams(-1,-2));
        if(buttons!=null)for(int i=0;i<buttons.length();i++){JSONObject config=buttons.optJSONObject(i);if(config==null)continue;String id=config.optString("id");
            String color=AutomationEngine.buttonColor(data.optJSONArray("automations"),bid,source,id);
            int tint=color.isEmpty()?ACCENT:parseColor(color);
            TextView button=text(config.optString("label"),14,tint,true);pad(button,12);button.setGravity(Gravity.CENTER);button.setBackground(shape(SURFACE,tint));button.setMinimumHeight(dp(48));button.setMinimumWidth(dp(112));button.setFocusable(true);
            button.setContentDescription(config.optString("label")+". Button ID "+id+". Tap, double tap or long press to run configured automations.");
            button.setOnClickListener(v->pressCustomButton(new BoardButtons.Event(bid,source,ownerId,id,"tap")));
            button.setOnLongClickListener(v->{v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);pressCustomButton(new BoardButtons.Event(bid,source,ownerId,id,"longPress"));return true;});
            GestureDetector detector=new GestureDetector(this,new GestureDetector.SimpleOnGestureListener(){
                @Override public boolean onDown(android.view.MotionEvent e){return true;}
                @Override public boolean onSingleTapConfirmed(android.view.MotionEvent e){if(button.isAttachedToWindow())button.performClick();return true;}
                @Override public boolean onDoubleTap(android.view.MotionEvent e){return true;}
                @Override public boolean onDoubleTapEvent(android.view.MotionEvent e){if(e.getActionMasked()==android.view.MotionEvent.ACTION_UP&&button.isAttachedToWindow())pressCustomButton(new BoardButtons.Event(bid,source,ownerId,id,"doubleTap"));return true;}
                @Override public void onLongPress(android.view.MotionEvent e){if(button.isAttachedToWindow())button.performLongClick();}
            });button.setOnTouchListener((v,event)->{detector.onTouchEvent(event);return true;});
            flow.addView(button);
        }
        if(editBoard){TextView edit=action("\u270E",()->manageButtons(bid,source,ownerId));edit.setTextSize(22);edit.setGravity(Gravity.CENTER);edit.setMinimumWidth(dp(48));edit.setMinimumHeight(dp(48));edit.setBackground(shape(SURFACE,ACCENT));edit.setContentDescription("Edit board buttons");flow.addView(edit);}
    }
    private void pressCustomButton(BoardButtons.Event event){if(sharing!=null&&!sharing.writable(event.board)){error("Read-only board","You cannot run editing automations on this board.");return;}
        long before=automationRuns();pendingButtonEvent=event;if(save()){refreshKeepingScroll();Toast.makeText(this,automationRuns()>before?"Automation applied":"No matching automation for this button gesture",Toast.LENGTH_SHORT).show();}
    }
    private void runSwipe(JSONObject board,JSONObject card,String trigger){
        String boardId=board.optString("id");
        if(sharing!=null&&!sharing.writable(boardId))return;
        long before=automationRuns(trigger);
        pendingSwipe=new AutomationEngine.Swipe(boardId,card.optString("id"),trigger);
        if(save()){
            boolean applied=automationRuns(trigger)>before;
            if(applied)refreshKeepingScroll();
            Toast.makeText(this,applied?"Automation applied":"No matching automation for this swipe",Toast.LENGTH_SHORT).show();
        }
    }
    private long automationRuns(){return automationRuns(null);}
    private long automationRuns(String trigger){
        long total=0;
        JSONArray rules=data.optJSONArray("automations");
        if(rules!=null)for(int i=0;i<rules.length();i++){
            JSONObject rule=rules.optJSONObject(i);
            if(rule!=null&&(trigger==null||trigger.equals(rule.optString("trigger"))))total+=rule.optLong("runCount");
        }
        return total;
    }
    private void manageButtons(String boardId,String source,String ownerId){
        try{JSONObject owner=BoardButtons.owner(data,boardId,source,ownerId);if(owner==null){error("Buttons unavailable","This board, column or work item no longer exists.");return;}JSONArray buttons=owner.optJSONArray("buttons");int count=buttons==null?0:buttons.length();String[] names=new String[count+1];for(int i=0;i<count;i++)names[i]=buttons.getJSONObject(i).optString("label")+" ["+buttons.getJSONObject(i).optString("id")+"]";names[count]="+ Add button";
            new AlertDialog.Builder(this).setTitle("Manage "+(source.equals("item")?"work item":source)+" buttons").setItems(names,(d,n)->{try{editCustomButton(boardId,source,ownerId,n==count?null:BoardTemplate.copy(buttons.getJSONObject(n)));}catch(JSONException e){error("Could not open button",e.getMessage());}}).setNegativeButton("Close",null).show();
        }catch(JSONException e){error("Could not list buttons",e.getMessage());}
    }
    private void editCustomButton(String boardId,String source,String ownerId,JSONObject original){
        LinearLayout form=vertical();pad(form,20);EditText label=field(form,"Label",original==null?"":original.optString("label"),false),id=field(form,"Button ID",original==null?"":original.optString("id"),false);TextView help=text("Match this ID in an automation's button trigger. IDs are case-sensitive and unique within this button location. Changing an ID requires updating its automation rules. Tap, double tap and long press can each run different rules.",13,MUTED,false);form.addView(help);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle(original==null?"Add button":"Edit button").setView(form).setNegativeButton("Cancel",null).setNeutralButton(original==null?null:"Delete",(d,w)->new AlertDialog.Builder(this).setTitle("Delete button?").setMessage("Automation rules are kept, but this button will no longer trigger them.").setNegativeButton("Cancel",null).setPositiveButton("Delete",(x,y)->updateCustomButton(boardId,source,ownerId,original,null)).show()).setPositiveButton("Save",null).create();
        dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{try{JSONObject button=new JSONObject().put("id",id.getText().toString().trim()).put("label",label.getText().toString().trim());if(updateCustomButton(boardId,source,ownerId,original,button))dialog.dismiss();}catch(JSONException e){id.setError(e.getMessage());}}));dialog.show();
    }
    private boolean updateCustomButton(String boardId,String source,String ownerId,JSONObject original,JSONObject replacement){
        JSONObject previous=data;try{JSONObject draft=BoardTemplate.copy(data),owner=BoardButtons.owner(draft,boardId,source,ownerId);if(owner==null)throw new JSONException("Button location no longer exists.");JSONArray buttons=array(owner,"buttons");int index=-1;if(original!=null)for(int i=0;i<buttons.length();i++)if(buttons.getJSONObject(i).optString("id").equals(original.optString("id"))){index=i;break;}
            if(original!=null&&index<0)throw new JSONException("This button no longer exists.");if(replacement==null)buttons.remove(index);else if(index>=0)buttons.put(index,replacement);else buttons.put(replacement);BoardButtons.validate(buttons);data=draft;if(!save()){data=previous;return false;}refreshKeepingScroll();return true;
        }catch(JSONException e){data=previous;error("Could not save button",e.getMessage());return false;}
    }
    private void automationsView(){
        empty("Rules run top to bottom. The first enabled rule for a button sets its display color. Drag the handle or use the menu to change the order.");
        button("+ Create automation",()->AutomationEditor.show(this,data,null,INK,MUTED,this::saveAutomation));
        button("Check conditions now",()->{evaluateAutomations();Toast.makeText(this,"Conditions checked. Event rules run when their configured trigger occurs.",Toast.LENGTH_LONG).show();});
        JSONArray rules=array(data,"automations");if(rules.length()==0)empty("No automations yet. Try: swipe left to move to Done, when moved to Done → complete all tasks; or age at least 168 hours → red card accent.");
        for(int i=0;i<rules.length();i++){JSONObject rule=at(rules,i);if(rule==null)continue;LinearLayout row=tile();LinearLayout heading=new LinearLayout(this);heading.setGravity(Gravity.CENTER_VERTICAL);row.addView(heading);
            String id=rule.optString("id"), color=AutomationEngine.ruleColor(rule);
            TextView handle=text("⠿",20,MUTED,true);
            handle.setGravity(Gravity.CENTER);
            handle.setContentDescription("Hold and drag to reorder "+rule.optString("name"));
            heading.addView(handle,new LinearLayout.LayoutParams(dp(48),dp(48)));
            handle.setOnLongClickListener(v->v.startDragAndDrop(
                    ClipData.newPlainText("Automation",""),new View.DragShadowBuilder(row),new AutomationDrag(id,boardScroll),0));
            TextView title=text(rule.optString("name"),17,color.isEmpty()?INK:parseColor(color),true);
            heading.addView(title,new LinearLayout.LayoutParams(0,-2,1));Switch enabled=new Switch(this);enabled.setContentDescription("Enable "+rule.optString("name"));enabled.setChecked(rule.optBoolean("enabled",true));heading.addView(enabled);
            TextView menu=action("⋮",()->automationMenu(rule));
            menu.setContentDescription("Options for "+rule.optString("name"));
            heading.addView(menu);
            enabled.setOnCheckedChangeListener((v,on)->{put(rule,"enabled",on);if(!save())put(rule,"enabled",!on);show();});
            String scope=rule.optString("boardId");JSONObject board=find(array(data,"boards"),scope);row.addView(text((scope.isEmpty()?"All boards":board==null?"Unavailable board":path(board))+" · "+AutomationEditor.triggerLabel(rule.optString("trigger"))+(rule.optString("trigger").startsWith("button")?" ["+rule.optString("buttonId")+"]":"")+" · "+array(rule,"conditions").length()+" conditions · "+array(rule,"actions").length()+" actions",13,MUTED,false));
            if(rule.has("lastRunAt"))row.addView(text("Last run: "+localDateTime(rule.optLong("lastRunAt"))+" · "+rule.optLong("runCount")+" item runs",13,MUTED,false));if(rule.has("error"))row.addView(text(rule.optString("error"),13,Color.rgb(239,68,68),false));
            row.setOnClickListener(v->AutomationEditor.show(this,data,rule,INK,MUTED,this::saveAutomation));
            row.setOnLongClickListener(v->{automationMenu(rule);return true;});
            row.setOnDragListener((v,event)->{
                if(!(event.getLocalState() instanceof AutomationDrag drag))return false;
                boolean target=!id.equals(drag.id);
                switch(event.getAction()){
                    case DragEvent.ACTION_DRAG_ENTERED:
                        if(target)row.setBackground(shape(SURFACE,ACCENT));
                        break;
                    case DragEvent.ACTION_DRAG_LOCATION:
                        drag.track(row,event.getY());
                        break;
                    case DragEvent.ACTION_DROP:
                        drag.stop();
                        if(target)row.post(()->changeAutomationOrder(drag.id,id,0));
                        break;
                    case DragEvent.ACTION_DRAG_ENDED:
                        drag.stop();
                        // Restore the row even when a drag leaves the list or is canceled.
                    case DragEvent.ACTION_DRAG_EXITED: row.setBackground(shape(SURFACE,BORDER));break;
                    default: break;
                }
                return true;
            });
        }
    }

    private final class AutomationDrag {
        private final String id;
        private final ScrollView scroll;
        private final int[] location=new int[2];
        private final Runnable frame=this::scrollStep;
        private int speed;
        private boolean scrolling;

        AutomationDrag(String id,ScrollView scroll){this.id=id;this.scroll=scroll;}

        void track(View row,float y){
            row.getLocationOnScreen(location);
            float fingerY=location[1]+y;
            scroll.getLocationOnScreen(location);
            speed=Math.round(DragAutoScroll.speedFraction(fingerY,location[1],location[1]+scroll.getHeight())*dp(16));
            if(speed!=0&&!scrolling){
                scrolling=true;
                scroll.postOnAnimation(frame);
            }
        }

        private void scrollStep(){
            if(speed==0||!scroll.isAttachedToWindow()||!scroll.canScrollVertically(Integer.signum(speed))){
                scrolling=false;
                return;
            }
            scroll.scrollBy(0,speed);
            scroll.postOnAnimation(frame);
        }

        void stop(){
            speed=0;
            scrolling=false;
            scroll.removeCallbacks(frame);
        }
    }

    private void automationMenu(JSONObject rule){
        String id=rule.optString("id");
        new AlertDialog.Builder(this).setTitle(rule.optString("name"))
                .setItems(new String[]{"Edit","Move to top","Move up","Move down","Move to bottom","Delete"},(d,choice)->{
                    switch(choice){
                        case 0: AutomationEditor.show(this,data,rule,INK,MUTED,this::saveAutomation);break;
                        case 1: changeAutomationOrder(id,null,Integer.MIN_VALUE);break;
                        case 2: changeAutomationOrder(id,null,-1);break;
                        case 3: changeAutomationOrder(id,null,1);break;
                        case 4: changeAutomationOrder(id,null,Integer.MAX_VALUE);break;
                        case 5: new AlertDialog.Builder(this).setTitle("Delete automation?")
                                .setMessage("This stops future runs. Previously applied colors, task changes and reminders remain.")
                                .setNegativeButton("Cancel",null).setPositiveButton("Delete",(x,w)->changeAutomationOrder(id,null,0)).show();
                    }
                }).show();
    }

    private void saveAutomation(JSONObject rule){
        JSONObject previous=data;try{JSONObject draft=BoardTemplate.copy(data);JSONArray rules=array(draft,"automations");boolean replaced=false;
            for(int i=0;i<rules.length();i++)if(rule.optString("id").equals(at(rules,i).optString("id"))){rules.put(i,rule);replaced=true;break;}if(!replaced)rules.put(rule);
            JSONObject state=draft.optJSONObject("automationState");if(state!=null)state.remove(rule.optString("id"));data=draft;if(!save()){data=previous;throw new IllegalStateException("Automation could not be saved.");}show();for(int i=0;i<rule.getJSONArray("actions").length();i++)if(rule.getJSONArray("actions").getJSONObject(i).optString("type").equals("reminder")&&!ReminderScheduler.notificationsAllowed(this)){notificationAccess();break;}
        }catch(JSONException e){data=previous;error("Could not save automation",e.getMessage());}
    }
    private void changeAutomationOrder(String id,String targetId,int offset){
        JSONObject previous=data;
        try{
            JSONObject draft=BoardTemplate.copy(data);
            JSONArray rules=array(draft,"automations");
            int from=WorkItemArchive.index(rules,id);
            if(from<0)return;
            if(targetId==null&&offset==0)rules.remove(from);
            else{
                int to=targetId!=null?WorkItemArchive.index(rules,targetId):
                        (int)Math.max(0,Math.min(rules.length()-1,(long)from+offset));
                if(!AutomationEngine.reorder(rules,from,to))return;
            }
            data=draft;
            if(!save()){data=previous;return;}
            refreshKeepingScroll();
        }catch(JSONException e){data=previous;error("Could not change automation",e.getMessage());}
    }
    private void remindersView(){
        empty("Green: alerts enabled on this device. Red: alerts disabled on this device. Subscribing here does not change another device's alerts. Past reminders may alert immediately when enabled.");
        EditText search=new EditText(this);search.setSingleLine();search.setHint("Search reminders and work items");content.addView(search);
        LinearLayout results=vertical();content.addView(results);
        Runnable render=()->{results.removeAllViews();int count=0;String query=search.getText().toString().trim().toLowerCase(Locale.ROOT);
            try{JSONArray boards=array(data,"boards");for(int b=0;b<boards.length();b++){JSONObject board=boards.getJSONObject(b);for(WorkItemRelations.Entry entry:WorkItemRelations.entries(board)){JSONArray reminders=entry.card.optJSONArray("reminders");if(reminders==null)continue;
                for(int r=0;r<reminders.length();r++){JSONObject reminder=reminders.optJSONObject(r);if(reminder==null)continue;String title=entry.card.optString("title"),location=path(board),date=localDateTime(ReminderScheduler.time(reminder));if(!(title+" "+location+" "+date).toLowerCase(Locale.ROOT).contains(query))continue;count++;
                    boolean subscribed=ReminderSubscriptions.subscribed(this,entry.card.optString("id"),reminder);int color=Color.parseColor(subscribed?"#22C55E":"#EF4444");
                    LinearLayout row=new LinearLayout(this);row.setBackground(roundedAccentBackground(color,false));row.setOutlineProvider(ViewOutlineProvider.BACKGROUND);row.setClipToOutline(true);LinearLayout.LayoutParams spacing=new LinearLayout.LayoutParams(-1,-2);spacing.bottomMargin=dp(10);results.addView(row,spacing);
                    LinearLayout body=vertical();pad(body,14);body.setPadding(dp(18),dp(14),dp(14),dp(14));row.addView(body,new LinearLayout.LayoutParams(0,-2,1));TextView name=text(title,17,INK,true);body.addView(name);row.setOnClickListener(v->editCard(board,entry.column,entry.card));
                    body.addView(text(location+" · "+entry.column.optString("name"),13,MUTED,false));body.addView(text(date+(reminder.optBoolean("fullScreen")?" · Full-screen alarm":" · Notification"),14,INK,false));
                    body.addView(text(subscribed?"Subscribed on this device":"Not subscribed on this device",14,color,true));
                    body.addView(action(subscribed?"Unsubscribe":"Subscribe on this device",()->{
                        Runnable change=()->{try{if(!subscribed){if(reminder.optBoolean("fullScreen")&&!fullScreenReady())return;if(!ReminderScheduler.notificationsAllowed(this)){notificationAccess();return;}}ReminderSubscriptions.set(this,entry.card.optString("id"),reminder,!subscribed);show();}catch(Exception e){error("Could not change subscription",e.getMessage());}};
                        if(!subscribed&&ReminderScheduler.time(reminder)<=System.currentTimeMillis())new AlertDialog.Builder(this).setTitle("Enable past reminder?").setMessage("This reminder is overdue and may alert immediately on this device.").setNegativeButton("Cancel",null).setPositiveButton("Subscribe",(d,w)->change.run()).show();else change.run();
                    }));
                }}}}catch(JSONException e){error("Could not list reminders",e.getMessage());}
            if(count==0)results.addView(text("No matching reminders",15,MUTED,false));
        };
        search.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int start,int count,int after){}public void onTextChanged(CharSequence s,int start,int before,int count){render.run();}public void afterTextChanged(android.text.Editable s){}});render.run();
    }
    private void configureReminder(JSONObject source,java.util.function.Consumer<JSONObject> done){
        final JSONObject reminder;try{reminder=new JSONObject(source.toString());if(reminder.optString("originDeviceId").isEmpty())reminder.put("originDeviceId",ReminderSubscriptions.device(this));}catch(JSONException e){error("Could not edit reminder",e.getMessage());return;}
        LinearLayout form=vertical();pad(form,20);TextView when=text(localDateTime(ReminderScheduler.time(reminder)),16,INK,true);form.addView(when);
        form.addView(action("Change date and time",()->pickDateTime(ReminderScheduler.time(reminder),at->{if(at<=System.currentTimeMillis()){Toast.makeText(this,"Choose a future time",Toast.LENGTH_SHORT).show();return;}if(at!=ReminderScheduler.time(reminder))reminder.remove("notifiedAt");put(reminder,"at",at);when.setText(localDateTime(at));})));
        CheckBox full=new CheckBox(this);full.setText("Full-screen alarm");full.setChecked(reminder.optBoolean("fullScreen"));form.addView(full);form.addView(text("A full-screen alarm rings until dismissed or snoozed. Its sound uses the phone's alarm volume.",13,MUTED,false));
        Uri existing=reminder.optString("soundUri").isEmpty()?android.provider.Settings.System.DEFAULT_ALARM_ALERT_URI:Uri.parse(reminder.optString("soundUri"));TextView sound=text(soundTitle(existing),14,INK,false);sound.setPadding(0,dp(12),0,0);form.addView(sound);
        form.addView(action("Choose alarm sound",()->{soundChoice=reminder;soundChoiceLabel=sound;Intent picker=new Intent(android.media.RingtoneManager.ACTION_RINGTONE_PICKER);picker.putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_TYPE,android.media.RingtoneManager.TYPE_ALARM);picker.putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_EXISTING_URI,reminder.optString("soundUri").isEmpty()?android.provider.Settings.System.DEFAULT_ALARM_ALERT_URI:Uri.parse(reminder.optString("soundUri")));picker.putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT,true);picker.putExtra(android.media.RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT,false);startActivityForResult(picker,PICK_ALARM_SOUND);}));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Reminder settings").setView(form).setNegativeButton("Cancel",null).setPositiveButton("Done",null).create();dialog.setOnShowListener(d->dialog.getButton(-1).setOnClickListener(v->{if(full.isChecked()&&!fullScreenReady())return;put(reminder,"fullScreen",full.isChecked());dialog.dismiss();done.accept(reminder);}));dialog.show();
    }
    private void renderReminders(LinearLayout list,JSONArray reminders,String cardId){
        list.removeAllViews();if(reminders.length()==0){TextView empty=text("No reminders",14,MUTED,false);pad(empty,8);list.addView(empty);return;}
        for(int i=0;i<reminders.length();i++){final int index=i;JSONObject reminder=at(reminders,i);if(reminder==null)continue;LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);long at=ReminderScheduler.time(reminder);String label=(at>0?java.text.DateFormat.getDateTimeInstance().format(new Date(at)):"Invalid reminder time")+(reminder.optBoolean("fullScreen")?" · Alarm":" · Notification");String occurrence=ReminderScheduler.key(cardId,reminder.optString("id"),at);android.content.SharedPreferences state=getSharedPreferences(ReminderScheduler.PREFS,MODE_PRIVATE);long snoozed=state.getLong("snooze/"+occurrence,0);if(state.getBoolean("active/"+occurrence,false))label+=" · Ringing";else if(snoozed>0)label+=" · Snoozed until "+java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(new Date(snoozed));else if(state.getBoolean("delivered/"+occurrence,false))label+=reminder.optBoolean("fullScreen")?" · Dismissed":" · Notified";TextView when=text(label,14,INK,false);row.addView(when,new LinearLayout.LayoutParams(0,-2,1));row.addView(action("Edit",()->configureReminder(reminder,updated->{try{reminders.put(index,updated);renderReminders(list,reminders,cardId);}catch(JSONException e){error("Could not edit reminder",e.getMessage());}})));row.addView(action("Remove",()->{remove(reminders,reminder.optString("id"));renderReminders(list,reminders,cardId);}));list.addView(row);}
    }
    private void restoreObject(JSONObject target,JSONObject snapshot){
        ArrayList<String> keys=new ArrayList<>();Iterator<String> existing=target.keys();while(existing.hasNext())keys.add(existing.next());
        for(String key:keys)target.remove(key);Iterator<String> saved=snapshot.keys();while(saved.hasNext()){String key=saved.next();put(target,key,snapshot.opt(key));}
    }
    private void editCard(JSONObject b,JSONObject c,JSONObject card){
        editCard(b,c,card,this::show);
    }
    private void editCard(JSONObject b,JSONObject c,JSONObject card,Runnable refreshBoard){
        ScrollView sc=new ScrollView(this);sc.setFillViewport(true);LinearLayout form=vertical();form.setPadding(dp(16),dp(8),dp(16),dp(20));form.setBackgroundColor(BG);sc.addView(form);
        TextView location=text(b.optString("name")+"  ·  "+c.optString("name"),13,MUTED,false);location.setPadding(0,0,0,dp(6));form.addView(location);
        EditText title=field(form,"Title",card.optString("title"),false);
        EditText desc=field(form,"Description",card.optString("description"),true);
        EditText labels=field(form,"Labels (comma separated)",card.optString("labels"),false);
        renderTagChips(form,card);

        LinearLayout time=editorSection(form,"Time",false);
        LinearLayout recurring = editorSection(time, "Recurring", false);
        RecurringWorkItems.Schedule[] schedule = {RecurringWorkItems.read(card)};
        boolean[] recurringChanged = {false};
        LinearLayout recurringDetails = vertical();
        recurring.addView(recurringDetails);
        Runnable renderRecurrence = () -> {
            recurringDetails.removeAllViews();
            if (schedule[0] == null) editorNote(recurringDetails, "Schedule", "Off");
            else {
                editorNote(recurringDetails, "Schedule", RecurrenceEditor.summary(schedule[0]));
                editorNote(recurringDetails, "Times returned to the first column", String.valueOf(card.optLong("iteration")));
            }
        };
        renderRecurrence.run();
        recurring.addView(action("Configure recurring", () -> RecurrenceEditor.show(this, schedule[0], next -> {
            schedule[0] = next;
            recurringChanged[0] = true;
            renderRecurrence.run();
        })));
        TextView reminderTitle=text("Reminders",14,INK,true);reminderTitle.setPadding(0,dp(16),0,dp(6));time.addView(reminderTitle);
        JSONArray reminders;try{JSONArray existing=card.optJSONArray("reminders");reminders=existing==null?new JSONArray():new JSONArray(existing.toString());}catch(JSONException e){error("Could not open reminders",e.getMessage());return;}
        LinearLayout reminderList=vertical();time.addView(reminderList);renderReminders(reminderList,reminders,card.optString("id"));
        time.addView(action("+ Add reminder",()->pickDateTime(System.currentTimeMillis()+3600000,at->{if(at<=System.currentTimeMillis()){Toast.makeText(this,"Choose a future time",Toast.LENGTH_SHORT).show();return;}JSONObject reminder=put(put(put(obj(),"id",id()),"kind","scheduled"),"at",at);configureReminder(reminder,configured->{reminders.put(configured);renderReminders(reminderList,reminders,card.optString("id"));Toast.makeText(this,"Save the work item to schedule this reminder",Toast.LENGTH_LONG).show();if(!ReminderScheduler.notificationsAllowed(this))notificationAccess();});})));
        NotificationManager notifications=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel reminderChannel=notifications==null?null:notifications.getNotificationChannel(ReminderScheduler.CHANNEL);
        if(!ReminderScheduler.notificationsAllowed(this)||(notifications!=null&&!notifications.areNotificationsEnabled())||(reminderChannel!=null&&reminderChannel.getImportance()==NotificationManager.IMPORTANCE_NONE))time.addView(action("Enable notifications",this::notificationAccess));
        AlarmManager alarms=(AlarmManager)getSystemService(ALARM_SERVICE);if(android.os.Build.VERSION.SDK_INT>=31&&alarms!=null&&!alarms.canScheduleExactAlarms())time.addView(action("Allow exact reminder timing",this::exactAlarmAccess));
        TextView reminderInfo=text("Notifications require permission. Without exact alarm access, reminders may arrive late.",13,MUTED,false);time.addView(reminderInfo);
        EditText due=field(time,"Due date and time",card.optString("due"),false);
        time.addView(action("Choose due date and time",()->pickDateTime(System.currentTimeMillis(),at->due.setText(localDateTime(at)))));
        time.addView(action("Clear due date",()->due.setText("")));
        LinearLayout history=editorSection(time,"Work item history",false);
        renderArchiveHistory(history, card);

        LinearLayout fields=editorSection(form,"Fields",false);
        JSONObject original=card.optJSONObject("templateData");String preference=card.optString("userPreference",original==null?"":original.optString("userPreference",""));
        editorNote(fields,"User preference",preference.isEmpty()||preference.equals("0")?"Not ranked. Use User preference from the board or column menu.":preference+" · Lower numbers indicate higher preference.");
        EditText points=field(fields,"Story points",card.optString("points"),false);
        EditText priority=field(fields,"Priority",card.optString("priority"),false);
        EditText difficulty=field(fields,"Difficulty estimation",card.optString("difficulty"),false);

        LinearLayout relational=editorSection(form,"Relational",false);
        EditText ado=field(relational,"ADO work item",card.optString("ado"),false);
        EditText sm=field(relational,"SM item",card.optString("sm"),false);
        try{
            WorkItemRelations.Entry parent=WorkItemRelations.find(b,card.optString("parentId"));
            editorNote(relational,"Parent",parent==null?"No parent":""+parent.card.optString("title"));
            StringBuilder children=new StringBuilder();for(WorkItemRelations.Entry entry:WorkItemRelations.entries(b))if(card.optString("id").equals(entry.card.optString("parentId"))){if(children.length()>0)children.append("\n");children.append(entry.card.optString("title"));}
            editorNote(relational,"Children",children.length()==0?"No child work items":children.toString());
            relational.addView(action("Manage relationships and conversions",()->{new AlertDialog.Builder(this).setTitle("Discard unsaved edits?").setMessage("Save your changes before managing relationships, or discard them to continue.").setNegativeButton("Keep editing",null).setPositiveButton("Discard and continue",(d,w)->{((AlertDialog)sc.getTag()).dismiss();cardMenu(b,c,card);}).show();}));
        }catch(JSONException e){editorNote(relational,"Relationships","Unable to load relationships.");}
        editorNote(relational,"File bookmarks","Not available yet on Android.");
        TextView taskHead=text("Task list",14,INK,true);taskHead.setPadding(0,dp(18),0,dp(8));relational.addView(taskHead);
        JSONArray tasks;try{tasks=new JSONArray(array(card,"tasks").toString());}catch(JSONException ex){throw new IllegalStateException(ex);}
        LinearLayout taskBox=vertical();relational.addView(taskBox);
        java.util.concurrent.atomic.AtomicReference<java.util.function.Consumer<String>> convertTask=new java.util.concurrent.atomic.AtomicReference<>();
        java.util.function.Consumer<String> convertFromDraft=taskId->{if(convertTask.get()!=null)convertTask.get().accept(taskId);};
        editCardRefresh(taskBox,tasks,convertFromDraft);
        relational.addView(action("+ Add task",()->input("Add task","Task","",value->{tasks.put(put(put(put(obj(),"id",id()),"title",value),"done",false));editCardRefresh(taskBox,tasks,convertFromDraft);})));


        LinearLayout commentSection=editorSection(form,"Comments",true);
        JSONArray comments;
        try{comments=new JSONArray(WorkItemComments.read(card).toString());}
        catch(JSONException invalid){error("Could not open comments",invalid.getMessage());return;}
        String originalComments=comments.toString();
        LinearLayout commentRows=vertical();
        commentSection.addView(commentRows);
        renderComments(commentRows,comments);
        commentSection.addView(action("+ Add comment",()->editComment(commentRows,comments,-1)));

        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Work item").setView(sc).setNegativeButton("Cancel",(d,w)->refreshBoard.run()).setNeutralButton("More",null).setPositiveButton("Save",null).create();sc.setTag(dialog);
        currentCardEditor = dialog;
        dialog.setOnDismissListener(d -> {
            if (currentCardEditor == dialog) currentCardEditor = null;
        });
        java.util.function.BooleanSupplier saveDraft=()->{String value=title.getText().toString().trim();if(value.isEmpty()){title.setError("Required");title.requestFocus();return false;}
            JSONObject liveBoard = find(array(data, "boards"), b.optString("id"));
            try {
                WorkItemRelations.Entry live = liveBoard == null ? null : WorkItemRelations.find(liveBoard, card.optString("id"));
                if (live == null || live.card != card) {
                    error("Work item changed", "Close and reopen the work item to edit the latest version.");
                    return false;
                }
            } catch (JSONException error) {
                error("Could not save work item", error.getMessage());
                return false;
            }
            JSONObject previous;try{previous=new JSONObject(card.toString());}catch(JSONException e){error("Could not save work item",e.getMessage());return false;}
            put(card,"tasks",tasks);put(card,"reminders",reminders);put(card,"title",value);put(card,"description",desc.getText().toString());put(card,"labels",labels.getText().toString());put(card,"due",due.getText().toString());put(card,"points",points.getText().toString());put(card,"priority",priority.getText().toString());put(card,"difficulty",difficulty.getText().toString());put(card,"ado",ado.getText().toString());put(card,"sm",sm.getText().toString());
            if(!originalComments.equals(comments.toString()))try{WorkItemComments.write(card,comments);}
            catch(JSONException error){
                restoreObject(card,previous);
                error("Could not save comments",error.getMessage());
                return false;
            }
            if (recurringChanged[0]) {
                if (schedule[0] == null) {
                    card.remove(RecurringWorkItems.SCHEDULE);
                    put(card, "recurring", false);
                } else try {
                    card.put(RecurringWorkItems.SCHEDULE, schedule[0].json()).put("recurring", true);
                } catch (JSONException error) {
                    restoreObject(card, previous);
                    error("Could not save recurring schedule", error.getMessage());
                    return false;
                }
            }
            if(save())return true;restoreObject(card,previous);return false;
        };
        convertTask.set(taskId->{if(saveDraft.getAsBoolean()){dialog.dismiss();mutateBoard(b,draft->WorkItemRelations.taskToCard(draft,card.optString("id"),taskId));}});
        dialog.setOnShowListener(x->{
            dialog.getButton(-1).setOnClickListener(v->{if(saveDraft.getAsBoolean()){dialog.dismiss();refreshBoard.run();}});
            dialog.getButton(-3).setOnClickListener(v->new AlertDialog.Builder(this).setTitle("Discard unsaved edits?").setMessage("Save your changes before using work item actions, or discard them to continue.").setNegativeButton("Keep editing",null).setPositiveButton("Discard and continue",(d,w)->{dialog.dismiss();cardMenu(b,c,card);}).show());
            if(sharing!=null&&!sharing.writable(b.optString("id"))){disableEditor(sc);dialog.getButton(-1).setEnabled(false);dialog.getButton(-3).setEnabled(false);}
            dialog.getWindow().setLayout(getResources().getDisplayMetrics().widthPixels-dp(24),WindowManager.LayoutParams.WRAP_CONTENT);
        });dialog.show();
    }
    private void editCardRefresh(LinearLayout box,JSONArray tasks,java.util.function.Consumer<String> convert){
        box.removeAllViews();for(int i=0;i<tasks.length();i++){JSONObject task=at(tasks,i);LinearLayout row=new LinearLayout(this);CheckBox cb=new CheckBox(this);cb.setText(task.optString("title"));cb.setChecked(task.optBoolean("done"));cb.setOnCheckedChangeListener((v,on)->put(task,"done",on));
            cb.setOnLongClickListener(v->{v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);taskMenu(task,()->convert.accept(task.optString("id")),()->{remove(tasks,task.optString("id"));editCardRefresh(box,tasks,convert);});return true;});
            row.addView(cb,new LinearLayout.LayoutParams(0,-2,1));row.addView(action("×",()->{remove(tasks,task.optString("id"));editCardRefresh(box,tasks,convert);}));box.addView(row);}
    }
    private void renderComments(LinearLayout rows,JSONArray comments){
        rows.removeAllViews();
        if(comments.length()==0)rows.addView(text("No comments yet.",14,MUTED,false));
        for(int i=0;i<comments.length();i++){
            JSONObject entry=comments.optJSONObject(i);
            if(entry==null)continue;
            int position=i;
            LinearLayout row=tile(rows),heading=new LinearLayout(this);
            heading.setGravity(Gravity.CENTER_VERTICAL);
            row.addView(heading);
            long createdAt=entry.optLong("createdAt");
            TextView timestamp=text(createdAt>0?localDateTime(createdAt):"Comment",13,MUTED,false);
            heading.addView(timestamp,new LinearLayout.LayoutParams(0,-2,1));
            TextView menu=action("⋮",()->new AlertDialog.Builder(this).setTitle("Comment")
                    .setItems(new String[]{"Edit","Delete"},(d,choice)->{
                        if(choice==0)editComment(rows,comments,position);
                        else new AlertDialog.Builder(this).setTitle("Delete comment?")
                                .setNegativeButton("Cancel",null).setPositiveButton("Delete",(confirm,w)->{
                                    comments.remove(position);
                                    renderComments(rows,comments);
                                }).show();
                    }).show());
            menu.setContentDescription("Comment options");
            heading.addView(menu);
            row.addView(text(entry.optString("comment"),15,INK,false));
        }
    }

    private void editComment(LinearLayout rows,JSONArray comments,int position){
        JSONObject original=comments.optJSONObject(position);
        LinearLayout form=vertical();
        pad(form,16);
        EditText body=field(form,"Comment",original==null?"":original.optString("comment"),true);
        body.setMinLines(3);
        AlertDialog editor=new AlertDialog.Builder(this).setTitle(original==null?"Add comment":"Edit comment")
                .setView(form).setNegativeButton("Cancel",null)
                .setPositiveButton(original==null?"Add":"Save",null).create();
        editor.setOnShowListener(d->editor.getButton(-1).setOnClickListener(v->{
            String content=body.getText().toString().trim();
            if(content.isEmpty()){body.setError("Enter a comment.");return;}
            try{
                JSONObject entry=original==null?new JSONObject().put("id",id()).put("createdAt",System.currentTimeMillis()):
                        BoardTemplate.copy(original);
                entry.put("comment",content);
                if(original==null)comments.put(entry);else comments.put(position,entry);
                renderComments(rows,comments);
                editor.dismiss();
            }catch(JSONException error){body.setError(error.getMessage());}
        }));
        editor.show();
    }

    private boolean transferCard(JSONObject from,JSONObject to,JSONObject card){
        return CardMoves.transfer(from,to,card,this::save);
    }
    private CharSequence columnChoiceLabel(String label, JSONObject column) {
        int color;
        try {
            color = Color.parseColor(column.optString("color"));
        } catch (IllegalArgumentException invalid) {
            return label;
        }
        android.text.SpannableString styled = new android.text.SpannableString(label);
        styled.setSpan(new android.text.style.ForegroundColorSpan(color),0,styled.length(),android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return styled;
    }
    private void moveCard(JSONObject b,JSONObject from,JSONObject card){JSONArray cols=array(b,"columns");CharSequence[] names=new CharSequence[cols.length()];for(int i=0;i<names.length;i++){JSONObject column=at(cols,i);names[i]=columnChoiceLabel(column.optString("name"),column);}new AlertDialog.Builder(this).setTitle("Move to column").setItems(names,(d,n)->{JSONObject to=at(cols,n);if(to!=from)transferCard(from,to,card);show();}).setOnCancelListener(d->show()).show();}
    @Override public void onBackPressed(){if(tab.equals("tags")&&!selectedTag.isEmpty()){selectedTag="";show();}else if(!tab.equals("boards")){tab="boards";show();}else if(board()!=null){String parent=board().optString("parent");if(parent.isEmpty()){current="";show();}else openBoard(parent);}else super.onBackPressed();}
}
