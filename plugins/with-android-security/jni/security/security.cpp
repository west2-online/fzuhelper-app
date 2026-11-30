#include <jni.h>
#include <pthread.h>
#include <unistd.h>

#if defined(__linux__)
#include <sys/prctl.h>
#endif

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
    // 直接终止进程，不抛出可被 Java 层捕获的异常
    _exit(160 + static_cast<int>(failure));
}

void requireRuntime(JNIEnv* env, bool valid = true) {
    if (!valid || env->ExceptionCheck()) reject(env, Failure::Runtime);
}

// 获取 JNI 引用或 ID 时，结果必须非空且不能存在待处理的异常。
template <typename T>
T* requireValue(JNIEnv* env, T* value, Failure failure = Failure::Runtime) {
    if (value == nullptr || env->ExceptionCheck()) reject(env, failure);
    return value;
}

struct DebugApi {
    JavaVM* vm = nullptr;
    jclass type = nullptr;
    jmethodID connected = nullptr;
    jmethodID waiting = nullptr;
} debugApi;

bool nativeTracer() {
    FILE* file = std::fopen(FZU_TEXT("/proc/self/status").get(), "r");
    // 仅凭 procfs 访问受限不能判断存在调试器。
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

void enforceDebugger(JNIEnv* env) {
    const bool attached = env->CallStaticBooleanMethod(debugApi.type, debugApi.connected);
    requireRuntime(env);
    if (attached) reject(env, Failure::Debugger);
    const bool waiting = env->CallStaticBooleanMethod(debugApi.type, debugApi.waiting);
    requireRuntime(env);
    if (waiting) reject(env, Failure::Debugger);
    if (nativeTracer()) reject(env, Failure::Debugger);
}

void restrictProcessAttach(JNIEnv* env) {
#if defined(__linux__)
    // PTRACE_ATTACH 需要目标线程 ID，使用 PID 0 无法占用自身的跟踪位置。
    // 禁用进程转储可阻止无特权的 ptrace 附加，无需引入跟踪进程，
    // 因而不会与 TracerPid 的定时检查冲突。
    if (prctl(PR_SET_DUMPABLE, 0L, 0L, 0L, 0L) != 0 ||
        prctl(PR_GET_DUMPABLE, 0L, 0L, 0L, 0L) != 0) {
        reject(env, Failure::Runtime);
    }
    // 禁用进程转储不会断开启动期间已附加的跟踪进程，因此需要再次检查。
    if (nativeTracer()) reject(env, Failure::Debugger);
#else
    (void)env;
#endif
}

unsigned hex(char value) {
    if (value >= '0' && value <= '9') return static_cast<unsigned>(value - '0');
    if (value >= 'a' && value <= 'f') return static_cast<unsigned>(value - 'a' + 10);
    return 256;
}

bool trustedCertificate(JNIEnv* env, jobject signature) {
    if (signature == nullptr) return false;
    jclass type = requireValue(env, env->GetObjectClass(signature));
    auto encode = requireValue(env, env->GetMethodID(type, FZU_TEXT("toByteArray").get(), FZU_TEXT("()[B").get()));
    auto bytes = requireValue(env, static_cast<jbyteArray>(env->CallObjectMethod(signature, encode)));
    const auto size = env->GetArrayLength(bytes);
    if (size <= 0) return false;
    std::vector<std::uint8_t> certificate(static_cast<std::size_t>(size));
    env->GetByteArrayRegion(bytes, 0, size, reinterpret_cast<jbyte*>(certificate.data()));
    requireRuntime(env);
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
        auto field = requireValue(env, env->GetFieldID(infoType, FZU_TEXT("signingInfo").get(),
            FZU_TEXT("Landroid/content/pm/SigningInfo;").get()));
        jobject signing = requireValue(env, env->GetObjectField(info, field));
        jclass type = requireValue(env, env->GetObjectClass(signing));
        auto signers = requireValue(env, env->GetMethodID(type, FZU_TEXT("getApkContentsSigners").get(),
            FZU_TEXT("()[Landroid/content/pm/Signature;").get()));
        signatures = static_cast<jobjectArray>(env->CallObjectMethod(signing, signers));
    } else {
        auto field = requireValue(env, env->GetFieldID(infoType, FZU_TEXT("signatures").get(),
            FZU_TEXT("[Landroid/content/pm/Signature;").get()));
        signatures = static_cast<jobjectArray>(env->GetObjectField(info, field));
    }
    requireRuntime(env, signatures != nullptr);
    const auto count = env->GetArrayLength(signatures);
    if (count == 0) reject(env, Failure::Signature);
    for (jsize i = 0; i < count; ++i) {
        requireRuntime(env, env->PushLocalFrame(16) == JNI_OK);
        jobject signature = env->GetObjectArrayElement(signatures, i);
        requireRuntime(env);
        if (!trustedCertificate(env, signature)) reject(env, Failure::Signature);
        env->PopLocalFrame(nullptr);
    }
}

jobject currentApplication(JNIEnv* env) {
    const auto activityThread = requireValue(env, env->FindClass(FZU_TEXT("android/app/ActivityThread").get()));
    const auto current = requireValue(env, env->GetStaticMethodID(activityThread,
        FZU_TEXT("currentApplication").get(), FZU_TEXT("()Landroid/app/Application;").get()));
    return requireValue(env, env->CallStaticObjectMethod(activityThread, current), Failure::Context);
}

jstring requirePackageName(JNIEnv* env, jobject application, jclass context) {
    const auto getPackageName = requireValue(env, env->GetMethodID(context,
        FZU_TEXT("getPackageName").get(), FZU_TEXT("()Ljava/lang/String;").get()));
    const auto name = requireValue(env, static_cast<jstring>(env->CallObjectMethod(application, getPackageName)));
    const auto actual = requireValue(env, env->GetStringUTFChars(name, nullptr));
    const bool matches = std::strcmp(actual, FZU_TEXT(kPackageName).get()) == 0;
    env->ReleaseStringUTFChars(name, actual);
    if (!matches) reject(env, Failure::Package);
    return name;
}

struct PackageInfo {
    jobject info;
    jclass type;
    jint sdk;
};

PackageInfo readPackageInfo(JNIEnv* env, jobject application, jclass context, jstring name) {
    const auto getPackageManager = requireValue(env, env->GetMethodID(context,
        FZU_TEXT("getPackageManager").get(), FZU_TEXT("()Landroid/content/pm/PackageManager;").get()));
    const auto manager = requireValue(env, env->CallObjectMethod(application, getPackageManager));

    const auto version = requireValue(env, env->FindClass(FZU_TEXT("android/os/Build$VERSION").get()));
    const auto sdkField = requireValue(env, env->GetStaticFieldID(version, FZU_TEXT("SDK_INT").get(), FZU_TEXT("I").get()));
    const auto sdk = env->GetStaticIntField(version, sdkField);
    requireRuntime(env);
    const auto managerType = requireValue(env, env->FindClass(FZU_TEXT("android/content/pm/PackageManager").get()));
    const auto getPackageInfo = requireValue(env, env->GetMethodID(managerType,
        FZU_TEXT("getPackageInfo").get(), FZU_TEXT("(Ljava/lang/String;I)Landroid/content/pm/PackageInfo;").get()));
    const auto info = requireValue(env, env->CallObjectMethod(manager, getPackageInfo, name, sdk >= 28 ? 0x08000000 : 0x40));
    const auto infoType = requireValue(env, env->GetObjectClass(info));
    return {info, infoType, sdk};
}

void enforceNotDebuggable(JNIEnv* env, const PackageInfo& package) {
    const auto applicationInfo = requireValue(env, env->GetFieldID(package.type,
        FZU_TEXT("applicationInfo").get(), FZU_TEXT("Landroid/content/pm/ApplicationInfo;").get()));
    const auto appInfo = requireValue(env, env->GetObjectField(package.info, applicationInfo));
    const auto appInfoType = requireValue(env, env->GetObjectClass(appInfo));
    const auto flagsField = requireValue(env, env->GetFieldID(appInfoType, FZU_TEXT("flags").get(), FZU_TEXT("I").get()));
    const auto flags = env->GetIntField(appInfo, flagsField);
    requireRuntime(env);
    if ((flags & 2) != 0) reject(env, Failure::Debuggable);  // 检查 FLAG_DEBUGGABLE 标志
}

void enforceStartup(JNIEnv* env) {
    const auto application = currentApplication(env);
    const auto context = requireValue(env, env->FindClass(FZU_TEXT("android/content/Context").get()));
    const auto name = requirePackageName(env, application, context);
    const auto package = readPackageInfo(env, application, context, name);
    enforceNotDebuggable(env, package);
    enforceSignatures(env, package.info, package.type, package.sdk);
    enforceDebugger(env);
    restrictProcessAttach(env);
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
}  // 匿名命名空间
#endif

extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
#if FZU_SECURITY_ENFORCE
    JNIEnv* env = nullptr;
    if (vm->GetEnv(reinterpret_cast<void**>(&env), JNI_VERSION_1_6) != JNI_OK) reject(nullptr, Failure::Runtime);
    requireRuntime(env, env->PushLocalFrame(64) == JNI_OK);
    jclass type = requireValue(env, env->FindClass(FZU_TEXT("android/os/Debug").get()));
    debugApi.type = requireValue(env, static_cast<jclass>(env->NewGlobalRef(type)));
    debugApi.connected = requireValue(env, env->GetStaticMethodID(type,
        FZU_TEXT("isDebuggerConnected").get(), FZU_TEXT("()Z").get()));
    debugApi.waiting = requireValue(env, env->GetStaticMethodID(type,
        FZU_TEXT("waitingForDebugger").get(), FZU_TEXT("()Z").get()));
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
