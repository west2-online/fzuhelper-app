package com.west2online.umeng

import android.app.Application
import android.content.pm.PackageManager
import com.umeng.commonsdk.UMConfigure
import com.uyumao.nns.zmd.ZmdManager
import expo.modules.core.interfaces.ApplicationLifecycleListener


class ExpoUmengModuleApplicationLifecycleListener : ApplicationLifecycleListener {
    override fun onCreate(application: Application) {
        // 禁用 Android ID 采集、后台采集设备标识
        ZmdManager.disableCollectAid()
        UMConfigure.enableDeviceIdCollectionInBackground(false)

        UMConfigure.setLogEnabled(BuildConfig.DEBUG)

        val metadata = application.packageManager.getApplicationInfo(
            application.applicationInfo.packageName,
            PackageManager.GET_META_DATA
        ).metaData
        UMConfigure.preInit(
            application.applicationContext,
            metadata.getString("UMENG_APPKEY"),
            metadata.getString("UMENG_CHANNEL")
        )
    }
}
