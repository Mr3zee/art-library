// Each module that generates code from `.proto` files or calls `registerService` or `withService`
// needs the kotlinx-rpc compiler plugin.
plugins {
    id("org.jetbrains.kotlinx.rpc.plugin")
}
