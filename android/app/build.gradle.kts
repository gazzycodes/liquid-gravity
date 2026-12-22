plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

val buildNumber = (System.getenv("BUILD_NUMBER") ?: "1").toInt()

android {
    namespace = "com.uruj.liquidgravity"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.uruj.liquidgravity"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = "0.1.$buildNumber"
        // Google's own test ads everywhere except the Play build
        manifestPlaceholders["admobAppId"] = "ca-app-pub-3940256099942544~3347511713"
        buildConfigField("String", "REWARDED_ID", "\"ca-app-pub-3940256099942544/5224354917\"")
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        // Sideload key, kept in the repo so every build installs over the last one.
        // A separate private upload key is used for Google Play.
        create("sideload") {
            storeFile = rootProject.file("keys/sideload.jks")
            storePassword = "liquidgravity"
            keyAlias = "sideload"
            keyPassword = "liquidgravity"
        }
        // Private Play upload key: only in CI, from the repo's Actions secrets
        val up = System.getenv("UPLOAD_KEYSTORE")
        if (up != null && file(up).exists()) {
            create("upload") {
                storeFile = file(up)
                storePassword = System.getenv("UPLOAD_STORE_PASSWORD")
                keyAlias = System.getenv("UPLOAD_KEY_ALIAS")?.takeIf { it.isNotBlank() } ?: "upload"
                // an unset Actions secret arrives as an empty string, so a blank key password means "same as the store password"
                keyPassword = System.getenv("UPLOAD_KEY_PASSWORD")?.takeIf { it.isNotEmpty() } ?: System.getenv("UPLOAD_STORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("sideload")
        }
        debug {
            signingConfig = signingConfigs.getByName("sideload")
        }
        // Play Store bundle: same as release, signed with the private upload key
        create("play") {
            initWith(getByName("release"))
            matchingFallbacks += listOf("release")
            signingConfig = signingConfigs.findByName("upload") ?: signingConfigs.getByName("sideload")
            // real AdMob ids: only in the Play bundle
            manifestPlaceholders["admobAppId"] = "ca-app-pub-2210063145778685~1261591567"
            buildConfigField("String", "REWARDED_ID", "\"ca-app-pub-2210063145778685/4518310290\"")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("webassets"))
}

val copyWeb by tasks.registering(Copy::class) {
    from(rootProject.file("../web"))
    into(layout.buildDirectory.dir("webassets/www"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("com.google.android.gms:play-services-ads:24.4.0")
    implementation("com.google.android.ump:user-messaging-platform:3.2.0")
    // Google sign-in, cloud save and leaderboards
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("com.google.firebase:firebase-firestore")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
}
