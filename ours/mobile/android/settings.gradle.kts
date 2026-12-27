pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
    plugins {
        id("com.android.application") version "9.5.3"
        kotlin("jvm") version "2.4.21"
        kotlin("plugin.serialization") version "2.4.21"
        kotlin("plugin.compose") version "2.4.21"
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "Kanosena"
include(":core", ":app")
