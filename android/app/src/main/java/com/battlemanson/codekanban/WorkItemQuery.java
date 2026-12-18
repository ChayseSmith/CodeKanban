package com.battlemanson.codekanban;

import org.json.*;
import java.util.*;
import java.math.*;
import java.text.Collator;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.regex.*;

/** Android projection of code-kanban/src/kanban/workItemQuery.ts; queries never mutate records. */
final class WorkItemQuery {
    private static final Pattern PARTS=Pattern.compile("[0-9]+|[^0-9]+");
    private static final DateTimeFormatter ISO=DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);
    static final String[] FIELDS={"title","description","storyPoints","priority","userPreference","difficultyEstimation","adoWorkItem","smItem","labels","dueDate","recurring","iteration","tasks","comments","parentId","board","column","tags"};
    static final String[] LABELS={"Title","Description","Story Points","Priority","User preference","Difficulty Estimation","ADO WorkItem","SM Item","Labels","Due date","Recurring","Iteration","Tasks","Comments","Parent ID","Board","Column","Tags"};
    static final String[] OPERATORS={"contains","eq","gte","lte","empty","overdue","filled"};
    static final String[] COMPARISONS={"Contains","Equals","At least / on or after","At most / on or before","Is empty","Overdue","Is filled"};
    static final Set<String> NUMERIC=new HashSet<>(Arrays.asList("storyPoints","priority","userPreference","difficultyEstimation","adoWorkItem","iteration"));
    static final class Rule {String field,operator,value;Rule(String field,String operator,String value){this.field=field;this.operator=operator;this.value=value;}}
    static final class Row {final JSONObject board,column,card;Row(JSONObject board,JSONObject column,JSONObject card){this.board=board;this.column=column;this.card=card;}}
    record Sort(String field,String direction) {
        Sort {
            if(!Arrays.asList(FIELDS).contains(field))field="";
            direction="desc".equals(direction)?"desc":"asc";
        }
    }

    String search="",sort="",direction="asc";
    final List<Rule> rules=new ArrayList<>();
    final Set<String> parentBoards=new LinkedHashSet<>();
    Map<String,ResourceTags.Tag> tags=Collections.emptyMap();

    boolean filtering(){return !search.trim().isEmpty()||!rules.isEmpty();}
    boolean showColumn(List<Row> matches){return !filtering()||!matches.isEmpty();}
    boolean active(){return filtering()||!sort.isEmpty()||!parentBoards.isEmpty();}
    void clearFilters(){search="";rules.clear();parentBoards.clear();}
    void clear(){clearFilters();setSort(new Sort("","asc"));}
    void setSort(Sort order){sort=order.field();direction=order.direction();}
    Sort order(){return new Sort(sort,direction);}

    JSONArray scopedBoards(JSONArray boards){
        if(parentBoards.isEmpty())return boards;
        Map<String,String> parents=new HashMap<>();
        for(int i=0;i<boards.length();i++){
            JSONObject board=boards.optJSONObject(i);
            if(board!=null)parents.put(board.optString("id"),board.optString("parent"));
        }
        JSONArray scoped=new JSONArray();
        for(int i=0;i<boards.length();i++){
            JSONObject board=boards.optJSONObject(i);
            if(board==null)continue;
            Set<String> seen=new HashSet<>();
            String id=board.optString("id");
            while(id!=null&&!id.isEmpty()&&seen.add(id)){
                if(parentBoards.contains(id)){scoped.put(board);break;}
                id=parents.get(id);
            }
        }
        return scoped;
    }

    private Set<String> tagIds(Row row){
        Set<String> ids=new LinkedHashSet<>(ResourceTags.ids(row.card));
        ids.addAll(ResourceTags.ids(row.column));
        ids.addAll(ResourceTags.ids(row.board));
        return ids;
    }

    private Object queryValue(Row row,String field){
        if(!field.equals("tags"))return value(row,field);
        List<String> names=new ArrayList<>();
        for(String id:tagIds(row)){
            ResourceTags.Tag tag=tags.get(id);
            if(tag!=null)names.add(tag.name());
        }
        return String.join(", ",names);
    }
    static boolean numeric(String field){return NUMERIC.contains(field);}
    static String label(String field){for(int i=0;i<FIELDS.length;i++)if(FIELDS[i].equals(field))return LABELS[i];return field;}
    static String comparison(String operator){for(int i=0;i<OPERATORS.length;i++)if(OPERATORS[i].equals(operator))return COMPARISONS[i];return operator;}
    static Object raw(JSONObject card,String key){if(card.has(key))return card.isNull(key)?null:card.opt(key);JSONObject metadata=card.optJSONObject("templateData");return metadata==null||metadata.isNull(key)?null:metadata.opt(key);}
    static boolean empty(Object value){return value==null||value==JSONObject.NULL||value.equals("");}
    static String string(Object value){if(value==null||value==JSONObject.NULL)return "";if(value instanceof Number){try{return new BigDecimal(value.toString()).stripTrailingZeros().toPlainString();}catch(Exception ignored){}}return value.toString();}
    private static Object number(Object value){if(empty(value))return null;try{return Double.valueOf(string(value));}catch(Exception ignored){return value;}}
    static Long date(String value){if(value==null||value.trim().isEmpty())return null;String text=value.trim();try{return Instant.parse(text).toEpochMilli();}catch(Exception ignored){}try{return OffsetDateTime.parse(text).toInstant().toEpochMilli();}catch(Exception ignored){}try{return LocalDateTime.parse(text.replace(' ','T')).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();}catch(Exception ignored){}try{return LocalDate.parse(text).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli();}catch(Exception ignored){}try{return ZonedDateTime.parse(text,DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli();}catch(Exception ignored){}return null;}
    private static String due(JSONObject card){JSONObject metadata=card.optJSONObject("templateData");if(card.has("due")){String nativeDate=card.optString("due");Long time=date(nativeDate);if(time!=null)return ISO.format(Instant.ofEpochMilli(time));if(nativeDate.isEmpty()||metadata==null||!nativeDate.equals(metadata.optString("deadline",metadata.optString("dueDate"))))return null;}
        for(String key:new String[]{"deadline","dueDate"}){Long time=date(string(raw(card,key)));if(time!=null)return ISO.format(Instant.ofEpochMilli(time));}return null;}
    private static String joined(Object value,String key){if(!(value instanceof JSONArray))return string(value);JSONArray entries=(JSONArray)value;List<String> parts=new ArrayList<>();for(int i=0;i<entries.length();i++){Object entry=entries.opt(i);parts.add(entry instanceof JSONObject?((JSONObject)entry).optString(key):string(entry));}return String.join(" ",parts);}
    static Object value(Row row,String field){JSONObject card=row.card;switch(field){
        case "board":return row.board.optString("name");case "column":return row.column.optString("name");
        case "storyPoints":return number(card.has("points")?card.opt("points"):raw(card,field));case "difficultyEstimation":return number(card.has("difficulty")?card.opt("difficulty"):raw(card,field));
        case "adoWorkItem":return number(card.has("ado")?card.opt("ado"):raw(card,field));case "smItem":return card.has("sm")?card.opt("sm"):raw(card,field);
        case "priority":return number(raw(card,field));case "userPreference":{Object preference=number(raw(card,field));return preference==null?0:preference;}
        case "recurring":return Boolean.TRUE.equals(raw(card,field))?"Yes":"No";
        case "iteration":{Object iteration=number(raw(card,field));return iteration==null&&Boolean.TRUE.equals(raw(card,"recurring"))?0:iteration;}
        case "labels":return joined(raw(card,field),"title").replace(", "," ");
        case "tasks":return joined(card.has("tasks")?card.opt("tasks"):raw(card,"checkboxes"),"title");
        case "comments":return card.has("commentsText")?card.optString("commentsText").replace('\n',' '):joined(raw(card,field),"comment");
        case "dueDate":return due(card);default:return raw(card,field);
    }}
    boolean matches(Row row,long now){if(!search.trim().isEmpty()){StringBuilder all=new StringBuilder();for(String field:FIELDS)all.append(string(queryValue(row,field))).append(' ');String searchable=all.toString().toLowerCase(Locale.ROOT);for(String term:search.toLowerCase(Locale.ROOT).trim().split("\\s+"))if(!searchable.contains(term))return false;}
        for(Rule rule:rules){
            String operator=rule.operator;
            if(rule.field.equals("tags")){
                Set<String> assigned=tagIds(row);
                if(operator.equals("empty")&&!assigned.isEmpty()||operator.equals("filled")&&assigned.isEmpty())return false;
                if(operator.equals("eq")&&!assigned.contains(rule.value)||operator.equals("ne")&&assigned.contains(rule.value))return false;
                if(operator.equals("contains")&&!string(queryValue(row,"tags")).toLowerCase(Locale.ROOT).contains(rule.value.toLowerCase(Locale.ROOT)))return false;
                continue;
            }
            Object actual=value(row,rule.field);if(operator.equals("overdue")){Long time=date(string(actual));if(!rule.field.equals("dueDate")||time==null||time>=now)return false;continue;}if(operator.equals("empty")){if(!empty(actual))return false;continue;}if(operator.equals("filled")){if(empty(actual))return false;continue;}if(empty(actual))return false;
            if(rule.field.equals("dueDate")&&!operator.equals("contains")){Long a=date(string(actual)),b=date(rule.value);if(a==null||b==null||!comparison(a.compareTo(b),operator))return false;continue;}
            if(numeric(rule.field)&&!operator.equals("contains")){try{double a=Double.parseDouble(string(actual)),b=Double.parseDouble(rule.value);if(rule.value.trim().isEmpty()||!Double.isFinite(a)||!Double.isFinite(b)||!comparison(a==b?0:Double.compare(a,b),operator))return false;}catch(Exception e){return false;}continue;}
            String a=string(actual).toLowerCase(Locale.ROOT),b=rule.value.toLowerCase(Locale.ROOT);if(operator.equals("contains")){if(!a.contains(b))return false;}else if(!comparison(a.compareTo(b),operator))return false;
        }return true;
    }
    private static boolean comparison(int order,String operator){return operator.equals("eq")?order==0:operator.equals("gte")?order>=0:order<=0;}
    private static int natural(String a,String b,Collator collator){Matcher left=PARTS.matcher(a),right=PARTS.matcher(b);while(true){boolean l=left.find(),r=right.find();if(!l||!r)return l?1:r?-1:0;String x=left.group(),y=right.group();int order=Character.isDigit(x.charAt(0))&&Character.isDigit(y.charAt(0))?new BigInteger(x).compareTo(new BigInteger(y)):collator.compare(x,y);if(order!=0)return order;}}
    List<Row> apply(List<Row> rows,long now){List<Row> matches=new ArrayList<>();for(Row row:rows)if(matches(row,now))matches.add(row);Collator collator=Collator.getInstance();collator.setStrength(Collator.PRIMARY);if(!sort.isEmpty())matches.sort((left,right)->{Object a=queryValue(left,sort),b=queryValue(right,sort);if(empty(a)||empty(b))return empty(a)==empty(b)?0:empty(a)?1:-1;int order;if(sort.equals("dueDate")){Long x=date(string(a)),y=date(string(b));order=x==null||y==null?0:x.compareTo(y);}else if(a instanceof Number&&b instanceof Number)order=Double.compare(((Number)a).doubleValue(),((Number)b).doubleValue());else order=natural(string(a),string(b),collator);return direction.equals("asc")?order:-order;});return matches;}
    static List<Row> rows(JSONObject board,JSONObject column){List<Row> rows=new ArrayList<>();JSONArray cards=column.optJSONArray("cards");if(cards!=null)for(int i=0;i<cards.length();i++){JSONObject card=cards.optJSONObject(i);if(card!=null)rows.add(new Row(board,column,card));}return rows;}
}
