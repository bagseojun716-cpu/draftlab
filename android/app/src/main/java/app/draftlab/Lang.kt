package app.draftlab

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/** The language picked in the app's settings, for the few texts Android shows itself. */
object Lang {
    private fun prefs(c: Context) = c.getSharedPreferences("account", Context.MODE_PRIVATE)

    fun set(c: Context, lang: String) {
        if (lang == "ko" || lang == "en") prefs(c).edit().putString("lang", lang).apply()
    }

    /** A context whose texts are in the picked language (the phone's own language until one is picked). */
    fun of(c: Context): Context {
        val l = prefs(c).getString("lang", null) ?: return c
        val conf = Configuration(c.resources.configuration)
        conf.setLocale(Locale.forLanguageTag(l))
        return c.createConfigurationContext(conf)
    }
}
