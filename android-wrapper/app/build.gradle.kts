plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.skorzeka.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.skorzeka.app"
        minSdk = 23
        targetSdk = 34
        versionCode = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    signingConfigs {
        create("stableDebug") {
            storeFile = file("../signing/skorzeka-debug.keystore")
            storePassword = "skorzeka-debug-only"
            keyAlias = "skorzeka-debug"
            keyPassword = "skorzeka-debug-only"
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("stableDebug")
        }
        release {
            // Store publishing must use a separate private production signing key.
            isMinifyEnabled = false
        }
    }
}
