plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Numéro de compilation GitHub : chaque nouvelle version a un numéro plus grand, ce qui permet la mise à jour.
val buildNumber = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 0

android {
    namespace = "fr.kuuro.opeldash"
    compileSdk = 35

    defaultConfig {
        applicationId = "fr.kuuro.opeldash"
        minSdk = 29
        targetSdk = 35
        versionCode = 100 + buildNumber
        versionName = "0.9.$buildNumber"
        // Clé de l'appli Spotify (developer.spotify.com), aussi modifiable dans le panneau Musique
        buildConfigField("String", "SPOTIFY_CLIENT_ID", "\"\"")
        // Processeur de la Redmi Pad 2 Pro (et de presque toutes les tablettes récentes) : APK bien plus léger.
        ndk {
            abiFilters += "arm64-v8a"
        }
    }

    // Clé de signature fixe : obligatoire pour qu'une nouvelle version s'installe par-dessus l'ancienne.
    signingConfigs {
        create("opeldash") {
            storeFile = file("opeldash.keystore")
            storePassword = "opeldash"
            keyAlias = "opeldash"
            keyPassword = "opeldash"
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("opeldash")
        }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("opeldash")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")
    // Carte en direct (open source, tuiles vectorielles)
    implementation("org.maplibre.gl:android-sdk:11.5.2")
}
