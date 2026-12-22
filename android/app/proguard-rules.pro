-keepclassmembers class com.uruj.liquidgravity.GameBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Credential Manager keeps its Play Services provider by reflection
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
