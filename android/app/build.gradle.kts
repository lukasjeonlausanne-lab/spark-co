plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing comes from a keystore kept outside this repository. Set these in
// ~/.gradle/gradle.properties (or as -P options): sparkStoreFile, sparkStorePassword,
// sparkKeyAlias, sparkKeyPassword. Without them, only debug builds are possible.
val storeFilePath = (findProperty("sparkStoreFile") as String?)

android {
    namespace = "co.sparkand.spark"
    compileSdk = 36

    defaultConfig {
        applicationId = "co.sparkand.spark"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "1.2"
        // The one address the app trusts with phone messages and sign-in.
        buildConfigField("String", "SITE", "\"https://spark.sparkandco.workers.dev\"")
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        if (storeFilePath != null) {
            create("release") {
                storeFile = file(storeFilePath)
                storePassword = findProperty("sparkStorePassword") as String?
                keyAlias = findProperty("sparkKeyAlias") as String?
                keyPassword = findProperty("sparkKeyPassword") as String?
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (storeFilePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions { unitTests.isReturnDefaultValues = true }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.browser:browser:1.10.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
}
