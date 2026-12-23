package com.uruj.liquidgravity

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import java.io.File

/** Small bridge the game calls for haptics and sharing. */
class GameBridge(private val activity: Activity, private val ads: () -> Ads?, private val cloud: () -> Cloud?) {
    private val vibrator: Vibrator? by lazy {
        if (Build.VERSION.SDK_INT >= 31) {
            (activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    /** ms: duration, strength: 1..255 */
    @JavascriptInterface
    fun haptic(ms: Int, strength: Int) {
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        val amp = strength.coerceIn(1, 255)
        val dur = ms.coerceIn(1, 400).toLong()
        try {
            if (v.hasAmplitudeControl()) v.vibrate(VibrationEffect.createOneShot(dur, amp))
            else v.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE))
        } catch (_: Exception) { }
    }

    /** Pattern: comma separated on,off,on... in ms with amplitudes in a second list. */
    @JavascriptInterface
    fun hapticPattern(timings: String, amps: String) {
        val v = vibrator ?: return
        try {
            val t = timings.split(",").map { it.trim().toLong() }.toLongArray()
            val a = amps.split(",").map { it.trim().toInt().coerceIn(0, 255) }.toIntArray()
            if (t.size != a.size || t.isEmpty()) return
            v.vibrate(VibrationEffect.createWaveform(t, a, -1))
        } catch (_: Exception) { }
    }

    @JavascriptInterface
    fun share(text: String) {
        activity.runOnUiThread {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
            }
            activity.startActivity(Intent.createChooser(send, null))
        }
    }

    /** Shares a replay clip the game made. Only GIFs, written to the app's own cache. */
    @JavascriptInterface
    fun shareFile(b64: String, mime: String, name: String, text: String) {
        try {
            if (mime != "image/gif" || b64.length > 24_000_000) return
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val dir = File(activity.cacheDir, "shared").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val safe = name.replace(Regex("[^A-Za-z0-9._-]"), "_").take(60).let { if (it.endsWith(".gif")) it else "clip.gif" }
            val file = File(dir, safe)
            file.writeBytes(bytes)
            val uri = FileProvider.getUriForFile(activity, activity.packageName + ".files", file)
            activity.runOnUiThread {
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "image/gif"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    if (text.isNotEmpty()) putExtra(Intent.EXTRA_TEXT, text.take(300))
                    clipData = ClipData.newRawUri("", uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            }
        } catch (_: Exception) { }
    }

    @JavascriptInterface
    fun isAndroid(): Boolean = true

    // ---- smoothness test (temporary, remove before launch with bench.js) ----

    /** Phone details for the smoothness report. No account, name or sign-in details. */
    @JavascriptInterface
    fun deviceInfo(): String = try {
        val o = org.json.JSONObject()
        o.put("maker", Build.MANUFACTURER); o.put("model", Build.MODEL)
        o.put("android", Build.VERSION.RELEASE); o.put("sdk", Build.VERSION.SDK_INT)
        o.put("webview", android.webkit.WebView.getCurrentWebViewPackage()?.versionName ?: "not available")
        val pm = activity.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
        o.put("batterySaver", pm.isPowerSaveMode)
        if (Build.VERSION.SDK_INT >= 29) o.put("heat", when (pm.currentThermalStatus) {
            0 -> "none"; 1 -> "light"; 2 -> "moderate"; 3 -> "severe"; 4 -> "critical"; 5 -> "emergency"; 6 -> "shutdown"; else -> "unknown" })
        else o.put("heat", "not available")
        if (Build.VERSION.SDK_INT >= 30) { val h = pm.getThermalHeadroom(0); o.put("heatHeadroom", if (h.isNaN()) "not available" else h.toString()) }
        else o.put("heatHeadroom", "not available")
        val bm = activity.getSystemService(Context.BATTERY_SERVICE) as android.os.BatteryManager
        o.put("battery", bm.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY))
        o.put("charging", bm.isCharging)
        o.put("screen", displayHz())
        o.toString()
    } catch (e: Exception) { "{}" }

    /** Shares the smoothness report as a text file through Android's share sheet. */
    @JavascriptInterface
    fun shareReport(text: String) {
        try {
            if (text.length > 3_000_000) return
            val dir = File(activity.cacheDir, "shared").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val file = File(dir, "liquid-gravity-smoothness.txt")
            file.writeText(text)
            val uri = FileProvider.getUriForFile(activity, activity.packageName + ".files", file)
            activity.runOnUiThread {
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    putExtra(Intent.EXTRA_SUBJECT, "Liquid Gravity smoothness report")
                    clipData = ClipData.newRawUri("", uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            }
        } catch (_: Exception) { }
    }

    /** The screen's refresh rate now and the highest it supports, as "now,max" (for the frame rate readout). */
    @JavascriptInterface
    fun displayHz(): String = try {
        @Suppress("DEPRECATION")
        val d = activity.windowManager.defaultDisplay
        val max = d.supportedModes.maxOfOrNull { it.refreshRate } ?: d.refreshRate
        Math.round(d.refreshRate).toString() + "," + Math.round(max).toString()
    } catch (e: Exception) { "" }

    @JavascriptInterface
    fun version(): String = try {
        activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: ""
    } catch (e: Exception) { "" }

    // ---- rewarded ads (see Ads.kt) ----
    @JavascriptInterface
    fun adsAllowed(): Boolean = ads()?.allowed() == true

    @JavascriptInterface
    fun adReady(): Boolean = ads()?.ready() == true

    @JavascriptInterface
    fun showRewarded(id: Int) { ads()?.show(id) }

    @JavascriptInterface
    fun privacyOptionsRequired(): Boolean = ads()?.privacyOptionsRequired() == true

    @JavascriptInterface
    fun showPrivacyOptions() { ads()?.showPrivacyOptions() }

    // ---- Google sign-in, cloud save, leaderboards (see Cloud.kt) ----
    @JavascriptInterface
    fun cloudAvailable(): Boolean = cloud() != null

    @JavascriptInterface
    fun cloudUser(): String = try { cloud()?.user() ?: "" } catch (e: Exception) { "" }

    @JavascriptInterface
    fun cloudSignIn(id: Int) { cloud()?.signIn(id) }

    @JavascriptInterface
    fun cloudSignOut() { cloud()?.signOut() }

    @JavascriptInterface
    fun cloudSubmit(id: Int, board: String, score: Int, name: String) { cloud()?.submit(id, board, score, name) }

    @JavascriptInterface
    fun cloudTop(id: Int, board: String, lowFirst: Boolean, limit: Int) { cloud()?.top(id, board, lowFirst, limit) }

    @JavascriptInterface
    fun cloudPush(id: Int, save: String) { cloud()?.push(id, save) }

    @JavascriptInterface
    fun cloudPull(id: Int) { cloud()?.pull(id) }

    @JavascriptInterface
    fun cloudDelete(id: Int, boards: String) { cloud()?.deleteAccount(id, boards) }
}
