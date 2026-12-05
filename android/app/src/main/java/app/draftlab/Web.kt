package app.draftlab

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/** Serves the bundled pages under a private https address, so they run like an ordinary secure site. */
object Web {
    private const val HOST = "appassets.androidplatform.net"
    const val HOME = "https://$HOST/index.html"
    const val OVERLAY = "https://$HOST/overlay.html"

    /** The only other sites a page may read through the app, and only their public pages. */
    private val SITES = setOf("brawl-up.com", "brawlstats.org", "www.brawlplanet.com")
    private const val AGENT = "Mozilla/5.0 (compatible; personal-meta-reader/1.0)"
    private const val MAX_PAGE = 4 * 1024 * 1024

    private val TYPES = mapOf(
        "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "json" to "application/json",
        "webmanifest" to "application/manifest+json", "svg" to "image/svg+xml", "png" to "image/png", "woff2" to "font/woff2",
    )

    @SuppressLint("SetJavaScriptEnabled")
    fun setUp(view: WebView, frame: () -> ByteArray?, apiKey: () -> String?, onLink: (Uri) -> Unit, onCrash: () -> Unit = {}) {
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            textZoom = 100
        }
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != HOST) return null
                return when (val path = r.url.path.orEmpty()) {
                    "/__frame" -> frame()?.let { ok("image/jpeg", ByteArrayInputStream(it)) } ?: error(404)
                    "/__player" -> player(r.url.getQueryParameter("tag").orEmpty(), apiKey(), "")
                    "/__battlelog" -> player(r.url.getQueryParameter("tag").orEmpty(), apiKey(), "/battlelog")
                    "/__site" -> site(r.url.getQueryParameter("url").orEmpty())
                    else -> asset(view.context, path.trimStart('/').ifEmpty { "index.html" })
                }
            }

            // Android may end the page's process when memory runs low (a game and a recording use a lot). The WebView
            // is then dead: say so instead of letting it take the whole app down, and let the owner build a new one.
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                onCrash()
                return true
            }

            // Only the app's own pages are ever shown here; everything else opens in the browser.
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.host == HOST) return false
                if (r.url.scheme == "https") onLink(r.url)
                return true
            }
        }
    }

    private fun ok(type: String, body: InputStream) =
        WebResourceResponse(type, if (type.startsWith("text/") || type.endsWith("json")) "utf-8" else null, body)

    private fun error(code: Int) =
        WebResourceResponse("text/plain", "utf-8", code, "Error", emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun asset(context: Context, path: String): WebResourceResponse {
        if (".." in path) return error(404)
        return try {
            ok(TYPES[path.substringAfterLast('.')] ?: "application/octet-stream", context.assets.open("www/$path"))
        } catch (e: java.io.IOException) {
            error(404)
        }
    }

    private val TAG = Regex("[0289PYLQGRJCUV]{3,15}")

    /**
     * One player's collection (or battle log) from the official API. Keys only work from registered addresses and a phone's
     * address changes, so the request goes through RoyaleAPI's proxy, as the app tells the player.
     */
    private fun player(tag: String, key: String?, part: String): WebResourceResponse = try {
        if (!TAG.matches(tag)) error(400)
        else if (key.isNullOrEmpty()) error(401)
        else {
            val c = URL("https://bsproxy.royaleapi.dev/v1/players/%23$tag$part").openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 8000
            c.readTimeout = 12000
            c.setRequestProperty("Authorization", "Bearer $key")
            c.setRequestProperty("Accept", "application/json")
            try {
                if (c.responseCode != 200) error(if (c.responseCode in 400..599) c.responseCode else 502)
                else ok("application/json", ByteArrayInputStream(read(c.inputStream)))
            } finally {
                c.disconnect()
            }
        }
    } catch (e: Exception) {
        error(502)
    }

    private fun read(input: InputStream): ByteArray = input.use {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (out.size() < MAX_PAGE) {
          val n = it.read(buf)
          if (n < 0) break
          out.write(buf, 0, n)
        }
        out.toByteArray()
    }

    private fun site(address: String): WebResourceResponse = try {
        val url = URL(address)
        require(url.protocol == "https" && url.host in SITES && url.port == -1)
        val c = url.openConnection() as HttpURLConnection
        c.instanceFollowRedirects = false
        c.connectTimeout = 8000
        c.readTimeout = 12000
        c.setRequestProperty("User-Agent", AGENT)
        try {
            if (c.responseCode != 200) error(if (c.responseCode in 400..599) c.responseCode else 502)
            else ok("text/html", ByteArrayInputStream(read(c.inputStream)))
        } finally {
            c.disconnect()
        }
    } catch (e: Exception) {
        error(502)
    }
}
