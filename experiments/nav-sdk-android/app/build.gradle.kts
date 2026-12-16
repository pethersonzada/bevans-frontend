plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.bevans.navpoc"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.bevans.navpoc"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1-lab"
        resValue("string", "mapbox_access_token", providers.environmentVariable("MAPBOX_PUBLIC_TEST_TOKEN").orElse("").get())
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    implementation("com.mapbox.navigationcore:android-ndk27:3.23.1")
    implementation("androidx.activity:activity:1.10.1")
}
