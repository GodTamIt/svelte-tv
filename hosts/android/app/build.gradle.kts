// SPDX-License-Identifier: BSD-2-Clause

plugins {
    id("com.android.application") version "8.9.3"
}

android {
    namespace = "dev.sveltetv.gallery"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.sveltetv.gallery"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/gallery-assets"))
}

val gallery = rootProject.file("../../dist/android")
val copyGallery by tasks.registering(Sync::class) {
    from(gallery)
    into(layout.buildDirectory.dir("generated/gallery-assets"))
}

tasks.named("preBuild") {
    dependsOn(copyGallery)
    doFirst {
        check(gallery.resolve("index.html").isFile) {
            "From the repository root, run npm run build -- --mode android first"
        }
    }
}
