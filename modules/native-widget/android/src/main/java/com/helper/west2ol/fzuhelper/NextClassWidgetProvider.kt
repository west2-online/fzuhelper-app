package com.helper.west2ol.fzuhelper

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import android.util.Log
import com.google.gson.Gson
import com.west2online.nativewidget.R

/**
 * Implementation of App Widget functionality.
 */
open class NextClassWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        // There may be multiple widgets active, so update all of them
        val ownIds = manager.getAppWidgetIds(ComponentName(context, javaClass))
        updateNextClassWidgets(context, manager, ids.filter { it in ownIds }.toIntArray())
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        updateNextClassWidgets(context, manager, intArrayOf(id))
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        for (id in ids) {
            arrayOf("showAsSquare", "showRemarks", "previewTomorrow").forEach {
                deleteWidgetConfig(context, id, it)
            }
        }
    }
}

class CourseOverviewWidgetProvider : NextClassWidgetProvider()

private fun readCourseWidgetSnapshot(context: Context): Pair<CourseWidgetSnapshot?, String> {
    val placeholder = context.getString(R.string.course_widget_placeholder)
    val json = getSharedPreference(context).getString("widgetdata", "").orEmpty()
    if (json.isEmpty()) return null to placeholder
    return try {
        val snapshot = Gson().fromJson(json, CourseWidgetCache::class.java).widgetSnapshot
        snapshot?.takeIf { it.version == 2 } to placeholder
    } catch (error: Exception) {
        Log.e("CourseWidget", "Failed to read widget data", error)
        null to "课表数据异常，请重新同步"
    }
}

internal fun updateNextClassWidgets(context: Context, manager: AppWidgetManager, ids: IntArray) {
    if (ids.isEmpty()) return
    // 同批组件共用一次数据读取。
    val (snapshot, message) = readCourseWidgetSnapshot(context)
    ids.forEach { id ->
        doConfigMigration(context, id)
        val medium = manager.getAppWidgetInfo(id)?.provider?.className == CourseOverviewWidgetProvider::class.java.name
        val renderer = CourseWidgetRenderer(context, snapshot, message, id, medium)
        manager.updateAppWidget(id, renderer.render(manager.getAppWidgetOptions(id)))
    }
}
