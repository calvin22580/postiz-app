// Everything the Android app knows and does without a screen: talking to the
// server, saving once, the words, and what each screen shows. Plain Kotlin,
// so it is tested without a phone.
plugins {
    kotlin("jvm")
    kotlin("plugin.serialization")
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        allWarningsAsErrors.set(true)
    }
}
java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    api("com.squareup.okhttp3:okhttp:5.5.1")
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    api("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    testImplementation(kotlin("test"))
    testImplementation("com.squareup.okhttp3:mockwebserver3:5.5.1")
}

tasks.test {
    useJUnitPlatform()
    // the server's real answers, shared with the iPhone app
    val fixtures = listOf("../../fixtures", "../../../fixtures").map(::file).first { it.isDirectory }
    inputs.dir(fixtures)
    systemProperty("fixtures", fixtures.path)
    // KANOSENA_TRY=http://localhost:3000 also tries a real local server
    environment("KANOSENA_TRY", System.getenv("KANOSENA_TRY") ?: "")
    outputs.upToDateWhen { System.getenv("KANOSENA_TRY").isNullOrEmpty() }
}
