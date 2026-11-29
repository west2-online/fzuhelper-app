# Android 基础 JNI 防护

这个插件实现了基础的签名校验和反调试，用于合规性审查。

`plugin-entry.js` 在 Expo prebuild 时生成 CMake、Gradle 配置和 JNI，并在 `MainApplication.onCreate` 中加入 `System.loadLibrary`。应用 Java/Kotlin 层只负责加载库，实际校验逻辑全部在 native 完成。

## Native 执行流程

- `JNI_OnLoad` 时主动读取 Application、包名、当前签名证书及 `FLAG_DEBUGGABLE`，执行原生 SHA-256 和可信指纹匹配。所有当前 signer 都必须可信。
- 系统信息由 C++ 通过 JNI 调用 Android 框架接口获取。当前 Application 通过 `ActivityThread.currentApplication()` 获取。
- 启动时检查 Java 调试状态和 native `TracerPid`，随后由 native daemon 线程每两秒检查。后台进程若被系统冻结，恢复执行后继续检查。
- 校验失败由 native 清理待处理的 JNI 异常，记录错误码后调用 `_exit` 直接终止整个进程。
- Debug 在 native 编译阶段关闭检查。

## 混淆

关键包名、证书指纹、JNI 类名/方法名/描述符、procfs 路径和诊断字符串在编译期编码，运行时解码。这是字符串混淆，编码密钥也存在于二进制中。

启动校验和反调试流程使用编码状态及 `volatile` 的 `switch` 调度器做源码级控制流扁平化。目标关闭 LTO，保留分发结构；Release 关闭调试信息，隐藏内部符号，并通过链接导出表只保留 `JNI_OnLoad`。

native 日志标签为 `FzuGuard`：E1 为 Application 获取失败，E2 为包名不匹配，E3 为可调试 Release，E4 为证书不匹配，E5 为检测到调试器，E6 为 JNI/线程初始化异常。

## 构建

Release 构建时会自动从 keystore 中提取签名，正常设置好`KEYSTORE_PATH`、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`即可。
若需要使用其他签名，请在**Gradle 构建阶段**设置 `ANDROID_SIGNING_CERT_SHA256` 为最终分发证书的 SHA-256；多个可信证书用英文逗号分隔，支持冒号格式。此变量会覆盖自动提取结果。
Debug 构建不需要配置签名。

