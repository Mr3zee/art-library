plugins {
    id("artlibrary.kotlin-jvm")
    id("artlibrary.grpc")
    application
}

dependencies {
    implementation(project(":services:common"))
}

// The passwords of the development database in `deploy/compose.yaml`. The services have no default password.
tasks.named<JavaExec>("run") {
    for (service in listOf("catalog", "library")) {
        val variable = "${service.uppercase()}_DB_PASSWORD"
        environment(variable, providers.environmentVariable(variable).getOrElse(service))
    }
}
