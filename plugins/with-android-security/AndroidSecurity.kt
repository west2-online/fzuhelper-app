package com.west2online.security

import android.app.Activity
import android.app.Application
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle

/** Release-only baseline checks; installed before React Native starts. */
object AndroidSecurity {
    init {
        System.loadLibrary("fzuhelper_security")
    }

    private external fun nativeVerify(packageName: String, certificates: Array<ByteArray>): Boolean
    private external fun nativeIsDebuggerConnected(): Boolean

    @Suppress("DEPRECATION")
    fun install(application: Application) {
        // A release APK rebuilt with android:debuggable=true must also be rejected.
        check(application.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) {
            "Android security: debuggable release application"
        }
        val certificates = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            application.packageManager.getPackageInfo(
                application.packageName, PackageManager.GET_SIGNING_CERTIFICATES
            ).signingInfo?.apkContentsSigners
        } else {
            application.packageManager.getPackageInfo(
                application.packageName, PackageManager.GET_SIGNATURES
            ).signatures
        }
        check(nativeVerify(application.packageName, certificates?.map { it.toByteArray() }?.toTypedArray() ?: emptyArray())) {
            "Android security: invalid application signature"
        }
        checkDebugger()
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) = checkDebugger()
            override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
            override fun onActivityStarted(activity: Activity) = Unit
            override fun onActivityPaused(activity: Activity) = Unit
            override fun onActivityStopped(activity: Activity) = Unit
            override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
            override fun onActivityDestroyed(activity: Activity) = Unit
        })
    }

    private fun checkDebugger() {
        check(!nativeIsDebuggerConnected()) { "Android security: debugger detected" }
    }
}
