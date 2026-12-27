package com.kanosena.app.core

// The server keeps a post's words as simple HTML. The app writes plain lines.

/** Each line becomes a paragraph. */
fun htmlFrom(text: String): String = text.replace("\r\n", "\n").split("\n").joinToString("") { "<p>${escape(it)}</p>" }

private fun escape(line: String) = line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

/**
 * The words of a post that can be edited here without losing anything, or
 * null when it holds more than plain lines (bold, lists, mentions). Such a
 * post is opened on the website instead.
 */
fun plainFrom(html: String): String? {
    if ('<' !in html) return unescape(html)
    if (TAG.findAll(html).any { it.value.lowercase() !in PLAIN_TAGS }) return null
    return readable(html)
}

/** Any post's words, to read. */
fun readable(html: String): String {
    if ('<' !in html) return unescape(html)
    val text = html
        .replace(Regex("\\s*\\n\\s*"), " ")
        .replace(Regex("(?i)<br\\s*/?>"), "\n")
        .replace(Regex("(?i)<li[^>]*>\\s*(<p[^>]*>)?"), "• ")
        .replace(Regex("(?i)</p>\\s*</li>"), "\n")
        .replace(Regex("(?i)</(p|li|h[1-6])>"), "\n")
        .replace(TAG, "")
    return unescape(text).removeSuffix("\n")
}

private val TAG = Regex("</?[a-zA-Z][^>]*>")
private val PLAIN_TAGS = setOf("<p>", "</p>", "<br>", "<br/>", "<br />")
private val ENTITY = Regex("&(#\\d{1,7}|#[xX][0-9a-fA-F]{1,6}|amp|lt|gt|quot|apos|nbsp);")

// In one pass, so "&amp;lt;" stays "&lt;"
private fun unescape(text: String) = ENTITY.replace(text) { found ->
    when (val name = found.groupValues[1]) {
        "amp" -> "&"
        "lt" -> "<"
        "gt" -> ">"
        "quot" -> "\""
        "apos" -> "'"
        "nbsp" -> "\u00A0"
        else -> {
            val code = if (name[1] in "xX") name.drop(2).toInt(16) else name.drop(1).toInt()
            if (Character.isValidCodePoint(code) && code != 0) String(Character.toChars(code)) else found.value
        }
    }
}
