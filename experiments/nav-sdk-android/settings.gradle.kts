pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven {
            url = uri("https://api.mapbox.com/downloads/v2/releases/maven")
            if (!providers.environmentVariable("MAPBOX_DOWNLOADS_TOKEN").orNull.isNullOrBlank()) {
                credentials {
                    username = "mapbox"
                    password = providers.environmentVariable("MAPBOX_DOWNLOADS_TOKEN").get()
                }
                authentication { create<BasicAuthentication>("basic") }
            }
        }
    }
}
rootProject.name = "BeVansNavigationLab"
include(":app")
