package com.pulselytics;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Minimal JSON writer and parser for the shapes this SDK sends and
 * receives. Keeps the SDK dependency free. */
final class Json {
    private Json() {}

    static String write(Object value) {
        StringBuilder out = new StringBuilder();
        writeValue(value, out);
        return out.toString();
    }

    private static void writeValue(Object value, StringBuilder out) {
        if (value == null) {
            out.append("null");
        } else if (value instanceof String) {
            writeString((String) value, out);
        } else if (value instanceof Number || value instanceof Boolean) {
            out.append(value.toString());
        } else if (value instanceof Map) {
            out.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> entry : ((Map<?, ?>) value).entrySet()) {
                if (!first) out.append(',');
                first = false;
                writeString(String.valueOf(entry.getKey()), out);
                out.append(':');
                writeValue(entry.getValue(), out);
            }
            out.append('}');
        } else if (value instanceof Iterable) {
            out.append('[');
            boolean first = true;
            for (Object item : (Iterable<?>) value) {
                if (!first) out.append(',');
                first = false;
                writeValue(item, out);
            }
            out.append(']');
        } else {
            writeString(value.toString(), out);
        }
    }

    private static void writeString(String text, StringBuilder out) {
        out.append('"');
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            switch (c) {
                case '"': out.append("\\\""); break;
                case '\\': out.append("\\\\"); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
            }
        }
        out.append('"');
    }

    static Object parse(String text) {
        if (text == null || text.isBlank()) return null;
        Parser parser = new Parser(text);
        Object value = parser.value();
        return value;
    }

    private static final class Parser {
        private final String text;
        private int pos;

        Parser(String text) { this.text = text; }

        private void skip() {
            while (pos < text.length()
                    && Character.isWhitespace(text.charAt(pos))) pos++;
        }

        Object value() {
            skip();
            if (pos >= text.length()) return null;
            char c = text.charAt(pos);
            if (c == '{') return object();
            if (c == '[') return array();
            if (c == '"') return string();
            if (text.startsWith("true", pos)) { pos += 4; return Boolean.TRUE; }
            if (text.startsWith("false", pos)) { pos += 5; return Boolean.FALSE; }
            if (text.startsWith("null", pos)) { pos += 4; return null; }
            return number();
        }

        private Map<String, Object> object() {
            Map<String, Object> map = new LinkedHashMap<>();
            pos++;
            skip();
            if (pos < text.length() && text.charAt(pos) == '}') {
                pos++;
                return map;
            }
            while (pos < text.length()) {
                skip();
                String key = string();
                skip();
                if (pos < text.length() && text.charAt(pos) == ':') pos++;
                map.put(key, value());
                skip();
                if (pos < text.length() && text.charAt(pos) == ',') { pos++; continue; }
                if (pos < text.length() && text.charAt(pos) == '}') pos++;
                break;
            }
            return map;
        }

        private List<Object> array() {
            List<Object> list = new ArrayList<>();
            pos++;
            skip();
            if (pos < text.length() && text.charAt(pos) == ']') {
                pos++;
                return list;
            }
            while (pos < text.length()) {
                list.add(value());
                skip();
                if (pos < text.length() && text.charAt(pos) == ',') { pos++; continue; }
                if (pos < text.length() && text.charAt(pos) == ']') pos++;
                break;
            }
            return list;
        }

        private String string() {
            StringBuilder out = new StringBuilder();
            pos++;
            while (pos < text.length()) {
                char c = text.charAt(pos++);
                if (c == '"') break;
                if (c == '\\' && pos < text.length()) {
                    char escaped = text.charAt(pos++);
                    switch (escaped) {
                        case 'n': out.append('\n'); break;
                        case 'r': out.append('\r'); break;
                        case 't': out.append('\t'); break;
                        case 'u':
                            if (pos + 4 <= text.length()) {
                                out.append((char) Integer.parseInt(
                                        text.substring(pos, pos + 4), 16));
                                pos += 4;
                            }
                            break;
                        default: out.append(escaped);
                    }
                } else {
                    out.append(c);
                }
            }
            return out.toString();
        }

        private Number number() {
            int start = pos;
            while (pos < text.length()
                    && "-+0123456789.eE".indexOf(text.charAt(pos)) >= 0) pos++;
            String raw = text.substring(start, pos);
            try {
                return Double.parseDouble(raw);
            } catch (NumberFormatException error) {
                return 0;
            }
        }
    }
}
