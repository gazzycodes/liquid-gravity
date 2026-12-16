package com.uruj.liquidgravity

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Rewarded ads. Debug and sideload builds use Google's test ad unit; only the Play build
 * carries the real one (see BuildConfig.REWARDED_ID, set per build type in build.gradle.kts).
 * The game asks through the bridge; the answer goes back to JS as LG.ads._done(id, granted).
 */
class Ads(private val activity: Activity, private val web: WebView) {
    private val main = Handler(Looper.getMainLooper())
    private val started = AtomicBoolean(false)
    private var consent: ConsentInformation? = null
    @Volatile private var ad: RewardedAd? = null
    private var loading = false
    @Volatile private var showing = false
    private var failures = 0

    fun start() {
        val ci = UserMessagingPlatform.getConsentInformation(activity)
        consent = ci
        val params = ConsentRequestParameters.Builder().build()
        ci.requestConsentInfoUpdate(activity, params, {
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { err ->
                if (err != null) Log.i(TAG, "consent form: ${err.message}")
                if (ci.canRequestAds()) initAds()
            }
        }, { err ->
            Log.i(TAG, "consent update: ${err.message}")
            if (ci.canRequestAds()) initAds()
        })
        // a consent answer saved from an earlier launch lets ads start at once
        if (ci.canRequestAds()) initAds()
    }

    private fun initAds() {
        if (!started.compareAndSet(false, true)) return
        Thread {
            MobileAds.initialize(activity) { main.post { load() } }
        }.start()
    }

    private fun load() {
        if (!started.get() || ad != null || loading) return
        loading = true
        RewardedAd.load(activity, BuildConfig.REWARDED_ID, AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(a: RewardedAd) { ad = a; loading = false; failures = 0 }
                override fun onAdFailedToLoad(e: LoadAdError) {
                    loading = false; ad = null; failures++
                    Log.i(TAG, "rewarded load failed: ${e.code} ${e.message}")
                    // back off: 15 s, 30 s, 60 s ... up to 5 minutes
                    val wait = (15_000L shl (failures - 1).coerceAtMost(4)).coerceAtMost(300_000L)
                    main.postDelayed({ load() }, wait)
                }
            })
    }

    /** True when an ad is loaded and can be shown right now. */
    fun ready(): Boolean = ad != null && !showing

    /** True when consent allows ads at all (false: the game gives the reward for free). */
    fun allowed(): Boolean = consent?.canRequestAds() == true

    fun privacyOptionsRequired(): Boolean =
        consent?.privacyOptionsRequirementStatus == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED

    fun showPrivacyOptions() {
        main.post {
            UserMessagingPlatform.showPrivacyOptionsForm(activity) { err ->
                if (err != null) Log.i(TAG, "privacy options: ${err.message}")
            }
        }
    }

    fun show(id: Int) {
        main.post {
            val a = ad
            if (a == null || showing) { done(id, "none"); load(); return@post }
            ad = null
            showing = true
            var earned = false
            a.fullScreenContentCallback = object : FullScreenContentCallback() {
                override fun onAdDismissedFullScreenContent() {
                    showing = false; done(id, if (earned) "yes" else "no"); load()
                }
                override fun onAdFailedToShowFullScreenContent(e: AdError) {
                    showing = false; Log.i(TAG, "rewarded show failed: ${e.message}"); done(id, "none"); load()
                }
            }
            a.show(activity) { earned = true }
        }
    }

    private fun done(id: Int, result: String) {
        web.evaluateJavascript("window.LG && LG.ads && LG.ads._done && LG.ads._done($id, '$result')", null)
    }

    companion object { private const val TAG = "LiquidGravityAds" }
}
