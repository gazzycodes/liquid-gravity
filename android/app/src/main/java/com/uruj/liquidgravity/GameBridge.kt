package com.uruj.liquidgravity

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.webkit.JavascriptInterface

/** Small bridge the game calls for haptics and sharing. */
class GameBridge(private val activity: Activity) {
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

    @JavascriptInterface
    fun isAndroid(): Boolean = true

    @JavascriptInterface
    fun version(): String = try {
        activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: ""
    } catch (e: Exception) { "" }
}
