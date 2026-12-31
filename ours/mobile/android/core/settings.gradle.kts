// Lets the core be built and tested by itself, on any computer with Java 17
// or later and without Android's tools: gradle -p ours/mobile/android/core test
// (as part of the app this file isn't read).
pluginManagement {
    repositories { gradlePluginPortal(); mavenCentral() }
    plugins {
        kotlin("jvm") version "2.4.21"
        kotlin("plugin.serialization") version "2.4.21"
    }
}
dependencyResolutionManagement { repositories { mavenCentral() } }
rootProject.name = "core"
