package app.draftlab

import android.Manifest
import android.app.Activity
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var web: WebView

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.base))
        // The page may show the last ban/pick screen the window over the game has read.
        Web.setUp(web, { OverlayService.lastFrame }, ::apiKey, ::open) { runOnUiThread(::recreate) }
        web.addJavascriptInterface(Bridge(), "DraftNative")
        // The window is drawn from edge to edge (always so from Android 15). A WebView ignores its own
        // padding, so it sits in a frame that keeps it clear of the status bar, the cut-out and the navigation bar.
        val root = FrameLayout(this)
        root.setBackgroundColor(getColor(R.color.base))
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener { v: View, insets: WindowInsets ->
                val b = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(b.left, b.top, b.right, b.bottom)
                WindowInsets.CONSUMED
            }
        }
        web.loadUrl(Web.HOME)
        OverlayService.onChange = { runOnUiThread(::tellPage) }
        restartIfAsked(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        restartIfAsked(intent)
    }

    /** The "reading stopped" notice was tapped: ask for the screen again straight away. */
    private fun restartIfAsked(given: Intent?) {
        val asked = given ?: return
        if (asked.action != RESTART || OverlayService.running) return
        // Only once: turning the phone must not ask again.
        asked.action = null
        if (Settings.canDrawOverlays(this)) askNotifications()
    }

    override fun onDestroy() {
        OverlayService.onChange = null
        web.destroy()
        super.onDestroy()
    }

    override fun onResume() {
        super.onResume()
        tellPage()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        @Suppress("DEPRECATION")
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    /** Kept in the app's private storage, never handed back to a page. */
    private val account by lazy { getSharedPreferences("account", MODE_PRIVATE) }
    private fun apiKey(): String? = account.getString("key", null)

    private fun tellPage() = web.evaluateJavascript("window.__onNativeStatus && window.__onNativeStatus()", null)

    private fun open(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: Exception) {
            Toast.makeText(this, uri.toString(), Toast.LENGTH_LONG).show()
        }
    }

    private fun askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), ASK_NOTIFY)
        else askCapture()
    }

    private fun askCapture() {
        val m = getSystemService(MediaProjectionManager::class.java)
        // The whole screen: the game is started afterwards, so a single app cannot be chosen yet.
        val intent = if (Build.VERSION.SDK_INT >= 34) m.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()) else m.createScreenCaptureIntent()
        @Suppress("DEPRECATION")
        startActivityForResult(intent, ASK_CAPTURE)
    }

    /** The notification is only a convenience, so the answer does not matter. */
    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code == ASK_NOTIFY) askCapture()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(code, result, data)
        if (code != ASK_CAPTURE) return
        if (result != RESULT_OK || data == null) {
            Toast.makeText(this, Lang.of(this).getString(R.string.denied), Toast.LENGTH_LONG).show()
            return
        }
        startForegroundService(Intent(this, OverlayService::class.java).putExtra(OverlayService.RESULT, result).putExtra(OverlayService.DATA, data))
    }

    /** What the page may ask of the app. Called on a background thread. */
    inner class Bridge {
        @JavascriptInterface
        fun status(): String = JSONObject()
            .put("version", BuildConfig.VERSION_NAME)
            .put("overlayAllowed", Settings.canDrawOverlays(this@MainActivity))
            .put("running", OverlayService.running)
            .put("hasKey", !apiKey().isNullOrEmpty())
            .put("frameAt", OverlayService.lastFrameAt)
            .toString()

        @JavascriptInterface
        fun openOverlaySettings() = runOnUiThread {
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
        }

        @JavascriptInterface
        fun openAppInfo() = runOnUiThread {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }

        @JavascriptInterface
        fun start() = runOnUiThread {
            if (Settings.canDrawOverlays(this@MainActivity)) askNotifications() else tellPage()
        }

        @JavascriptInterface
        fun stop() = runOnUiThread { stopService(Intent(this@MainActivity, OverlayService::class.java)) }

        @JavascriptInterface
        fun openUrl(url: String) = runOnUiThread {
            val uri = Uri.parse(url)
            if (uri.scheme == "https") open(uri)
        }

        @JavascriptInterface
        fun setApiKey(key: String) {
            val k = key.trim()
            account.edit().apply { if (k.isEmpty()) remove("key") else putString("key", k) }.apply()
        }

        /** The text last copied. The page asks for it only when the player presses its paste button. */
        @JavascriptInterface
        fun clipboard(): String {
            val clip = getSystemService(ClipboardManager::class.java).primaryClip ?: return ""
            return if (clip.itemCount > 0) clip.getItemAt(0).text?.toString().orEmpty().take(500) else ""
        }

        /** What the screen reading did lately, for the settings. */
        @JavascriptInterface
        fun journal(): String = Journal.read(this@MainActivity)

        /** The language picked in the page, for the notification and the messages Android shows. */
        @JavascriptInterface
        fun setLang(lang: String) = Lang.set(this@MainActivity, lang)

        @JavascriptInterface
        fun place(kind: String, w: Int, h: Int, x: Int, y: Int) = Unit

        @JavascriptInterface
        fun frameDone() = Unit
    }

    companion object {
        const val RESTART = "app.draftlab.RESTART"
        private const val ASK_CAPTURE = 1
        private const val ASK_NOTIFY = 2
    }
}
