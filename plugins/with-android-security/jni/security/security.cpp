#include <jni.h>

#include <cstdio>
#include <cstring>
#include <string>

#include "security_config.h"

namespace {
bool trustedDigest(JNIEnv* env, jbyteArray certificate) {
    if (certificate == nullptr || env->GetArrayLength(certificate) == 0) return false;
    jclass digestClass = env->FindClass("java/security/MessageDigest");
    if (digestClass == nullptr) return false;
    jmethodID getInstance = env->GetStaticMethodID(
        digestClass, "getInstance", "(Ljava/lang/String;)Ljava/security/MessageDigest;");
    if (getInstance == nullptr) return false;
    jmethodID digestMethod = env->GetMethodID(digestClass, "digest", "([B)[B");
    if (digestMethod == nullptr) return false;
    jstring algorithm = env->NewStringUTF("SHA-256");
    if (algorithm == nullptr) return false;
    jobject digest = env->CallStaticObjectMethod(digestClass, getInstance, algorithm);
    if (env->ExceptionCheck() || digest == nullptr) return false;
    auto bytes = static_cast<jbyteArray>(env->CallObjectMethod(digest, digestMethod, certificate));
    if (env->ExceptionCheck() || bytes == nullptr || env->GetArrayLength(bytes) != 32) return false;
    jbyte hash[32];
    env->GetByteArrayRegion(bytes, 0, 32, hash);
    if (env->ExceptionCheck()) return false;
    constexpr char hex[] = "0123456789abcdef";
    std::string fingerprint;
    for (unsigned char value : hash) {
        fingerprint += hex[value >> 4];
        fingerprint += hex[value & 15];
    }
    // Delimit both sides so a partial fingerprint can never match.
    const std::string trusted = std::string(",") + kTrustedCertificates + ",";
    return trusted.find("," + fingerprint + ",") != std::string::npos;
}

bool javaDebuggerConnected(JNIEnv* env) {
    jclass debug = env->FindClass("android/os/Debug");
    if (debug == nullptr) return true;
    jmethodID connected = env->GetStaticMethodID(debug, "isDebuggerConnected", "()Z");
    if (connected == nullptr) return true;
    jmethodID waiting = env->GetStaticMethodID(debug, "waitingForDebugger", "()Z");
    if (waiting == nullptr) return true;
    const bool attached = env->CallStaticBooleanMethod(debug, connected);
    if (env->ExceptionCheck()) return true;
    const bool awaiting = env->CallStaticBooleanMethod(debug, waiting);
    return env->ExceptionCheck() || attached || awaiting;
}

bool nativeDebuggerConnected() {
    FILE* status = std::fopen("/proc/self/status", "r");
    // Some devices restrict procfs. Absence alone is not evidence of a debugger.
    if (status == nullptr) return false;
    char line[256];
    bool attached = false;
    while (std::fgets(line, sizeof(line), status) != nullptr) {
        int tracer = 0;
        if (std::sscanf(line, "TracerPid: %d", &tracer) == 1) {
            attached = tracer > 0;
            break;
        }
    }
    std::fclose(status);
    return attached;
}
}  // namespace

extern "C" JNIEXPORT jboolean JNICALL
Java_com_west2online_security_AndroidSecurity_nativeVerify(
    JNIEnv* env, jobject, jstring packageName, jobjectArray certificates) {
    if (packageName == nullptr || certificates == nullptr) return JNI_FALSE;
    const char* actualPackage = env->GetStringUTFChars(packageName, nullptr);
    if (actualPackage == nullptr) return JNI_FALSE;
    const bool packageMatches = std::strcmp(actualPackage, kPackageName) == 0;
    env->ReleaseStringUTFChars(packageName, actualPackage);
    if (!packageMatches || env->GetArrayLength(certificates) == 0) return JNI_FALSE;
    // Pin current signers; every signer must be trusted, including multi-signer APKs.
    for (jsize i = 0; i < env->GetArrayLength(certificates); ++i) {
        auto certificate = static_cast<jbyteArray>(env->GetObjectArrayElement(certificates, i));
        if (env->ExceptionCheck() || env->PushLocalFrame(16) != JNI_OK) return JNI_FALSE;
        const bool valid = trustedDigest(env, certificate);
        env->PopLocalFrame(nullptr);
        env->DeleteLocalRef(certificate);
        if (!valid || env->ExceptionCheck()) return JNI_FALSE;
    }
    return JNI_TRUE;
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_west2online_security_AndroidSecurity_nativeIsDebuggerConnected(JNIEnv* env, jobject) {
    return javaDebuggerConnected(env) || nativeDebuggerConnected();
}
