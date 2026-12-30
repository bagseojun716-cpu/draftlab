package app.draftlab

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * What the screen reading did, in short lines with the time, so that a failure on a phone can be explained afterwards.
 * No pictures, no names of players: only when a draft screen came and went and what had to be started again.
 * It outlives the app's process and is never sent anywhere; the player can copy it in the settings.
 */
object Journal {
    private const val KEY = "lines"
    private const val MOST = 120
    private var last = ""
    private var times = 1

    private fun store(c: Context) = c.applicationContext.getSharedPreferences("journal", Context.MODE_PRIVATE)

    /** The same kind of event again and again stays one line that counts them. */
    @Synchronized
    fun add(c: Context, kind: String, detail: String = "") {
        val lines = read(c).split('\n').filter { it.isNotEmpty() }.toMutableList()
        if (kind == last && lines.isNotEmpty()) {
            times++
            lines.removeAt(lines.size - 1)
        } else times = 1
        last = kind
        val at = SimpleDateFormat("MM-dd HH:mm:ss", Locale.US).format(Date())
        val said = detail.replace('\n', ' ').take(160)
        lines.add("$at $kind${if (said.isEmpty()) "" else " $said"}${if (times > 1) " x$times" else ""}")
        store(c).edit().putString(KEY, lines.takeLast(MOST).joinToString("\n")).apply()
    }

    @Synchronized
    fun read(c: Context): String = store(c).getString(KEY, "").orEmpty()
}
