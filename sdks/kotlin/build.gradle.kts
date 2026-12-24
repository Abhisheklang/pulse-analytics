plugins {
    kotlin("jvm") version "1.9.24"
    `maven-publish`
}

group = "com.pulselytics"
version = "1.2.4"

repositories {
    mavenCentral()
}

dependencies {
    testImplementation(kotlin("test"))
}

kotlin {
    jvmToolchain(17)
}
