package com.noti.noti_mobile

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val pendingShares = mutableListOf<String>()
    private val pendingReminderTargets = mutableListOf<String>()
    private var shareChannel: MethodChannel? = null
    private var notificationChannel: MethodChannel? = null
    private var widgetChannel: MethodChannel? = null
    private var permissionRequest: MethodChannel.Result? = null
    private var pendingWidgetUrl: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        if (savedInstanceState == null) {
            receiveShare(intent)
            receiveWidgetTap(intent)
        }
        receiveReminderTap(intent)
        super.onCreate(savedInstanceState)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        widgetChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "noti/widget_shortcuts")
        widgetChannel?.setMethodCallHandler { call, result ->
            if (call.method == "takeWidgetUrl") {
                val url = pendingWidgetUrl
                pendingWidgetUrl = null
                result.success(url)
            } else {
                result.notImplemented()
            }
        }
        shareChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "noti/share_inbox")
        shareChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "takeSharedTexts" -> {
                    val shares = pendingShares.toList()
                    pendingShares.clear()
                    result.success(shares)
                }
                else -> result.notImplemented()
            }
        }
        notificationChannel = MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger, "noti/device_notifications"
        )
        notificationChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "permission" -> result.success(notificationPermission())
                "request" -> {
                    val permission = notificationPermission()
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                        permission == "prompt" && permissionRequest == null) {
                        permissionRequest = result
                        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_PERMISSION)
                    } else {
                        result.success(permission)
                    }
                }
                "openSettings" -> {
                    openNotificationSettings()
                    result.success(null)
                }
                "show" -> {
                    val id = call.argument<String>("id")
                    val title = call.argument<String>("title")
                    val offer = call.argument<String>("reminderOffer")
                    result.success(id != null && title != null && showNotification(id, title, offer))
                }
                "takeReminderTargets" -> {
                    val targets = pendingReminderTargets.toList()
                    pendingReminderTargets.clear()
                    result.success(targets)
                }
                else -> result.notImplemented()
            }
        }
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        widgetChannel?.setMethodCallHandler(null)
        widgetChannel = null
        shareChannel?.setMethodCallHandler(null)
        shareChannel = null
        notificationChannel?.setMethodCallHandler(null)
        notificationChannel = null
        permissionRequest = null
        super.cleanUpFlutterEngine(flutterEngine)
    }

    private fun notificationPermission(): String {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || manager.areNotificationsEnabled()) {
            return "granted"
        }
        val asked = getPreferences(MODE_PRIVATE).getBoolean("notificationPermissionAsked", false)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !asked) "prompt" else "denied"
    }

    override fun onRequestPermissionsResult(
        requestCode: Int, permissions: Array<out String>, grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != NOTIFICATION_PERMISSION) return
        if (grantResults.isNotEmpty()) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("notificationPermissionAsked", true).apply()
        }
        permissionRequest?.success(notificationPermission())
        permissionRequest = null
    }

    private fun openNotificationSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
                return
            } catch (_: ActivityNotFoundException) {
                // Use this app's settings on devices without a notification settings activity.
            }
        }
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
    }

    @Suppress("DEPRECATION")
    private fun showNotification(id: String, title: String, offer: String?): Boolean {
        if (notificationPermission() != "granted") return false
        val manager = getSystemService(NotificationManager::class.java)
        val channelId = if (offer == null) DEAL_CHANNEL else REMINDER_CHANNEL
        val channelName = if (offer == null) "Deal Feed" else "Lịch nhắc săn sale"
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(channelId, channelName, NotificationManager.IMPORTANCE_DEFAULT)
            manager.createNotificationChannel(channel)
            if (manager.getNotificationChannel(channelId).importance == NotificationManager.IMPORTANCE_NONE) {
                return false
            }
            Notification.Builder(this, channelId)
        } else {
            Notification.Builder(this)
        }
        val open = if (offer == null) packageManager.getLaunchIntentForPackage(packageName)
        else Intent(this, MainActivity::class.java)
            .setAction("com.noti.noti_mobile.REMINDER.$id")
            .putExtra(REMINDER_TARGET, offer)
        open?.let { intent ->
            builder.setContentIntent(PendingIntent.getActivity(
                this, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            ))
        }
        manager.notify(id, 1, builder
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(if (offer == null) "Deal Feed · Thông báo mẫu" else channelName)
            .setAutoCancel(true)
            .build())
        return true
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        receiveShare(intent)
        receiveReminderTap(intent)
        receiveWidgetTap(intent)
    }

    private fun receiveWidgetTap(intent: Intent?) {
        if (intent?.action != Intent.ACTION_VIEW) return
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
        val url = intent.dataString
        if (url != CREATE_LINK_URL && url != MARKETPLACE_URL) return
        // A retained task can supply a new intent before Flutter builds its navigator.
        pendingWidgetUrl = url
        widgetChannel?.invokeMethod("widgetUrlAvailable", null)
    }

    private fun receiveReminderTap(intent: Intent?) {
        val target = intent?.getStringExtra(REMINDER_TARGET) ?: return
        intent.removeExtra(REMINDER_TARGET)
        pendingReminderTargets.add(target)
        notificationChannel?.invokeMethod("reminderTapped", null)
    }

    private fun receiveShare(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        val clip = intent.clipData
        val item = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
            ?: item?.text?.toString()
            ?: item?.uri?.toString()
            ?: ""
        pendingShares.add(text)
        shareChannel?.invokeMethod("shareAvailable", null)
    }

    private companion object {
        const val NOTIFICATION_PERMISSION = 2201
        const val DEAL_CHANNEL = "deal_feed_mock"
        const val REMINDER_CHANNEL = "sale_reminders"
        const val REMINDER_TARGET = "noti.saleReminderOffer"
    }
}
