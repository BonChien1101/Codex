import Flutter
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private var shareChannel: FlutterMethodChannel?
  private var notificationChannel: FlutterMethodChannel?
  private let notificationPresenter = MockNotificationPresenter()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = notificationPresenter
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let channel = FlutterMethodChannel(
      name: "noti/share_inbox",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    channel.setMethodCallHandler { call, result in
      guard call.method == "takeSharedTexts" else {
        result(FlutterMethodNotImplemented)
        return
      }
      do {
        result(try ShareInboxStore.takeSharedTexts())
      } catch {
        result(FlutterError(code: "share_inbox_unavailable", message: nil, details: nil))
      }
    }
    shareChannel = channel

    let notifications = FlutterMethodChannel(
      name: "noti/device_notifications",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    notificationPresenter.onReminderTap = { [weak notifications] in
      notifications?.invokeMethod("reminderTapped", arguments: nil)
    }
    notifications.setMethodCallHandler { [weak self] call, result in
      let center = UNUserNotificationCenter.current()
      switch call.method {
      case "permission":
        Self.readNotificationPermission(center, result: result)
      case "request":
        center.requestAuthorization(options: [.alert, .sound]) { _, error in
          if error != nil {
            DispatchQueue.main.async { result("unavailable") }
          } else {
            Self.readNotificationPermission(center, result: result)
          }
        }
      case "openSettings":
        let settings: String
        if #available(iOS 15.4, *) {
          settings = UIApplication.openNotificationSettingsURLString
        } else {
          settings = UIApplication.openSettingsURLString
        }
        UIApplication.shared.open(URL(string: settings)!) { opened in
          if opened {
            result(nil)
          } else {
            result(FlutterError(code: "settings_unavailable", message: nil, details: nil))
          }
        }
      case "show":
        guard let args = call.arguments as? [String: String],
              let id = args["id"], let title = args["title"] else {
          result(false)
          return
        }
        center.getNotificationSettings { settings in
          guard Self.permissionStatus(settings) == "granted" else {
            DispatchQueue.main.async { result(false) }
            return
          }
          let content = UNMutableNotificationContent()
          content.title = title
          let prefix: String
          if let offer = args["reminderOffer"] {
            content.body = "Lịch nhắc săn sale"
            content.userInfo = ["reminderOffer": offer]
            prefix = "noti.sale."
          } else {
            content.body = "Deal Feed · Thông báo mẫu"
            prefix = "noti.deal."
          }
          let request = UNNotificationRequest(identifier: prefix + id, content: content, trigger: nil)
          center.add(request) { error in
            DispatchQueue.main.async { result(error == nil) }
          }
        }
      case "takeReminderTargets":
        result(self?.notificationPresenter.takeReminderTargets() ?? [])
      default:
        result(FlutterMethodNotImplemented)
      }
    }
    notificationChannel = notifications
  }

  private static func readNotificationPermission(_ center: UNUserNotificationCenter, result: @escaping FlutterResult) {
    center.getNotificationSettings { settings in
      let status = permissionStatus(settings)
      DispatchQueue.main.async { result(status) }
    }
  }

  private static func permissionStatus(_ settings: UNNotificationSettings) -> String {
    switch settings.authorizationStatus {
    case .authorized, .provisional, .ephemeral:
      return "granted"
    case .denied:
      return "denied"
    case .notDetermined:
      return "prompt"
    @unknown default:
      return "unavailable"
    }
  }
}

private final class MockNotificationPresenter: NSObject, UNUserNotificationCenterDelegate {
  var onReminderTap: (() -> Void)?
  private var pendingReminderTargets = [String]()

  func takeReminderTargets() -> [String] {
    let targets = pendingReminderTargets
    pendingReminderTargets.removeAll()
    return targets
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    let id = notification.request.identifier
    completionHandler(id.hasPrefix("noti.deal.") || id.hasPrefix("noti.sale.") ? [.banner, .list] : [])
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    DispatchQueue.main.async {
      if response.actionIdentifier == UNNotificationDefaultActionIdentifier,
         let offer = response.notification.request.content.userInfo["reminderOffer"] as? String {
        self.pendingReminderTargets.append(offer)
        self.onReminderTap?()
      }
      completionHandler()
    }
  }
}
