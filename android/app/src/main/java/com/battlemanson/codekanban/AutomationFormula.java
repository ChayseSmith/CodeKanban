package com.battlemanson.codekanban;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Read-only expressions evaluated against the automation's work-item snapshot. */
final class AutomationFormula {
    private static final Pattern TOKEN = Pattern.compile(
            "\\s*(==|!=|<=|>=|&&|\\|\\||[.\\[\\](),!<>+*/%-]|"
            + "\"(?:[^\"\\\\\\r\\n]|\\\\[\"\\\\/bfnrt]|\\\\u[0-9a-fA-F]{4})*\"|"
            + "\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|[A-Za-z_][A-Za-z_0-9]*)");
    private static final Map<String, Expression> CACHE = new LinkedHashMap<>(64, .75f, true);

    private record Context(AutomationEngine.Item item, Object element, Budget budget) {}

    private static final class Budget {
        private int remaining = 10_000;
        void step() { if (--remaining < 0) throw new EvaluationLimit(); }
    }

    private static final class EvaluationLimit extends RuntimeException {}
    private interface Expression { Object read(Context context); }

    private AutomationFormula() {}

    static void validate(String formula) throws JSONException { compile(formula); }

    static boolean matches(String formula, AutomationEngine.Item item) throws JSONException {
        try {
            return Boolean.TRUE.equals(compile(formula).read(new Context(item, null, new Budget())));
        } catch (EvaluationLimit limit) {
            return false;
        }
    }

    private static synchronized Expression compile(String formula) throws JSONException {
        Expression existing = CACHE.get(formula);
        if (existing != null) return existing;
        if (formula.length() > 1024) throw new JSONException("Use at most 1024 characters in a formula.");
        Parser parser = new Parser(formula);
        Expression expression = parser.or();
        if (parser.token != null) throw parser.invalid("Unexpected token");
        if (CACHE.size() >= 64) CACHE.remove(CACHE.keySet().iterator().next());
        CACHE.put(formula, expression);
        return expression;
    }

    private static final class Parser {
        private final String source;
        private int position, depth;
        private String token;

        Parser(String source) throws JSONException {
            this.source = source.trim();
            advance();
        }

        void advance() throws JSONException {
            token = null;
            if (position == source.length()) return;
            Matcher matcher = TOKEN.matcher(source).region(position, source.length());
            if (!matcher.lookingAt()) throw invalid("Unexpected character");
            token = matcher.group(1);
            position = matcher.end();
        }

        JSONException invalid(String message) {
            return new JSONException(message + " near character " + Math.max(1, position) + ".");
        }

        boolean take(String value) throws JSONException {
            if (!value.equals(token)) return false;
            advance();
            return true;
        }

        void expect(String value) throws JSONException {
            if (!take(value)) throw invalid("Expected " + value);
        }

        Expression or() throws JSONException {
            Expression result = and();
            while (take("or") || take("||")) {
                Expression left = result, right = and();
                result = c -> truth(left.read(c)) || truth(right.read(c));
            }
            return result;
        }

        Expression and() throws JSONException {
            Expression result = comparison();
            while (take("and") || take("&&")) {
                Expression left = result, right = comparison();
                result = c -> truth(left.read(c)) && truth(right.read(c));
            }
            return result;
        }

        Expression comparison() throws JSONException {
            Expression left = sum();
            if (token == null) return left;
            String operator = token;
            switch (operator) {
                case "==": case "!=": case ">": case ">=": case "<": case "<=":
                case "in": case "contains":
                    advance();
                    break;
                case "not":
                    advance();
                    expect("in");
                    operator = "not in";
                    break;
                default: return left;
            }
            String op = operator;
            Expression right = sum();
            return c -> compare(op, left.read(c), right.read(c));
        }

        Expression sum() throws JSONException {
            Expression result = product();
            while ("+".equals(token) || "-".equals(token)) {
                String op = token;
                advance();
                Expression left = result, right = product();
                result = c -> arithmetic(op, left.read(c), right.read(c));
            }
            return result;
        }

        Expression product() throws JSONException {
            Expression result = term();
            while ("*".equals(token) || "/".equals(token) || "%".equals(token)) {
                String op = token;
                advance();
                Expression left = result, right = term();
                result = c -> arithmetic(op, left.read(c), right.read(c));
            }
            return result;
        }

        Expression term() throws JSONException {
            if (++depth > 32) throw invalid("Formula is nested too deeply");
            try {
                if (take("!") || take("not")) {
                    Expression expression = term();
                    return c -> !truth(expression.read(c));
                }
                if (take("-")) {
                    Expression expression = term();
                    return c -> arithmetic("-", 0, expression.read(c));
                }
                Expression result = atom();
                while (true) {
                    Expression base = result;
                    if (take(".")) {
                        if (token == null || !Character.isJavaIdentifierStart(token.charAt(0)))
                            throw invalid("Expected a property name");
                        String key = token;
                        advance();
                        result = c -> property(base.read(c), key, c.budget());
                    } else if (take("[")) {
                        Expression index = or();
                        expect("]");
                        result = c -> subscript(base.read(c), index.read(c), c.budget());
                    } else return result;
                }
            } finally {
                depth--;
            }
        }

        Expression atom() throws JSONException {
            if (take("(")) {
                Expression expression = or();
                expect(")");
                return expression;
            }
            if (take("[")) {
                List<Expression> values = new ArrayList<>();
                if (!take("]")) {
                    do { values.add(or()); } while (take(","));
                    expect("]");
                }
                return c -> {
                    List<Object> result = new ArrayList<>(values.size());
                    for (Expression value : values) result.add(value.read(c));
                    return result;
                };
            }
            if (token == null) throw invalid("Expected a value");
            String value = token;
            advance();
            switch (value) {
                case "this": return Context::item;
                case "it": return Context::element;
                case "true": return c -> true;
                case "false": return c -> false;
                case "null": return c -> null;
                case "exists": case "any": case "all": return function(value);
                default:
                    if (value.startsWith("\"")) {
                        String decoded = new JSONArray("[" + value + "]").getString(0);
                        return c -> decoded;
                    }
                    if (Character.isDigit(value.charAt(0))) {
                        BigDecimal number = decimal(value);
                        if (number != null) return c -> number;
                    }
                    throw invalid("Unknown value " + value);
            }
        }

        Expression function(String name) throws JSONException {
            expect("(");
            Expression value = or();
            if (name.equals("exists")) {
                expect(")");
                return c -> value.read(c) != null;
            }
            expect(",");
            Expression predicate = or();
            expect(")");
            return c -> {
                Object array = value.read(c);
                int size = length(array);
                if (size < 0) return false;
                boolean all = name.equals("all");
                for (int i = 0; i < size; i++) {
                    c.budget().step();
                    boolean matched = truth(predicate.read(new Context(c.item(), element(array, i), c.budget())));
                    if (matched != all) return matched;
                }
                return all;
            };
        }
    }

    private static boolean truth(Object value) { return Boolean.TRUE.equals(value); }

    private static Object property(Object object, String key, Budget budget) {
        budget.step();
        if (object instanceof AutomationEngine.Item item) {
            switch (key) {
                case "board": return item.board;
                case "column": return item.column;
                case "tasks": case "childTasks": case "child_tasks":
                    JSONArray tasks = item.card.optJSONArray("tasks");
                    return tasks == null ? Collections.emptyList() : tasks;
                case "children": case "childItems": case "child_items": case "childWorkItems": case "child_work_items":
                    return children(item);
                case "parent": case "parentItem": case "parent_item": return parent(item);
                case "user_preference": key = "userPreference"; break;
                case "story_points": case "storyPoints": key = "points"; break;
                case "difficultyEstimation": case "difficulty_estimation": key = "difficulty"; break;
                default: break;
            }
            return WorkItemQuery.raw(item.card, key);
        }
        if (object instanceof JSONObject json) {
            Object value = json.opt(key);
            if (value == null && key.equals("checked")) value = json.opt("done");
            if (value == null) value = WorkItemQuery.raw(json, key);
            return JSONObject.NULL.equals(value) ? null : value;
        }
        int size = length(object);
        if (size < 0) return null;
        if ("length".equals(key)) return size;
        List<Object> projected = new ArrayList<>(size);
        for (int i = 0; i < size; i++) projected.add(property(element(object, i), key, budget));
        return projected;
    }

    private static List<AutomationEngine.Item> children(AutomationEngine.Item item) {
        List<AutomationEngine.Item> children = new ArrayList<>();
        String id = item.card.optString("id");
        if (id.isEmpty()) return children;
        try {
            for (WorkItemRelations.Entry entry : WorkItemRelations.entries(item.board)) {
                if (id.equals(entry.card.optString("parentId")))
                    children.add(new AutomationEngine.Item(item.board, entry.column, entry.card));
            }
        } catch (JSONException invalidBoard) { return Collections.emptyList(); }
        return children;
    }

    private static Object parent(AutomationEngine.Item item) {
        String id = item.card.optString("parentId");
        if (id.isEmpty()) return null;
        try {
            WorkItemRelations.Entry entry = WorkItemRelations.find(item.board, id);
            return entry == null ? null : new AutomationEngine.Item(item.board, entry.column, entry.card);
        } catch (JSONException invalidBoard) { return null; }
    }

    private static Object subscript(Object array, Object index, Budget budget) {
        if (index instanceof String key) return property(array, key, budget);
        if (!(index instanceof Number number)) return null;
        int slot = number.intValue();
        return slot >= 0 && number.doubleValue() == slot && slot < length(array) ? element(array, slot) : null;
    }

    private static int length(Object array) {
        if (array instanceof JSONArray json) return json.length();
        if (array instanceof List<?> list) return list.size();
        return -1;
    }

    private static Object element(Object array, int index) {
        Object value = array instanceof JSONArray json ? json.opt(index) : ((List<?>) array).get(index);
        return JSONObject.NULL.equals(value) ? null : value;
    }

    private static boolean compare(String op, Object left, Object right) {
        switch (op) {
            case "in": return contains(right, left);
            case "not in": return length(right) >= 0 && left != null && !contains(right, left);
            case "contains": return contains(left, right);
            case "==": return equal(left, right);
            case "!=": return !equal(left, right);
            default:
                BigDecimal a = decimal(left), b = decimal(right);
                int ordered;
                if (a != null && b != null) ordered = a.compareTo(b);
                else if (left instanceof String x && right instanceof String y) ordered = x.compareToIgnoreCase(y);
                else return false;
                return switch (op) {
                    case ">" -> ordered > 0;
                    case ">=" -> ordered >= 0;
                    case "<" -> ordered < 0;
                    default -> ordered <= 0;
                };
        }
    }

    private static boolean contains(Object array, Object value) {
        if (array instanceof String text && value instanceof String needle)
            return text.toLowerCase(java.util.Locale.ROOT).contains(needle.toLowerCase(java.util.Locale.ROOT));
        for (int i = 0; i < length(array); i++) if (equal(element(array, i), value)) return true;
        return false;
    }

    private static boolean equal(Object left, Object right) {
        // Board and column references expose all properties and also compare directly by name.
        if (left instanceof JSONObject object && right instanceof String && object.has("name")) left = object.optString("name");
        if (right instanceof JSONObject object && left instanceof String && object.has("name")) right = object.optString("name");
        if (left instanceof String a && right instanceof String b) return a.equalsIgnoreCase(b);
        if (left instanceof Number || right instanceof Number) {
            BigDecimal a = decimal(left), b = decimal(right);
            return a != null && b != null && a.compareTo(b) == 0;
        }
        if (length(left) >= 0 && length(right) >= 0) {
            if (length(left) != length(right)) return false;
            for (int i = 0; i < length(left); i++) if (!equal(element(left, i), element(right, i))) return false;
            return true;
        }
        return Objects.equals(left, right);
    }

    private static BigDecimal decimal(Object value) {
        if (!(value instanceof Number) && !(value instanceof String)) return null;
        try {
            BigDecimal result = new BigDecimal(value.toString());
            return Math.abs((long) result.scale()) <= 128 && result.precision() <= 128 ? result : null;
        } catch (NumberFormatException invalid) { return null; }
    }

    private static Object arithmetic(String op, Object left, Object right) {
        BigDecimal a = decimal(left), b = decimal(right);
        if (a == null || b == null) return null;
        return switch (op) {
            case "+" -> a.add(b);
            case "-" -> a.subtract(b);
            case "*" -> a.multiply(b);
            case "/" -> b.signum() == 0 ? null : a.divide(b, java.math.MathContext.DECIMAL128);
            default -> b.signum() == 0 ? null : a.remainder(b);
        };
    }
}
