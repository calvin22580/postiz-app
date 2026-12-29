plugins {
    id("com.android.application")
    kotlin("plugin.compose")
    kotlin("plugin.serialization")
}

// The server a debug build talks to: a private copy on this computer, after
// adb reverse tcp:3000 tcp:3000 && adb reverse tcp:4200 tcp:4200
// Another port: ./gradlew :app:installDebug -Pkanosena.api=http://localhost:3103
// (Android 17 keeps apps away from 10.0.2.2 without a permission this app has no use for.)
fun setting(name: String, usual: String) = providers.gradleProperty("kanosena.$name").getOrElse(usual)

android {
    namespace = "com.kanosena.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.kanosena.app"
        minSdk = 28
        targetSdk = 37
        versionCode = 1
        versionName = "1.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "API", "\"https://app.kanosena.com/api\"")
        buildConfigField("String", "SITE", "\"https://app.kanosena.com\"")
        // Google's notifications, from the Firebase project (none of these is a
        // secret). Without them the app works and offers no notifications.
        for (name in listOf("project", "app", "key", "sender")) {
            buildConfigField("String", "PUSH_${name.uppercase()}", "\"${setting("push.$name", "")}\"")
        }
    }
    buildTypes {
        debug {
            buildConfigField("String", "API", "\"${setting("api", "http://localhost:3000")}\"")
            buildConfigField("String", "SITE", "\"${setting("site", "http://localhost:4200")}\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint {
        warningsAsErrors = false
        abortOnError = true
        // every word is in the core's Words.kt
        disable += "HardcodedText"
    }
}

dependencies {
    implementation(project(":core"))
    implementation(platform("androidx.compose:compose-bom:2026.09.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.media3:media3-exoplayer:1.11.2")
    implementation("androidx.media3:media3-ui:1.11.2")
    implementation("androidx.media3:media3-transformer:1.11.2")
    implementation("androidx.media3:media3-effect:1.11.2")
    implementation("com.google.firebase:firebase-messaging:26.0.3")
    implementation("io.coil-kt.coil3:coil-compose:3.6.3")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
    implementation("io.coil-kt.coil3:coil-video:3.6.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    // Google's accessibility checks, for AccessibilityWalk only
    androidTestImplementation(platform("androidx.compose:compose-bom:2026.09.00"))
    androidTestImplementation("androidx.compose.ui:ui-test-junit4-accessibility")
    // the one it brings along doesn't start on Android 16 and later
    androidTestImplementation("androidx.test.espresso:espresso-core:3.7.0")
}

// they bring newer versions along than the app has, and need neither
configurations.androidTestImplementation {
    exclude("androidx.fragment")
    exclude("com.google.errorprone")
}
