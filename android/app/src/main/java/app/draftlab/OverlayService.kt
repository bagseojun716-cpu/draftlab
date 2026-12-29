package app.draftlab

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Point
import android.graphics.drawable.Icon
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.view.ContextThemeWrapper
import android.view.Display
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import java.io.ByteArrayOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Looks at the screen while the game is running and shows the small advice window over it.
 * Frames stay in memory on this phone: the newest one only, and only while the draft screen is showing.
 */
class OverlayService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var thread: HandlerThread
    private lateinit var worker: Handler
    private lateinit var windows: WindowManager
    private lateinit var displays: DisplayManager

    private var projection: MediaProjection? = null
    private var screen: VirtualDisplay? = null
    private var reader: ImageReader? = null
    private var holder: DragFrame? = null
    private var web: WebView? = null
    private lateinit var params: WindowManager.LayoutParams

    // Worker thread only.
    private var draft = false
    private var misses = 0
    private var watching = false
    private var seq = 0
    /** Looks in a row that brought no picture at all. */
    private var blind = 0

    @Volatile private var frame: ByteArray? = null
    @Volatile private var busySince = 0L
    /** Set once this service itself is ending, so that Android ending the reading can be told apart. */
    private var quitting = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            quitting = true
            stopSelf()
            return START_NOT_STICKY
        }
        // Android requires the notification before the screen may be read.
        startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        val data = intent?.let { if (Build.VERSION.SDK_INT >= 33) it.getParcelableExtra(DATA, Intent::class.java) else @Suppress("DEPRECATION") it.getParcelableExtra(DATA) }
        if (data == null || projection != null) {
            if (projection == null) stopSelf()
            return START_NOT_STICKY
        }
        try {
            begin(intent.getIntExtra(RESULT, Activity.RESULT_CANCELED), data)
        } catch (e: Exception) {
            Toast.makeText(this, Lang.of(this).getString(R.string.failed), Toast.LENGTH_LONG).show()
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun begin(result: Int, data: Intent) {
        windows = getSystemService(WindowManager::class.java)
        displays = getSystemService(DisplayManager::class.java)
        thread = HandlerThread("screen").apply { start() }
        worker = Handler(thread.looper)
        showWindow()
        val p = getSystemService(MediaProjectionManager::class.java).getMediaProjection(result, data)
        projection = p
        p.registerCallback(object : MediaProjection.Callback() {
            // Android ended the reading: a screen recording or another app's screen share took over (only one app
            // may read the screen at a time), or the player stopped it from the status bar. Say so instead of
            // vanishing, and offer to start again.
            override fun onStop() {
                if (!quitting) stoppedFromOutside()
                quitting = true
                stopSelf()
            }
        }, main)
        getSystemService(NotificationManager::class.java).cancel(NOTICE_ID)
        val (w, h) = captureSize()
        val r = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
        reader = r
        screen = p.createVirtualDisplay("draft", w, h, resources.displayMetrics.densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, r.surface, null, worker)
        displays.registerDisplayListener(rotation, main)
        running = true
        onChange?.invoke()
        worker.post(looking)
    }

    override fun onDestroy() {
        quitting = true
        running = false
        if (projection != null) displays.unregisterDisplayListener(rotation)
        screen?.release()
        projection?.stop()
        if (::thread.isInitialized) {
            worker.removeCallbacksAndMessages(null)
            thread.quitSafely()
        }
        reader?.close()
        holder?.let { runCatching { windows.removeView(it) } }
        web?.destroy()
        frame = null
        // The screen holds other players' names: nothing of it stays once reading stops.
        lastFrame = null
        lastFrameAt = 0L
        onChange?.invoke()
        super.onDestroy()
    }

    // ---------- the screen ----------
    private fun displaySize(): Point {
        val p = Point()
        @Suppress("DEPRECATION")
        displays.getDisplay(Display.DEFAULT_DISPLAY).getRealSize(p)
        return p
    }

    /** 720 lines are enough to read the draft screen and keep the work small. */
    private fun captureSize(): Pair<Int, Int> {
        val p = displaySize()
        val k = minOf(1.0, 720.0 / minOf(p.x, p.y))
        return (p.x * k).roundToInt() / 2 * 2 to (p.y * k).roundToInt() / 2 * 2
    }

    private val rotation = object : DisplayManager.DisplayListener {
        override fun onDisplayChanged(id: Int) {
            if (id != Display.DEFAULT_DISPLAY) return
            val (w, h) = captureSize()
            worker.post {
                val old = reader ?: return@post
                if (old.width == w && old.height == h) return@post
                val next = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2)
                screen?.surface = null
                screen?.resize(w, h, resources.displayMetrics.densityDpi)
                reader = next
                watching = false
                old.close()
            }
            place()
        }

        override fun onDisplayAdded(id: Int) = Unit
        override fun onDisplayRemoved(id: Int) = Unit
    }

    /** The next look always comes, whatever went wrong in this one: reading must not stop for good while the game goes on. */
    private fun look() {
        try {
            glance()
        } catch (e: RuntimeException) {
            startOver()
        } catch (e: OutOfMemoryError) {
            startOver()
        }
    }

    /** Lets go of the screen and takes it up again at the next look. */
    private fun startOver() {
        runCatching { screen?.surface = null }
        watching = false
        blind = 0
        worker.removeCallbacks(looking)
        worker.postDelayed(looking, IDLE_EVERY_MS)
    }

    private val looking = Runnable { look() }

    /** One look at the screen. Outside a draft the screen is only copied for a moment every second or so. */
    private fun glance() {
        val r = reader ?: return
        if (!watching) {
            screen?.surface = r.surface
            watching = true
            worker.postDelayed(looking, SETTLE_MS)
            return
        }
        val now = SystemClock.uptimeMillis()
        var seen = false
        var isDraft = draft
        try {
            r.acquireLatestImage()?.use { img ->
                seen = true
                val plane = img.planes[0]
                val buf = plane.buffer
                val px = plane.pixelStride
                val row = plane.rowStride
                isDraft = DraftGate.isDraft(img.width, img.height) { x, y ->
                    val i = y * row + x * px
                    (buf.get(i).toInt() and 255 shl 16) or (buf.get(i + 1).toInt() and 255 shl 8) or (buf.get(i + 2).toInt() and 255)
                }
                if (isDraft && busySince == 0L) {
                    val wide = Bitmap.createBitmap(row / px, img.height, Bitmap.Config.ARGB_8888)
                    buf.rewind()
                    wide.copyPixelsFromBuffer(buf)
                    val bmp = if (wide.width == img.width) wide else Bitmap.createBitmap(wide, 0, 0, img.width, img.height)
                    val out = ByteArrayOutputStream(256 * 1024)
                    bmp.compress(Bitmap.CompressFormat.JPEG, 90, out)
                    frame = out.toByteArray()
                    lastFrame = frame
                    lastFrameAt = System.currentTimeMillis()
                    if (bmp !== wide) bmp.recycle()
                    wide.recycle()
                }
            }
        } catch (e: IllegalStateException) {
            // The reader was replaced while the screen was turning.
        }
        if (seen) blind = 0
        else if (++blind < (if (draft) BLIND_DRAFT else BLIND_IDLE)) {
            // No picture yet: a phone busy with loading the game needs longer than usual, so keep waiting for it.
            if (!draft) {
                worker.postDelayed(looking, SETTLE_MS)
                return
            }
        } else if (draft) return startOver()
        if (seen) {
            if (isDraft) {
                misses = 0
                draft = true
            } else if (draft && ++misses >= GONE_AFTER) {
                draft = false
                frame = null
                call("window.__onGone && window.__onGone()")
            }
        }
        // A page that does not answer (still loading) must not stop the reading for good.
        if (busySince != 0L && now - busySince > BUSY_LIMIT_MS) busySince = 0L
        if (draft && misses == 0 && frame != null && busySince == 0L) {
            busySince = now
            call("window.__onFrame && window.__onFrame(${++seq})")
        }
        if (draft) worker.postDelayed(looking, DRAFT_EVERY_MS)
        else {
            screen?.surface = null
            watching = false
            blind = 0
            worker.postDelayed(looking, IDLE_EVERY_MS)
        }
    }

    private fun call(js: String) = main.post { web?.evaluateJavascript(js, null) }

    private fun stoppedFromOutside() {
        val text = Lang.of(this)
        Toast.makeText(this, text.getString(R.string.stopped_toast), Toast.LENGTH_LONG).show()
        val m = getSystemService(NotificationManager::class.java)
        m.createNotificationChannel(NotificationChannel("notice", text.getString(R.string.notice_channel), NotificationManager.IMPORTANCE_DEFAULT))
        val again = PendingIntent.getActivity(
            this,
            2,
            Intent(this, MainActivity::class.java).setAction(MainActivity.RESTART).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        m.notify(
            NOTICE_ID,
            Notification.Builder(this, "notice")
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(text.getString(R.string.stopped_title))
                .setContentText(text.getString(R.string.stopped_text))
                .setStyle(Notification.BigTextStyle().bigText(text.getString(R.string.stopped_text)))
                .setContentIntent(again)
                .setAutoCancel(true)
                .build(),
        )
    }

    // ---------- the window ----------
    private val density get() = resources.displayMetrics.density

    private fun showWindow() {
        val themed = ContextThemeWrapper(this, R.style.App)
        val view = WebView(themed)
        view.setBackgroundColor(Color.TRANSPARENT)
        Web.setUp(view, { frame }, { null }, { }, ::rebuildWindow)
        view.addJavascriptInterface(Bridge(), "DraftNative")
        view.isVerticalScrollBarEnabled = false
        web = view
        val box = DragFrame(themed)
        box.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        holder = box
        params = WindowManager.LayoutParams(1, 1, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, HIDDEN_FLAGS, PixelFormat.TRANSLUCENT)
        params.gravity = Gravity.TOP or Gravity.START
        params.alpha = 0f
        params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        windows.addView(box, params)
        view.loadUrl(Web.OVERLAY)
    }

    /** The window's page process was ended by Android: a new window, so the advice comes back by itself. */
    private fun rebuildWindow() {
        main.post {
            holder?.let { runCatching { windows.removeView(it) } }
            web?.destroy()
            web = null
            holder = null
            busySince = 0L
            if (!quitting) showWindow()
        }
    }

    private var kind = "bar"
    private var wantW = 0
    private var wantH = 0
    private var wantX = 0
    private var wantY = 0
    private val spots by lazy { getSharedPreferences("window", MODE_PRIVATE) }

    private fun place() {
        val box = holder ?: return
        val d = displaySize()
        if (wantW == 0 || d.x < d.y) {
            params.width = 1
            params.height = 1
            params.alpha = 0f
            params.flags = HIDDEN_FLAGS
        } else {
            params.width = (wantW * density).roundToInt().coerceAtMost(d.x - d.y * CLEAR_LEFT / 900)
            params.height = (wantH * density).roundToInt().coerceAtMost(d.y)
            params.alpha = 1f
            params.flags = SHOWN_FLAGS
            settle(d, (wantX * density).roundToInt() + spots.getInt("dx_$kind", 0), (wantY * density).roundToInt() + spots.getInt("dy_$kind", 0))
        }
        runCatching { windows.updateViewLayout(box, params) }
    }

    /** Keeps the window off the parts of the screen that are read: the left panel and the map title. */
    private fun settle(d: Point, x: Int, y: Int) {
        val left = d.y * CLEAR_LEFT / 900
        params.x = x.coerceIn(left, maxOf(left, d.x - params.width))
        val top = if (params.x < d.y * CLEAR_TITLE / 900) d.y * CLEAR_TOP / 900 else 0
        params.y = y.coerceIn(top, maxOf(top, d.y - params.height))
    }

    /** Lets the header be dragged; taps go to the page as usual. */
    private inner class DragFrame(context: android.content.Context) : FrameLayout(context) {
        private val slop = ViewConfiguration.get(context).scaledTouchSlop
        private var downX = 0f
        private var downY = 0f
        private var startX = 0
        private var startY = 0
        private var dragging = false

        override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = e.rawX
                    downY = e.rawY
                    startX = params.x
                    startY = params.y
                    dragging = false
                    return false
                }
                MotionEvent.ACTION_MOVE -> {
                    val small = kind == "bar"
                    val inHeader = downY - startY < 36 * density
                    if ((small || inHeader) && (abs(e.rawX - downX) > slop || abs(e.rawY - downY) > slop)) dragging = true
                    return dragging
                }
            }
            return dragging
        }

        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(e: MotionEvent): Boolean {
            val d = displaySize()
            when (e.actionMasked) {
                MotionEvent.ACTION_MOVE -> {
                    settle(d, startX + (e.rawX - downX).roundToInt(), startY + (e.rawY - downY).roundToInt())
                    runCatching { windows.updateViewLayout(this, params) }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    spots.edit().putInt("dx_$kind", params.x - (wantX * density).roundToInt()).putInt("dy_$kind", params.y - (wantY * density).roundToInt()).apply()
                }
            }
            return true
        }
    }

    /** What the advice window may ask of the app. Called on a background thread. */
    inner class Bridge {
        @JavascriptInterface
        fun status(): String {
            val d = displaySize()
            val long = (maxOf(d.x, d.y) / density).roundToInt()
            val short = (minOf(d.x, d.y) / density).roundToInt()
            return org.json.JSONObject()
                .put("version", BuildConfig.VERSION_NAME).put("overlayAllowed", true).put("running", true).put("hasKey", false)
                .put("screen", org.json.JSONObject().put("w", long).put("h", short))
                .toString()
        }

        /** Where the page wants the window, in dp. The player may have dragged that kind of window elsewhere. */
        @JavascriptInterface
        fun place(kind: String, w: Int, h: Int, x: Int, y: Int) {
            main.post {
                this@OverlayService.kind = if (kind == "bar") "bar" else "panel"
                wantW = w.coerceIn(0, 900)
                wantH = h.coerceIn(0, 600)
                wantX = x.coerceIn(0, 4000)
                wantY = y.coerceIn(0, 4000)
                place()
            }
        }

        @JavascriptInterface
        fun setApiKey(key: String) = Unit

        @JavascriptInterface
        fun setLang(lang: String) = Lang.set(this@OverlayService, lang)

        @JavascriptInterface
        fun frameDone() {
            busySince = 0L
        }

        @JavascriptInterface
        fun openOverlaySettings() = Unit

        @JavascriptInterface
        fun openAppInfo() = Unit

        @JavascriptInterface
        fun start() = Unit

        @JavascriptInterface
        fun stop() = main.post {
            quitting = true
            stopSelf()
        }.let { }

        @JavascriptInterface
        fun openUrl(url: String) = Unit
    }

    private fun notification(): Notification {
        val m = getSystemService(NotificationManager::class.java)
        val text = Lang.of(this)
        m.createNotificationChannel(NotificationChannel("run", text.getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, OverlayService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "run")
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(text.getString(R.string.running))
            .setContentText(text.getString(R.string.running_text))
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat), text.getString(R.string.stop), stop).build())
            .build()
    }

    companion object {
        /** The last ban/pick screen read, for the app's own page while reading goes on. Memory only. */
        @Volatile var lastFrame: ByteArray? = null
        @Volatile var lastFrameAt = 0L

        const val RESULT = "result"
        const val DATA = "data"
        private const val STOP = "stop"

        private const val SETTLE_MS = 220L
        private const val DRAFT_EVERY_MS = 380L
        private const val IDLE_EVERY_MS = 1200L
        private const val BUSY_LIMIT_MS = 5000L
        /** Looks in a row without the draft screen before the window goes: a popup or an emote may cover it for a moment. */
        private const val GONE_AFTER = 5
        /** Looks without a picture before the screen is let go and taken up again. */
        private const val BLIND_IDLE = 8
        private const val BLIND_DRAFT = 16
        private const val NOTICE_ID = 2
        /** In units of a screen 900 high. */
        private const val CLEAR_LEFT = 712
        private const val CLEAR_TOP = 100
        private const val CLEAR_TITLE = 1144

        private const val SHOWN_FLAGS = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
        private const val HIDDEN_FLAGS = SHOWN_FLAGS or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE

        @Volatile var running = false
            private set
        var onChange: (() -> Unit)? = null
    }
}
