# Android 基础 JNI 防护

这个插件实现了基础的签名校验和反调试，用于合规性审查。

`plugin-entry.js` 在 Expo prebuild 时复制 CMake、Gradle 配置和 JNI 源码，并在 `MainApplication.onCreate` 中加入 `System.loadLibrary`。Java/Kotlin 层只负责加载库，实际校验逻辑全部在 native 完成。

## Native 执行流程

- `JNI_OnLoad` 时读取 Application、包名、当前签名证书及 `FLAG_DEBUGGABLE`，执行证书校验。
- 系统信息由 C++ 通过 JNI 调用 Android 框架接口获取。
- 启动时检查 Java 调试状态和 native `TracerPid`，随后由 native daemon 线程每两秒检查。后台进程若被系统冻结，恢复执行后继续检查。
- Release 启动校验后通过 `prctl(PR_SET_DUMPABLE, 0L, 0L, 0L, 0L)` 禁止普通外部进程通过 ptrace 附加，再次检查 `TracerPid`，覆盖启动期间已附加的调试器。设置失败按 E6 终止。
- 校验失败由 native 清理待处理的 JNI 异常，记录错误码后调用 `_exit` 直接终止整个进程。
- Debug 在 native 编译阶段关闭检查。

## 混淆

关键包名、证书指纹、JNI 类名/方法名/描述符、procfs 路径和诊断字符串在编译期编码，运行时解码。

Debug 和 Release 均直接编译 native 源码。目标关闭 LTO，保留运行时字符串解码；Release 关闭调试信息，隐藏内部符号，并通过链接导出表只保留 `JNI_OnLoad`。

native 日志标签为 `FzuGuard`：E1 为 Application 获取失败，E2 为包名不匹配，E3 为可调试 Release，E4 为证书不匹配，E5 为检测到调试器，E6 为 JNI/线程或进程附加防护初始化异常。


## 构建

Release 构建时会自动从 keystore 中提取签名，正常设置好`KEYSTORE_PATH`、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`即可。
若需要使用其他签名，请在**Gradle 构建阶段**设置 `ANDROID_SIGNING_CERT_SHA256` 为最终分发证书的 SHA-256；多个可信证书用英文逗号分隔，支持冒号格式。此变量会覆盖自动提取结果。
Debug 构建不需要配置签名。

CMake 配置时会在对应构建目录生成 `compile_commands.json`，供 clangd 等工具读取编译参数

通过 Gradle 构建时，CMake 会自动将完整 JNI 编译数据库复制到固定目录 `android/app/build/compile-commands/<CMAKE_BUILD_TYPE>/<ABI>/compile_commands.json`。Android Release 对应 `RelWithDebInfo`，Debug 对应 `Debug`

仓库根目录的 `clice.toml` 已指向上述固定目录，默认选择 ARM64 Release，可以在 clice 中切换到 Debug。修改插件后先运行 Expo prebuild 同步，再构建对应变体生成数据库。
