package com.uruj.liquidgravity

import android.app.Activity
import android.os.CancellationSignal
import android.util.Log
import android.webkit.WebView
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Google sign-in, cloud save and leaderboards through Firebase.
 * The game asks through the bridge; every answer goes back to JS as LG.cloud._done(id, json).
 *
 * Firestore layout (rules in firestore.rules at the repo root):
 *   users/{uid}                  { save: "<json>", at }
 *   boards/{board}/scores/{uid}  { name, score, at }   board = daily-N, weekly-N, endless or league-N
 */
class Cloud(private val activity: Activity, private val web: WebView) {
    private val auth by lazy { FirebaseAuth.getInstance() }
    private val db by lazy { FirebaseFirestore.getInstance() }
    private val creds by lazy { CredentialManager.create(activity) }
    private val pool = Executors.newSingleThreadExecutor()

    fun user(): String {
        val u = auth.currentUser ?: return ""
        return JSONObject().put("uid", u.uid).put("name", firstName(u.displayName)).toString()
    }

    fun signIn(id: Int) {
        val option = GetSignInWithGoogleOption.Builder(WEB_CLIENT_ID).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        activity.runOnUiThread {
            creds.getCredentialAsync(activity, request, CancellationSignal(), pool,
                object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                    override fun onResult(result: GetCredentialResponse) {
                        val c = result.credential
                        if (c is CustomCredential && c.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                            try {
                                val token = GoogleIdTokenCredential.createFrom(c.data).idToken
                                auth.signInWithCredential(GoogleAuthProvider.getCredential(token, null))
                                    .addOnSuccessListener { done(id, JSONObject().put("ok", true).put("user", JSONObject(user())).toString()) }
                                    .addOnFailureListener { e -> fail(id, "firebase", e) }
                            } catch (e: Exception) { fail(id, "token", e) }
                        } else done(id, err("unexpected"))
                    }
                    override fun onError(e: GetCredentialException) {
                        if (e is GetCredentialCancellationException) done(id, err("cancelled")) else fail(id, "credential", e)
                    }
                })
        }
    }

    fun signOut() {
        auth.signOut()
        try {
            creds.clearCredentialStateAsync(ClearCredentialStateRequest(), null, pool,
                object : CredentialManagerCallback<Void?, ClearCredentialException> {
                    override fun onResult(result: Void?) {}
                    override fun onError(e: ClearCredentialException) {}
                })
        } catch (_: Exception) { }
    }

    /** Puts the player's score on a board. The database itself refuses a score that isn't better. */
    fun submit(id: Int, board: String, score: Int, name: String) {
        val u = auth.currentUser
        if (u == null || !BOARD.matches(board)) { done(id, err("signed-out")); return }
        val doc = hashMapOf<String, Any>("name" to cleanName(name, u.displayName), "score" to score, "at" to FieldValue.serverTimestamp())
        db.collection("boards").document(board).collection("scores").document(u.uid).set(doc)
            .addOnSuccessListener { done(id, JSONObject().put("ok", true).toString()) }
            .addOnFailureListener { e ->
                // the database turns away a score that doesn't beat the one already there
                // (league points only ever go up, so a refusal there means the league rules aren't live yet)
                if (e is FirebaseFirestoreException && e.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) done(id, err(if (board.startsWith("league-")) "denied" else "not-better"))
                else fail(id, "submit", e)
            }
    }

    /** The top scores on a board, plus the player's own entry. */
    fun top(id: Int, board: String, lowFirst: Boolean, limit: Int) {
        if (auth.currentUser == null || !BOARD.matches(board)) { done(id, err("signed-out")); return }
        val me = auth.currentUser!!.uid
        val col = db.collection("boards").document(board).collection("scores")
        col.orderBy("score", if (lowFirst) Query.Direction.ASCENDING else Query.Direction.DESCENDING)
            .limit(limit.coerceIn(1, 100).toLong()).get()
            .addOnSuccessListener { snap ->
                val rows = JSONArray()
                snap.documents.forEach { d ->
                    rows.put(JSONObject().put("name", d.getString("name") ?: "Player").put("score", d.getLong("score") ?: 0).put("me", d.id == me))
                }
                col.document(me).get()
                    .addOnSuccessListener { mine ->
                        val out = JSONObject().put("ok", true).put("rows", rows)
                        if (mine.exists()) out.put("mine", mine.getLong("score") ?: 0)
                        done(id, out.toString())
                    }
                    .addOnFailureListener { done(id, JSONObject().put("ok", true).put("rows", rows).toString()) }
            }
            .addOnFailureListener { e -> fail(id, "top", e) }
    }

    fun push(id: Int, save: String) {
        val u = auth.currentUser
        if (u == null || save.length > 200_000) { done(id, err("signed-out")); return }
        db.collection("users").document(u.uid).set(hashMapOf("save" to save, "at" to FieldValue.serverTimestamp()), SetOptions.merge())
            .addOnSuccessListener { done(id, JSONObject().put("ok", true).toString()) }
            .addOnFailureListener { e -> fail(id, "push", e) }
    }

    fun pull(id: Int) {
        val u = auth.currentUser ?: run { done(id, err("signed-out")); return }
        db.collection("users").document(u.uid).get()
            .addOnSuccessListener { d -> done(id, JSONObject().put("ok", true).put("save", d.getString("save") ?: "").toString()) }
            .addOnFailureListener { e -> fail(id, "pull", e) }
    }

    private fun fail(id: Int, where: String, e: Exception) {
        Log.i(TAG, "$where: ${e.javaClass.simpleName} ${e.message}")
        done(id, err(if (e is FirebaseFirestoreException && e.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) "denied" else where))
    }

    /**
     * Deletes the player's scores on the boards named (comma separated), their cloud save, and then
     * their sign-in account itself. Google may ask for a fresh sign-in before an account can go: then
     * the answer is why = "relogin", and the game signs in again and calls this once more.
     */
    fun deleteAccount(id: Int, boards: String) {
        val u = auth.currentUser ?: run { done(id, err("signed-out")); return }
        val names = boards.split(",").map { it.trim() }.filter { BOARD.matches(it) }.distinct()
        val tasks = names.map { b -> db.collection("boards").document(b).collection("scores").document(u.uid).delete() } +
            db.collection("users").document(u.uid).delete()
        com.google.android.gms.tasks.Tasks.whenAllComplete(tasks).addOnCompleteListener { all ->
            val failed = (all.result ?: emptyList()).count { !it.isSuccessful }
            if (failed > 0) {
                val denied = (all.result ?: emptyList()).any { t -> !t.isSuccessful && (t.exception as? FirebaseFirestoreException)?.code == FirebaseFirestoreException.Code.PERMISSION_DENIED }
                done(id, JSONObject().put("ok", false).put("why", if (denied) "denied" else "data").put("failed", failed).toString()); return@addOnCompleteListener
            }
            u.delete()
                .addOnSuccessListener {
                    try { creds.clearCredentialStateAsync(ClearCredentialStateRequest(), null, pool, object : CredentialManagerCallback<Void?, ClearCredentialException> {
                        override fun onResult(result: Void?) {}
                        override fun onError(e: ClearCredentialException) {}
                    }) } catch (_: Exception) { }
                    done(id, JSONObject().put("ok", true).put("boards", names.size).toString())
                }
                .addOnFailureListener { e ->
                    Log.i(TAG, "delete: ${e.javaClass.simpleName} ${e.message}")
                    done(id, err(if (e is com.google.firebase.auth.FirebaseAuthRecentLoginRequiredException) "relogin" else "account"))
                }
        }
    }

    private fun err(why: String) = JSONObject().put("ok", false).put("why", why).toString()

    private fun done(id: Int, json: String) {
        val js = "window.LG && LG.cloud && LG.cloud._done($id, ${JSONObject.quote(json)})"
        web.post { web.evaluateJavascript(js, null) }
    }

    companion object {
        private const val TAG = "LiquidGravityCloud"
        // OAuth web client of the liquid-gravity Firebase project (public by design)
        private const val WEB_CLIENT_ID = "505500199013-vr4dfgoem1sefvap3l8o67v17vfihihn.apps.googleusercontent.com"
        private val BOARD = Regex("^(daily-[0-9]{1,6}|weekly-[0-9]{1,5}|endless|league-[0-9]{1,5})$")

        /** Only a first name goes on the boards. */
        fun firstName(full: String?): String = (full ?: "").trim().split(Regex("\\s+")).firstOrNull()?.take(20)?.ifBlank { null } ?: "Player"

        fun cleanName(asked: String, full: String?): String {
            val n = asked.replace(Regex("[^\\p{L}\\p{N} ._-]"), "").trim().take(20)
            return n.ifBlank { firstName(full) }
        }
    }
}
