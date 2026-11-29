# Android 基础 JNI 防护

这个插件实现了基础的签名校验和反调试，用于合规性审查。

`plugin-entry.js` 在 Expo prebuild 时生成 Kotlin 入口、CMake、Gradle 配置和 JNI。`MainApplication.onCreate` 在 React Native 初始化前启用检查，Debug 构建跳过整个入口。

## 构建

Release 构建时会自动从 keystore 中提取签名，正常设置好`KEYSTORE_PATH`、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`即可。
若需要使用其他签名，请在**Gradle 构建阶段**设置 `ANDROID_SIGNING_CERT_SHA256` 为最终分发证书的 SHA-256；多个可信证书用英文逗号分隔，支持冒号格式。此变量会覆盖自动提取结果。
Debug 构建不需要配置签名。

