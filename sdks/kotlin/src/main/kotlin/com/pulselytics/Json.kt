package com.pulselytics

/** Minimal JSON writer and parser for the shapes this SDK sends and
 * receives. Keeps the SDK dependency free. */
internal object Json {
    fun write(value: Any?): String {
        val out = StringBuilder()
        writeValue(value, out)
        return out.toString()
    }

    private fun writeValue(value: Any?, out: StringBuilder) {
        when (value) {
            null -> out.append("null")
            is String -> writeString(value, out)
            is Number, is Boolean -> out.append(value.toString())
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for ((key, item) in value) {
                    if (!first) out.append(',')
                    first = false
                    writeString(key.toString(), out)
                    out.append(':')
                    writeValue(item, out)
                }
                out.append('}')
            }
            is Iterable<*> -> {
                out.append('[')
                var first = true
                for (item in value) {
                    if (!first) out.append(',')
                    first = false
                    writeValue(item, out)
                }
                out.append(']')
            }
            else -> writeString(value.toString(), out)
        }
    }

    private fun writeString(text: String, out: StringBuilder) {
        out.append('"')
        for (c in text) {
            when (c) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (c.code < 0x20) {
                    out.append(String.format("\\u%04x", c.code))
                } else {
                    out.append(c)
                }
            }
        }
        out.append('"')
    }

    fun parse(text: String?): Any? {
        if (text.isNullOrBlank()) return null
        return Parser(text).value()
    }

    private class Parser(private val text: String) {
        private var pos = 0

        private fun skip() {
            while (pos < text.length && text[pos].isWhitespace()) pos++
        }

        fun value(): Any? {
            skip()
            if (pos >= text.length) return null
            return when (text[pos]) {
                '{' -> obj()
                '[' -> array()
                '"' -> string()
                't' -> { pos += 4; true }
                'f' -> { pos += 5; false }
                'n' -> { pos += 4; null }
                else -> number()
            }
        }

        private fun obj(): Map<String, Any?> {
            val map = linkedMapOf<String, Any?>()
            pos++
            skip()
            if (pos < text.length && text[pos] == '}') {
                pos++
                return map
            }
            while (pos < text.length) {
                skip()
                val key = string()
                skip()
                if (pos < text.length && text[pos] == ':') pos++
                map[key] = value()
                skip()
                if (pos < text.length && text[pos] == ',') { pos++; continue }
                if (pos < text.length && text[pos] == '}') pos++
                break
            }
            return map
        }

        private fun array(): List<Any?> {
            val list = mutableListOf<Any?>()
            pos++
            skip()
            if (pos < text.length && text[pos] == ']') {
                pos++
                return list
            }
            while (pos < text.length) {
                list.add(value())
                skip()
                if (pos < text.length && text[pos] == ',') { pos++; continue }
                if (pos < text.length && text[pos] == ']') pos++
                break
            }
            return list
        }

        private fun string(): String {
            val out = StringBuilder()
            pos++
            while (pos < text.length) {
                val c = text[pos++]
                if (c == '"') break
                if (c == '\\' && pos < text.length) {
                    when (val escaped = text[pos++]) {
                        'n' -> out.append('\n')
                        'r' -> out.append('\r')
                        't' -> out.append('\t')
                        'u' -> if (pos + 4 <= text.length) {
                            out.append(text.substring(pos, pos + 4).toInt(16).toChar())
                            pos += 4
                        }
                        else -> out.append(escaped)
                    }
                } else {
                    out.append(c)
                }
            }
            return out.toString()
        }

        private fun number(): Double {
            val start = pos
            while (pos < text.length && text[pos] in "-+0123456789.eE") pos++
            return text.substring(start, pos).toDoubleOrNull() ?: 0.0
        }
    }
}
