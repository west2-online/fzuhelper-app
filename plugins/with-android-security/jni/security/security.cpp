#include <jni.h>
#include <pthread.h>
#include <unistd.h>

#include <cerrno>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <vector>

#ifdef __ANDROID__
#include <android/log.h>
#endif

#include "security_config.h"
#include "obfuscation.h"
#include "sha256.h"

#if FZU_SECURITY_ENFORCE
namespace {
enum class Failure : unsigned { Context = 1, Package = 2, Debuggable = 3, Signature = 4, Debugger = 5, Runtime = 6 };

[[noreturn]] void reject(JNIEnv* env, Failure failure) {
    if (env != nullptr && env->ExceptionCheck()) env->ExceptionClear();
#ifdef __ANDROID__
    __android_log_print(ANDROID_LOG_ERROR, FZU_TEXT("FzuGuard").get(),
                        FZU_TEXT("Native security violation E%u").get(), static_cast<unsigned>(failure));
#else
    std::fprintf(stderr, FZU_TEXT("Native security violation E%u\n").get(), static_cast<unsigned>(failure));
#endif
    // No Java exception or boolean result that managed callers could catch.
    _exit(160 + static_cast<int>(failure));
}

void requireRuntime(JNIEnv* env, bool valid) {
    if (!valid || env->ExceptionCheck()) reject(env, Failure::Runtime);
}

struct DebugApi {
    JavaVM* vm = nullptr;
    jclass type = nullptr;
    jmethodID connected = nullptr;
    jmethodID waiting = nullptr;
} debugApi;

bool nativeTracer() {
    FILE* file = std::fopen(FZU_TEXT("/proc/self/status").get(), "r");
    // A procfs access restriction by itself is not evidence of a debugger.
    if (file == nullptr) return false;
    char line[256];
    bool detected = false;
    while (std::fgets(line, sizeof(line), file) != nullptr) {
        int tracer = 0;
        if (std::sscanf(line, FZU_TEXT("TracerPid: %d").get(), &tracer) == 1) {
            detected = tracer != 0;
            break;
        }
    }
    std::fclose(file);
    return detected;
}

__attribute__((noinline)) void enforceDebugger(JNIEnv* env) {
    // volatile 抑制编译器优化，确保运行时解密跳转目标
    volatile std::uint32_t state = 0x692d5bu ^ kFlowKey;
    // 控制流平坦化，state 为跳转目标异或一个构建时计算得出的key
    // 实际跳转时再异或一遍得到实际跳转目标
    for (;;) {
        switch (state ^ kFlowKey) {
            case 0x692d5bu: {
                const bool attached = env->CallStaticBooleanMethod(debugApi.type, debugApi.connected);
                requireRuntime(env, true);
                state = (attached ? 0x8ab91cu : 0x724e31u) ^ kFlowKey;
                break;
            }
            case 0x724e31u: {
                const bool waiting = env->CallStaticBooleanMethod(debugApi.type, debugApi.waiting);
                requireRuntime(env, true);
                state = (waiting ? 0x8ab91cu : 0xc63f49u) ^ kFlowKey;
                break;
            }
            case 0xc63f49u:
                state = (nativeTracer() ? 0x8ab91cu : 0x167b84u) ^ kFlowKey;
                break;
            case 0x167b84u:
                return;
            case 0x8ab91cu:
                reject(env, Failure::Debugger);
            default:
                reject(env, Failure::Runtime);
        }
    }
}

unsigned hex(char value) {
    if (value >= '0' && value <= '9') return static_cast<unsigned>(value - '0');
    if (value >= 'a' && value <= 'f') return static_cast<unsigned>(value - 'a' + 10);
    return 256;
}

bool trustedCertificate(JNIEnv* env, jobject signature) {
    if (signature == nullptr) return false;
    jclass type = env->GetObjectClass(signature);
    requireRuntime(env, type != nullptr);
    auto encode = env->GetMethodID(type, FZU_TEXT("toByteArray").get(), FZU_TEXT("()[B").get());
    requireRuntime(env, encode != nullptr);
    auto bytes = static_cast<jbyteArray>(env->CallObjectMethod(signature, encode));
    requireRuntime(env, bytes != nullptr);
    const auto size = env->GetArrayLength(bytes);
    if (size <= 0) return false;
    std::vector<std::uint8_t> certificate(static_cast<std::size_t>(size));
    env->GetByteArrayRegion(bytes, 0, size, reinterpret_cast<jbyte*>(certificate.data()));
    requireRuntime(env, true);
    const auto digest = fzu::sha256(certificate);
    auto pins = FZU_TEXT(kTrustedCertificates);
    const auto length = std::strlen(pins.get());
    bool trusted = false;
    for (std::size_t offset = 0; offset + 64 <= length; offset += 65) {
        unsigned mismatch = 0;
        for (std::size_t i = 0; i < digest.size(); ++i) {
            const unsigned high = hex(pins.bytes[offset + i * 2]);
            const unsigned low = hex(pins.bytes[offset + i * 2 + 1]);
            mismatch |= (high | low) >> 8;
            mismatch |= digest[i] ^ ((high << 4) | low);
        }
        trusted |= mismatch == 0;
    }
    return trusted;
}

void enforceSignatures(JNIEnv* env, jobject info, jclass infoType, int sdk) {
    jobjectArray signatures = nullptr;
    if (sdk >= 28) {
        auto field = env->GetFieldID(infoType, FZU_TEXT("signingInfo").get(),
                                     FZU_TEXT("Landroid/content/pm/SigningInfo;").get());
        requireRuntime(env, field != nullptr);
        jobject signing = env->GetObjectField(info, field);
        requireRuntime(env, signing != nullptr);
        jclass type = env->GetObjectClass(signing);
        requireRuntime(env, type != nullptr);
        auto signers = env->GetMethodID(type, FZU_TEXT("getApkContentsSigners").get(),
                                        FZU_TEXT("()[Landroid/content/pm/Signature;").get());
        requireRuntime(env, signers != nullptr);
        signatures = static_cast<jobjectArray>(env->CallObjectMethod(signing, signers));
    } else {
        auto field = env->GetFieldID(infoType, FZU_TEXT("signatures").get(),
                                     FZU_TEXT("[Landroid/content/pm/Signature;").get());
        requireRuntime(env, field != nullptr);
        signatures = static_cast<jobjectArray>(env->GetObjectField(info, field));
    }
    requireRuntime(env, signatures != nullptr);
    const auto count = env->GetArrayLength(signatures);
    if (count == 0) reject(env, Failure::Signature);
    for (jsize i = 0; i < count; ++i) {
        requireRuntime(env, env->PushLocalFrame(16) == JNI_OK);
        jobject signature = env->GetObjectArrayElement(signatures, i);
        requireRuntime(env, true);
        if (!trustedCertificate(env, signature)) reject(env, Failure::Signature);
        env->PopLocalFrame(nullptr);
    }
}

__attribute__((noinline)) void enforceStartup(JNIEnv* env) {
    // volatile 抑制编译器优化，确保运行时解密跳转目标
    volatile std::uint32_t state = 0xe319a7u ^ kFlowKey;
    jobject application = nullptr, manager = nullptr, info = nullptr;
    jstring name = nullptr;
    jclass infoType = nullptr;
    int sdk = 0;
    // 控制流平坦化，state 为跳转目标异或一个构建时计算得出的key
    // 实际跳转时再异或一遍得到实际跳转目标
    for (;;) {
        switch (state ^ kFlowKey) {
            case 0xe319a7u: {
                jclass type = env->FindClass(FZU_TEXT("android/app/ActivityThread").get());
                requireRuntime(env, type != nullptr);
                auto current = env->GetStaticMethodID(type, FZU_TEXT("currentApplication").get(),
                                                       FZU_TEXT("()Landroid/app/Application;").get());
                requireRuntime(env, current != nullptr);
                application = env->CallStaticObjectMethod(type, current);
                if (env->ExceptionCheck() || application == nullptr) reject(env, Failure::Context);
                state = 0x45ea2du ^ kFlowKey;
                break;
            }
            case 0x45ea2du: {
                jclass type = env->FindClass(FZU_TEXT("android/content/Context").get());
                requireRuntime(env, type != nullptr);
                auto packageName = env->GetMethodID(type, FZU_TEXT("getPackageName").get(),
                                                     FZU_TEXT("()Ljava/lang/String;").get());
                requireRuntime(env, packageName != nullptr);
                name = static_cast<jstring>(env->CallObjectMethod(application, packageName));
                requireRuntime(env, name != nullptr);
                const char* actual = env->GetStringUTFChars(name, nullptr);
                requireRuntime(env, actual != nullptr);
                const bool matches = std::strcmp(actual, FZU_TEXT(kPackageName).get()) == 0;
                env->ReleaseStringUTFChars(name, actual);
                if (!matches) reject(env, Failure::Package);
                auto packageManager = env->GetMethodID(type, FZU_TEXT("getPackageManager").get(),
                                                        FZU_TEXT("()Landroid/content/pm/PackageManager;").get());
                requireRuntime(env, packageManager != nullptr);
                manager = env->CallObjectMethod(application, packageManager);
                requireRuntime(env, manager != nullptr);
                state = 0xa864c1u ^ kFlowKey;
                break;
            }
            case 0xa864c1u: {
                jclass version = env->FindClass(FZU_TEXT("android/os/Build$VERSION").get());
                requireRuntime(env, version != nullptr);
                auto level = env->GetStaticFieldID(version, FZU_TEXT("SDK_INT").get(), FZU_TEXT("I").get());
                requireRuntime(env, level != nullptr);
                sdk = env->GetStaticIntField(version, level);
                requireRuntime(env, true);
                jclass type = env->FindClass(FZU_TEXT("android/content/pm/PackageManager").get());
                requireRuntime(env, type != nullptr);
                auto getInfo = env->GetMethodID(type, FZU_TEXT("getPackageInfo").get(),
                                                 FZU_TEXT("(Ljava/lang/String;I)Landroid/content/pm/PackageInfo;").get());
                requireRuntime(env, getInfo != nullptr);
                info = env->CallObjectMethod(manager, getInfo, name, sdk >= 28 ? 0x08000000 : 0x40);
                requireRuntime(env, info != nullptr);
                infoType = env->GetObjectClass(info);
                requireRuntime(env, infoType != nullptr);
                state = 0x741debu ^ kFlowKey;
                break;
            }
            case 0x741debu: {
                auto field = env->GetFieldID(infoType, FZU_TEXT("applicationInfo").get(),
                                              FZU_TEXT("Landroid/content/pm/ApplicationInfo;").get());
                requireRuntime(env, field != nullptr);
                jobject appInfo = env->GetObjectField(info, field);
                requireRuntime(env, appInfo != nullptr);
                jclass type = env->GetObjectClass(appInfo);
                requireRuntime(env, type != nullptr);
                auto flags = env->GetFieldID(type, FZU_TEXT("flags").get(), FZU_TEXT("I").get());
                requireRuntime(env, flags != nullptr);
                const auto value = env->GetIntField(appInfo, flags);
                requireRuntime(env, true);
                // 检查 FLAG_DEBUGGABLE
                if ((value & 2) != 0) reject(env, Failure::Debuggable);
                state = 0x59dc27u ^ kFlowKey;
                break;
            }
            case 0x59dc27u:
                enforceSignatures(env, info, infoType, sdk);
                state = 0x2be43fu ^ kFlowKey;
                break;
            case 0x2be43fu:
                enforceDebugger(env);
                state = 0xd489a6u ^ kFlowKey;
                break;
            case 0xd489a6u:
                return;
            default:
                reject(env, Failure::Runtime);
        }
    }
}

void* watch(void*) {
    JNIEnv* env = nullptr;
#ifdef __ANDROID__
    const auto attached = debugApi.vm->AttachCurrentThreadAsDaemon(&env, nullptr);
#else
    const auto attached = debugApi.vm->AttachCurrentThreadAsDaemon(reinterpret_cast<void**>(&env), nullptr);
#endif
    if (attached != JNI_OK) {
        reject(nullptr, Failure::Runtime);
    }
    for (;;) {
        timespec remaining{2, 0};
        while (nanosleep(&remaining, &remaining) != 0 && errno == EINTR) {}
        enforceDebugger(env);
    }
}
}  // namespace
#endif

extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
#if FZU_SECURITY_ENFORCE
    JNIEnv* env = nullptr;
    if (vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) reject(nullptr, Failure::Runtime);
    requireRuntime(env, env->PushLocalFrame(64) == JNI_OK);
    jclass type = env->FindClass(FZU_TEXT("android/os/Debug").get());
    requireRuntime(env, type != nullptr);
    debugApi.type = static_cast<jclass>(env->NewGlobalRef(type));
    requireRuntime(env, debugApi.type != nullptr);
    debugApi.connected = env->GetStaticMethodID(type, FZU_TEXT("isDebuggerConnected").get(), FZU_TEXT("()Z").get());
    requireRuntime(env, debugApi.connected != nullptr);
    debugApi.waiting = env->GetStaticMethodID(type, FZU_TEXT("waitingForDebugger").get(), FZU_TEXT("()Z").get());
    requireRuntime(env, debugApi.waiting != nullptr);
    debugApi.vm = vm;
    enforceStartup(env);
    env->PopLocalFrame(nullptr);
    pthread_t thread;
    if (pthread_create(&thread, nullptr, watch, nullptr) != 0) reject(env, Failure::Runtime);
    if (pthread_detach(thread) != 0) reject(env, Failure::Runtime);
#else
    (void)vm;
#endif
    return JNI_VERSION_1_6;
}
