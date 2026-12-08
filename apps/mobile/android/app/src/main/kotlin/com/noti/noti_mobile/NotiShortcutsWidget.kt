package com.noti.noti_mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

internal const val CREATE_LINK_URL = "noti://widget/create-link"
internal const val MARKETPLACE_URL = "noti://widget/marketplace"

class NotiShortcutsWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, widgetIds: IntArray) {
        val views = RemoteViews(context.packageName, R.layout.noti_shortcuts_widget)
        views.setOnClickPendingIntent(R.id.noti_widget_create_link, open(context, 1, CREATE_LINK_URL))
        views.setOnClickPendingIntent(R.id.noti_widget_marketplace, open(context, 2, MARKETPLACE_URL))
        manager.updateAppWidget(widgetIds, views)
    }

    private fun open(context: Context, requestCode: Int, url: String): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url), context, MainActivity::class.java)
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
